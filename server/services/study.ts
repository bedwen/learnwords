import { nanoid } from 'nanoid';
import crypto from 'crypto';
import { getDatabase } from '../db';
import { WordWithState, ReviewRating, StudyFocus, StudyMode } from '../../src/types';
import {
  DIFFICULT_WORD_SQL_CONDITION,
  isDifficultLearningState,
} from '../../src/learning/difficultWords';
import { LearningEngine } from './learningEngine';
import { WordService } from './words'; // Reusing for fetching WordWithState
import { FolderService } from './folders';
import {
  DEFAULT_NEW_WORDS_PER_SESSION,
  DEFAULT_STUDY_QUEUE_LIMIT,
  shapeStudyQueue,
} from '../../src/learning/studyQueue';

function isCardNotDue(
  mastery: number,
  nextReview: string | null | undefined,
  nowIso: string
): boolean {
  if (mastery <= 0 || !nextReview) return false;
  const nextMs = Date.parse(nextReview);
  const nowMs = Date.parse(nowIso);
  if (Number.isNaN(nextMs) || Number.isNaN(nowMs)) {
    return nextReview > nowIso;
  }
  return nextMs > nowMs;
}

function clampNonDueResult(
  currentMastery: number,
  currentIntervalStep: number,
  currentNextReview: string,
  engineResult: { mastery: number; interval_step: number; next_review: string }
): { mastery: number; interval_step: number; next_review: string } {
  const engineNextMs = Date.parse(engineResult.next_review);
  const currentNextMs = Date.parse(currentNextReview);
  const clampedNextReview =
    !Number.isNaN(engineNextMs) && !Number.isNaN(currentNextMs)
      ? engineNextMs > currentNextMs
        ? currentNextReview
        : engineResult.next_review
      : engineResult.next_review > currentNextReview
        ? currentNextReview
        : engineResult.next_review;

  return {
    mastery: Math.min(engineResult.mastery, currentMastery),
    interval_step: Math.min(engineResult.interval_step, currentIntervalStep),
    next_review: clampedNextReview,
  };
}

export class StudyService {
  /**
   * Get words due for review.
   * Priority:
   * 1. Due reviews (next_review <= now)
   * 2. New words (mastery = 0)
   * 
   * Optionally filtered by folder ID and study mode. Soft-deleted words are excluded.
   */
  static getStudyQueue(
    limit = DEFAULT_STUDY_QUEUE_LIMIT,
    folderId?: string,
    mode: StudyMode = 'words',
    practiceAll = false,
    focusOrNewLimit?: StudyFocus | number,
    newLimit?: number
  ): WordWithState[] {
    const focus: StudyFocus | undefined =
      typeof focusOrNewLimit === 'string' ? focusOrNewLimit : undefined;
    const resolvedNewLimit =
      typeof focusOrNewLimit === 'number'
        ? focusOrNewLimit
        : (newLimit ?? DEFAULT_NEW_WORDS_PER_SESSION);
    const db = getDatabase();
    const now = new Date().toISOString();

    let query = `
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
        ls.consecutive_correct as ls_consecutive_correct,
        ls.sentence_mastery as ls_sentence_mastery,
        ls.sentence_interval_step as ls_sentence_interval_step,
        ls.sentence_next_review as ls_sentence_next_review,
        ls.sentence_last_reviewed as ls_sentence_last_reviewed
      FROM learning_states ls
      JOIN words w ON w.id = ls.word_id
    `;

    const params: any[] = [];

    if (folderId === 'ungrouped') {
      query += ` WHERE NOT EXISTS (SELECT 1 FROM word_folders wf JOIN folders f ON wf.folder_id = f.id WHERE wf.word_id = w.id AND f.deleted_at IS NULL) AND w.deleted_at IS NULL`;
    } else if (folderId) {
      query += ` JOIN word_folders wf ON w.id = wf.word_id AND wf.folder_id = ?`;
      query += ` JOIN folders f ON wf.folder_id = f.id AND f.deleted_at IS NULL`;
      params.push(folderId);
      query += ` WHERE w.deleted_at IS NULL`;
    } else {
      query += ` WHERE w.deleted_at IS NULL`;
    }

    if (focus === 'difficult') {
      query += ` AND (${DIFFICULT_WORD_SQL_CONDITION})`;
    } else if (!practiceAll) {
      if (mode === 'sentences') {
        query += ` AND ls.mastery >= 1 AND (ls.sentence_next_review IS NULL OR ls.sentence_next_review <= ? OR COALESCE(ls.sentence_mastery, 0) = 0)`;
        params.push(now);
      } else {
        query += ` AND (ls.next_review <= ? OR ls.mastery = 0)`;
        params.push(now);
      }
    }

    if (mode === 'sentences') {
      query += ` AND w.example_sentence IS NOT NULL AND length(trim(w.example_sentence)) > 0 AND w.example_translation IS NOT NULL AND length(trim(w.example_translation)) > 0`;
    }

    if (focus === 'difficult') {
      query += `
        ORDER BY
          (CAST(ls.wrong_count AS FLOAT) / ls.review_count) DESC,
          ls.wrong_count DESC,
          ls.next_review ASC
        LIMIT ?
      `;
      params.push(limit);
    }

    const rows = db.prepare(query).all(...params) as any[];
    const candidates: WordWithState[] = rows.map(row => ({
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
      updated_at: row.updated_at,
      deleted_at: row.deleted_at ?? null,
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
        consecutive_correct: row.ls_consecutive_correct,
        sentence_mastery: row.ls_sentence_mastery ?? 0,
        sentence_interval_step: row.ls_sentence_interval_step ?? 0,
        sentence_next_review: row.ls_sentence_next_review ?? row.ls_next_review,
        sentence_last_reviewed: row.ls_sentence_last_reviewed ?? null,
      },
      folderIds: [],
    }));

    const selected =
      focus === 'difficult'
        ? candidates.filter(word => isDifficultLearningState(word.learning_state))
        : shapeStudyQueue(candidates, {
            limit,
            mode,
            practiceAll,
            newLimit: resolvedNewLimit,
            nowIso: now,
          });

    const folderMap = FolderService.getWordFolderIdsMap(selected.map(w => w.id));
    return selected.map(word => ({
      ...word,
      folderIds: folderMap.get(word.id) || [],
    }));
  }

  /**
   * Process a review rating for a word.
   */
  static processReview(
    wordId: string,
    rating: ReviewRating,
    mode: StudyMode = 'words'
  ): WordWithState {
    const db = getDatabase();
    const now = new Date().toISOString();

    const word = WordService.getWordById(wordId);
    if (!word) {
      throw new Error(`Word not found: ${wordId}`);
    }

    const state = word.learning_state;

    // Fetch history filtered by active study mode (legacy rows default to 'words')
    const historyRows = db.prepare(`
      SELECT rating, reviewed_at, COALESCE(mode, 'words') as mode FROM review_history
      WHERE word_id = ? AND COALESCE(mode, 'words') = ?
      ORDER BY reviewed_at ASC
    `).all(wordId, mode) as { rating: ReviewRating; reviewed_at: string; mode: StudyMode }[];

    // Prepare counters
    const isCorrect = rating !== 'again';
    const newReviewCount = state.review_count + 1;
    const newCorrectCount = state.correct_count + (isCorrect ? 1 : 0);
    const newWrongCount = state.wrong_count + (isCorrect ? 0 : 1);
    const newConsecutive = isCorrect ? state.consecutive_correct + 1 : 0;

    const insertHistory = db.prepare(`
      INSERT INTO review_history (id, sync_id, word_id, rating, mode, mastery_before, mastery_after, interval_step_before, interval_step_after, reviewed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    if (mode === 'sentences') {
      const sentenceState = {
        ...state,
        mastery: state.sentence_mastery ?? 0,
        interval_step: state.sentence_interval_step ?? 0,
        next_review: state.sentence_next_review || now,
        last_reviewed: state.sentence_last_reviewed || null,
      };
      const rawSentenceEngineState = LearningEngine.processReview(
        sentenceState,
        historyRows,
        rating,
        now
      );
      const newSentenceEngineState = isCardNotDue(
        sentenceState.mastery,
        state.sentence_next_review,
        now
      )
        ? clampNonDueResult(
            sentenceState.mastery,
            sentenceState.interval_step,
            sentenceState.next_review,
            rawSentenceEngineState
          )
        : rawSentenceEngineState;

      const updateSentenceState = db.prepare(`
        UPDATE learning_states
        SET 
          sentence_mastery = ?,
          sentence_interval_step = ?,
          sentence_next_review = ?,
          sentence_last_reviewed = ?,
          review_count = ?,
          correct_count = ?,
          wrong_count = ?,
          consecutive_correct = ?
        WHERE id = ?
      `);

      const transaction = db.transaction(() => {
        updateSentenceState.run(
          newSentenceEngineState.mastery,
          newSentenceEngineState.interval_step,
          newSentenceEngineState.next_review,
          now,
          newReviewCount,
          newCorrectCount,
          newWrongCount,
          newConsecutive,
          state.id
        );

        insertHistory.run(
          nanoid(),
          crypto.randomUUID(),
          wordId,
          rating,
          'sentences',
          sentenceState.mastery,
          newSentenceEngineState.mastery,
          sentenceState.interval_step,
          newSentenceEngineState.interval_step,
          now
        );
      });

      transaction();
    } else {
      // Process pure logic for word flashcards
      const rawEngineState = LearningEngine.processReview(state, historyRows, rating, now);
      const newEngineState = isCardNotDue(state.mastery, state.next_review, now)
        ? clampNonDueResult(state.mastery, state.interval_step, state.next_review, rawEngineState)
        : rawEngineState;

      const updateState = db.prepare(`
        UPDATE learning_states
        SET 
          mastery = ?,
          interval_step = ?,
          next_review = ?,
          last_reviewed = ?,
          review_count = ?,
          correct_count = ?,
          wrong_count = ?,
          consecutive_correct = ?
        WHERE id = ?
      `);

      const transaction = db.transaction(() => {
        updateState.run(
          newEngineState.mastery,
          newEngineState.interval_step,
          newEngineState.next_review,
          now,
          newReviewCount,
          newCorrectCount,
          newWrongCount,
          newConsecutive,
          state.id
        );

        insertHistory.run(
          nanoid(),
          crypto.randomUUID(),
          wordId,
          rating,
          'words',
          state.mastery,
          newEngineState.mastery,
          state.interval_step,
          newEngineState.interval_step,
          now
        );
      });

      transaction();
    }

    return WordService.getWordById(wordId)!;
  }
}

