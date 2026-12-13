import { getDatabase } from '../db';
import { CEFRLevel, HomeSummary, DetailedStats, WordWithState } from '../../src/types';
import { normalizeTimestamp } from '../../src/storage/smartMerge';
import {
  computePacedQueueCount,
  DEFAULT_NEW_WORDS_PER_SESSION,
  normalizeNewWordLimit,
} from '../../src/learning/studyQueue';
import {
  DIFFICULT_WORD_SQL_CONDITION,
  isDifficultLearningState,
} from '../../src/learning/difficultWords';
import {
  buildActivityCalendar,
  normalizeTimeZone,
} from '../../src/learning/activityCalendar';

const ACTIVITY_BUFFER_DAYS = 100;

export class HomeService {
  static getHomeSummary(
    newLimit: number = DEFAULT_NEW_WORDS_PER_SESSION,
    timeZone?: string
  ): HomeSummary {
    const db = getDatabase();
    const nowDate = new Date();
    const now = nowDate.toISOString();
    const effectiveNewLimit = normalizeNewWordLimit(newLimit);
    const effectiveTimeZone = normalizeTimeZone(timeZone);

    // 1. Total Words (excluding soft-deleted)
    const totalWordsRow = db.prepare('SELECT COUNT(*) as count FROM words WHERE deleted_at IS NULL').get() as any;
    const totalWords = totalWordsRow.count;

    // 2. Split word counts: due reviews (mastery > 0 AND next_review <= now) vs unstudied (mastery = 0)
    const wordCountsRow = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN ls.mastery > 0 AND ls.next_review <= ? THEN 1 ELSE 0 END), 0) as dueReviewCount,
        COALESCE(SUM(CASE WHEN ls.mastery = 0 THEN 1 ELSE 0 END), 0) as newWordCount
      FROM learning_states ls
      JOIN words w ON w.id = ls.word_id
      WHERE w.deleted_at IS NULL
    `).get(now) as any;
    const dueReviewCount = wordCountsRow.dueReviewCount || 0;
    const newWordCount = wordCountsRow.newWordCount || 0;
    const dueForReview = computePacedQueueCount(dueReviewCount, newWordCount, effectiveNewLimit);

    // 2b. Due sentences (matching StudyService.getStudyQueue sentence eligibility rules, requiring mastery >= 1)
    const sentenceCountsRow = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN COALESCE(ls.sentence_mastery, 0) > 0 AND (ls.sentence_next_review IS NULL OR ls.sentence_next_review <= ?) THEN 1 ELSE 0 END), 0) as dueSentenceReviewCount,
        COALESCE(SUM(CASE WHEN COALESCE(ls.sentence_mastery, 0) = 0 THEN 1 ELSE 0 END), 0) as newSentenceCount
      FROM learning_states ls
      JOIN words w ON w.id = ls.word_id
      WHERE w.deleted_at IS NULL
        AND ls.mastery >= 1
        AND w.example_sentence IS NOT NULL AND length(trim(w.example_sentence)) > 0
        AND w.example_translation IS NOT NULL AND length(trim(w.example_translation)) > 0
    `).get(now) as any;
    const dueSentenceReviewCount = sentenceCountsRow.dueSentenceReviewCount || 0;
    const newSentenceCount = sentenceCountsRow.newSentenceCount || 0;
    const dueSentenceCount = dueSentenceReviewCount + newSentenceCount;
    const dueSentences = computePacedQueueCount(dueSentenceReviewCount, newSentenceCount, effectiveNewLimit);

    // 3. CEFR Distribution (Total & Mastered, excluding soft-deleted)
    const levels: CEFRLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
    const cefrDistribution = levels.map(level => {
      const stats = db.prepare(`
        SELECT 
          COUNT(w.id) as total,
          SUM(CASE WHEN ls.mastery = 4 THEN 1 ELSE 0 END) as mastered
        FROM words w
        LEFT JOIN learning_states ls ON w.id = ls.word_id
        WHERE w.level = ? AND w.deleted_at IS NULL
      `).get(level) as any;

      return {
        level,
        totalWords: stats.total || 0,
        masteredWords: stats.mastered || 0,
      };
    });

    // 4. Activity calendar for the last 13 weeks (~90-98 days) with a 100-day raw timestamp buffer
    // to safely cover UTC+14 and UTC-12 boundary offsets before local bucketing.
    const bufferCutoffDate = new Date(
      nowDate.getTime() - ACTIVITY_BUFFER_DAYS * 24 * 60 * 60 * 1000
    )
      .toISOString()
      .slice(0, 10);

    const reviewHistoryRows = db.prepare(`
      SELECT reviewed_at
      FROM review_history
      WHERE reviewed_at >= ?
    `).all(bufferCutoffDate) as { reviewed_at: string }[];

    const wordRows = db.prepare(`
      SELECT created_at
      FROM words
      WHERE created_at >= ? AND deleted_at IS NULL
    `).all(bufferCutoffDate) as { created_at: string }[];

    const {
      activityDays,
      activeDaysLast90,
      totalContributionsLast90,
      currentStreak,
    } = buildActivityCalendar({
      reviewTimestamps: reviewHistoryRows.map((row) => row.reviewed_at),
      wordCreatedTimestamps: wordRows.map((row) => row.created_at),
      now: nowDate,
      timeZone: effectiveTimeZone,
    });

    return {
      totalWords,
      dueForReview,
      dueReviewCount,
      newWordCount,
      dueSentences,
      dueSentenceCount,
      cefrDistribution,
      activityDays,
      activeDaysLast90,
      totalContributionsLast90,
      activeDaysLastYear: activeDaysLast90,
      totalContributionsLastYear: totalContributionsLast90,
      reviewActivity: activityDays,
      activeDaysLast60: activeDaysLast90,
      totalReviewsLast60: totalContributionsLast90,
      currentStreak,
    };
  }

  // Backwards compatibility alias
  static getDashboardSummary(
    newLimit: number = DEFAULT_NEW_WORDS_PER_SESSION,
    timeZone?: string
  ): HomeSummary {
    return this.getHomeSummary(newLimit, timeZone);
  }

  static getDetailedStats(): DetailedStats {
    const db = getDatabase();

    // 1. Total words (excluding soft-deleted)
    const totalWordsRow = db.prepare('SELECT COUNT(*) as count FROM words WHERE deleted_at IS NULL').get() as any;
    const totalWords = totalWordsRow.count;

    // 2. CEFR Distribution (excluding soft-deleted)
    const cefrDistributionRows = db.prepare(`
      SELECT level, COUNT(*) as count FROM words WHERE deleted_at IS NULL GROUP BY level
    `).all() as any[];
    const cefrDistribution = cefrDistributionRows.map(r => ({ level: r.level as CEFRLevel, count: r.count }));

    // 3. Mastery Distribution (excluding soft-deleted)
    const masteryDistributionRows = db.prepare(`
      SELECT ls.mastery, COUNT(*) as count
      FROM learning_states ls
      JOIN words w ON w.id = ls.word_id
      WHERE w.deleted_at IS NULL
      GROUP BY ls.mastery
    `).all() as any[];
    const masteryDistribution = masteryDistributionRows.map(r => ({ mastery: r.mastery, count: r.count }));

    // 4. Accuracy and totals (excluding soft-deleted)
    const totalsRow = db.prepare(`
      SELECT 
        SUM(ls.review_count) as totalReviews,
        SUM(ls.correct_count) as totalCorrect,
        SUM(ls.wrong_count) as totalWrong
      FROM learning_states ls
      JOIN words w ON w.id = ls.word_id
      WHERE w.deleted_at IS NULL
    `).get() as any;

    const totalReviews = totalsRow.totalReviews || 0;
    const totalCorrect = totalsRow.totalCorrect || 0;
    const totalWrong = totalsRow.totalWrong || 0;
    const accuracy = totalReviews > 0 ? (totalCorrect / totalReviews) * 100 : 0;

    // 5. Difficult Words (excluding soft-deleted, mastered, and recently recovered words)
    const difficultWordsRows = db.prepare(`
      SELECT 
        w.*,
        ls.id as ls_id,
        ls.word_id as ls_word_id,
        ls.mastery as ls_mastery,
        ls.interval_step as ls_interval_step,
        ls.next_review as ls_next_review,
        ls.last_reviewed as ls_last_reviewed,
        ls.review_count as ls_review_count,
        ls.correct_count as ls_correct_count,
        ls.wrong_count as ls_wrong_count,
        ls.consecutive_correct as ls_consecutive_correct
      FROM words w
      JOIN learning_states ls ON w.id = ls.word_id
      WHERE w.deleted_at IS NULL AND ${DIFFICULT_WORD_SQL_CONDITION}
      ORDER BY (CAST(ls.wrong_count AS FLOAT) / ls.review_count) DESC, ls.wrong_count DESC, ls.next_review ASC
      LIMIT 10
    `).all() as any[];

    const difficultWords = difficultWordsRows
      .map(row => this.mapRowToWordWithState(row))
      .filter(word => isDifficultLearningState(word.learning_state));

    // 6. Recent Reviews (excluding soft-deleted words)
    const recentRows = db.prepare(`
      SELECT 
        w.word,
        w.level,
        rh.rating,
        rh.reviewed_at
      FROM review_history rh
      JOIN words w ON w.id = rh.word_id
      WHERE w.deleted_at IS NULL
      ORDER BY rh.reviewed_at DESC
      LIMIT 10
    `).all() as any[];

    return {
      totalWords,
      cefrDistribution,
      masteryDistribution,
      totalReviews,
      totalCorrect,
      totalWrong,
      accuracy: Math.round(accuracy),
      difficultWords,
      recentReviews: recentRows,
    };
  }

  private static mapRowToWordWithState(row: any): WordWithState {
    return {
      id: row.id,
      sync_id: row.sync_id || row.id,
      word: row.word,
      meaning: row.meaning,
      level: row.level,
      part_of_speech: row.part_of_speech,
      example_sentence: row.example_sentence,
      example_translation: row.example_translation,
      notes: row.notes,
      created_at: row.created_at,
      updated_at: normalizeTimestamp(row.updated_at),
      deleted_at: row.deleted_at ? normalizeTimestamp(row.deleted_at) : null,
      learning_state: {
        id: row.ls_id,
        word_id: row.ls_word_id,
        mastery: row.ls_mastery,
        interval_step: row.ls_interval_step,
        next_review: row.ls_next_review,
        last_reviewed: row.ls_last_reviewed,
        review_count: row.ls_review_count,
        correct_count: row.ls_correct_count,
        wrong_count: row.ls_wrong_count,
        consecutive_correct: row.ls_consecutive_correct
      }
    };
  }
}

export const DashboardService = HomeService;
