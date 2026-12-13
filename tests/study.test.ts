import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import Database from 'better-sqlite3';
import { initializeSchema } from '../server/db/schema';
import { WordService } from '../server/services/words';
import { StudyService } from '../server/services/study';
import { HomeService } from '../server/services/home';

vi.mock('../server/db', () => ({
  getDatabase: () => globalThis.__TEST_DB__
}));
vi.mock('../server/db/connection', () => ({
  getDatabase: () => globalThis.__TEST_DB__,
  createTestDatabase: vi.fn(),
  closeDatabase: vi.fn()
}));

declare global {
  var __TEST_DB__: Database.Database;
}

describe('StudyService', () => {
  beforeEach(() => {
    globalThis.__TEST_DB__ = new Database(':memory:');
    globalThis.__TEST_DB__.pragma('foreign_keys = ON');
    initializeSchema(globalThis.__TEST_DB__);
  });

  afterEach(() => {
    globalThis.__TEST_DB__.close();
  });

  it('should fetch study queue prioritizing new words', () => {
    // 1. Create a word
    const newWord = WordService.createWord({ word: 'new', meaning: 'new', level: 'B1' });
    
    // 2. Queue should have 1 word
    const queue = StudyService.getStudyQueue(10);
    expect(queue).toHaveLength(1);
    expect(queue[0].id).toBe(newWord.id);
  });

  it('should process a review and update DB', () => {
    const word = WordService.createWord({ word: 'test', meaning: 'test', level: 'B1' });
    
    const updated = StudyService.processReview(word.id, 'good');
    
    expect(updated.learning_state.mastery).toBe(1); // progressed to Learning
    expect(updated.learning_state.interval_step).toBe(1); // step 0 -> step 1
    expect(updated.learning_state.review_count).toBe(1);
    expect(updated.learning_state.correct_count).toBe(1);
    expect(updated.learning_state.consecutive_correct).toBe(1);

    // Verify history was inserted
    const historyCount = globalThis.__TEST_DB__.prepare('SELECT COUNT(*) as count FROM review_history').get() as any;
    expect(historyCount.count).toBe(1);
  });

  it('should remove new word from immediate queue after review with again or hard', () => {
    const wordAgain = WordService.createWord({ word: 'againWord', meaning: 'meaning1', level: 'B1' });
    const wordHard = WordService.createWord({ word: 'hardWord', meaning: 'meaning2', level: 'B1' });

    // Both words are initially present in the study queue as new words (mastery = 0)
    let queue = StudyService.getStudyQueue(10);
    const initialIds = queue.map((w) => w.id);
    expect(initialIds).toContain(wordAgain.id);
    expect(initialIds).toContain(wordHard.id);

    // Review wordAgain with 'again'
    const reviewedAgain = StudyService.processReview(wordAgain.id, 'again');
    expect(reviewedAgain.learning_state.mastery).toBe(1);
    expect(reviewedAgain.learning_state.interval_step).toBe(0);

    // Review wordHard with 'hard'
    const reviewedHard = StudyService.processReview(wordHard.id, 'hard');
    expect(reviewedHard.learning_state.mastery).toBe(1);
    expect(reviewedHard.learning_state.interval_step).toBe(0);

    // Immediate study queue must no longer contain either word
    queue = StudyService.getStudyQueue(10);
    const updatedIds = queue.map((w) => w.id);
    expect(updatedIds).not.toContain(wordAgain.id);
    expect(updatedIds).not.toContain(wordHard.id);
  });

  it('does not advance interval_step or push next_review forward for a non-due word', () => {
    const word = WordService.createWord({
      word: 'tenacious',
      meaning: 'holding firmly to a purpose',
      level: 'C1',
      example_sentence: 'A tenacious learner persists.',
      example_translation: 'A persistent learner keeps going.',
    });

    const first = StudyService.processReview(word.id, 'good', 'words');
    expect(first.learning_state.mastery).toBe(1);
    expect(first.learning_state.interval_step).toBe(1);
    const scheduledNextReview = first.learning_state.next_review;

    // Submitting Good or Easy while card is not yet due must not inflate interval_step or next_review
    const crammedGood = StudyService.processReview(word.id, 'good', 'words');
    expect(crammedGood.learning_state.interval_step).toBe(1);
    expect(crammedGood.learning_state.mastery).toBe(1);
    expect(crammedGood.learning_state.next_review).toBe(scheduledNextReview);

    const crammedEasy = StudyService.processReview(word.id, 'easy', 'words');
    expect(crammedEasy.learning_state.interval_step).toBe(1);
    expect(crammedEasy.learning_state.mastery).toBe(1);
    expect(crammedEasy.learning_state.next_review).toBe(scheduledNextReview);
  });

  it('does not advance sentence_interval_step or push sentence_next_review forward for a non-due sentence', () => {
    const word = WordService.createWord({
      word: 'lucid',
      meaning: 'clear and easy to understand',
      level: 'B2',
      example_sentence: 'She gave a lucid explanation.',
      example_translation: 'She gave a clear explanation.',
    });

    const first = StudyService.processReview(word.id, 'good', 'sentences');
    expect(first.learning_state.sentence_mastery).toBe(1);
    expect(first.learning_state.sentence_interval_step).toBe(1);
    const scheduledSentenceNext = first.learning_state.sentence_next_review;

    const crammedEasy = StudyService.processReview(word.id, 'easy', 'sentences');
    expect(crammedEasy.learning_state.sentence_interval_step).toBe(1);
    expect(crammedEasy.learning_state.sentence_mastery).toBe(1);
    expect(crammedEasy.learning_state.sentence_next_review).toBe(scheduledSentenceNext);
  });

  it('stores mode on review_history rows for words and sentences reviews', () => {
    const word = WordService.createWord({
      word: 'eloquent',
      meaning: 'fluent or persuasive in speaking or writing',
      level: 'C1',
      example_sentence: 'She gave an eloquent speech.',
      example_translation: 'She gave a persuasive speech.',
    });

    StudyService.processReview(word.id, 'good', 'words');
    StudyService.processReview(word.id, 'again', 'sentences');

    const rows = globalThis.__TEST_DB__
      .prepare('SELECT rating, mode FROM review_history WHERE word_id = ? ORDER BY rowid ASC')
      .all(word.id) as Array<{ rating: string; mode: string }>;

    expect(rows).toEqual([
      { rating: 'good', mode: 'words' },
      { rating: 'again', mode: 'sentences' },
    ]);
  });

  it('does not let a sentence failure block flashcard promotion to Mastered', () => {
    const word = WordService.createWord({
      word: 'tenacious',
      meaning: 'holding firmly to a purpose; persistent',
      level: 'C1',
      example_sentence: 'Her tenacious effort paid off.',
      example_translation: 'Her persistent effort succeeded.',
    });

    // Put the word at Strong (mastery=3), interval_step=3 (next good -> step 4 = 30 days), and due now
    const pastDue = '2025-01-01T00:00:00.000Z';
    globalThis.__TEST_DB__
      .prepare(`
        UPDATE learning_states
        SET mastery = 3, interval_step = 3, next_review = ?, sentence_next_review = ?
        WHERE word_id = ?
      `)
      .run(pastDue, pastDue, word.id);

    // Seed 4 prior successful 'words' reviews across 3 distinct days (including 2 consecutive recent successes)
    const insertRev = globalThis.__TEST_DB__.prepare(`
      INSERT INTO review_history (id, sync_id, word_id, rating, mode, mastery_before, mastery_after, interval_step_before, interval_step_after, reviewed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertRev.run('r1', 's1', word.id, 'good', 'words', 0, 1, 0, 1, '2025-01-01T10:00:00.000Z');
    insertRev.run('r2', 's2', word.id, 'good', 'words', 1, 2, 1, 2, '2025-01-05T10:00:00.000Z');
    insertRev.run('r3', 's3', word.id, 'good', 'words', 2, 3, 2, 3, '2025-01-10T10:00:00.000Z');
    insertRev.run('r4', 's4', word.id, 'good', 'words', 3, 3, 3, 3, '2025-01-15T10:00:00.000Z');

    // Fail in Sentence Practice with 'again' and 'hard'
    StudyService.processReview(word.id, 'again', 'sentences');
    StudyService.processReview(word.id, 'hard', 'sentences');

    // Now earn the qualifying 'good' in Word Flashcards at 30-day interval (step 4)
    const promoted = StudyService.processReview(word.id, 'good', 'words');
    expect(promoted.learning_state.interval_step).toBe(4);
    expect(promoted.learning_state.mastery).toBe(4); // Mastered!
  });

  it('counts Hard as recalled without incrementing wrong_count and excludes 3x Hard word from difficultWords', () => {
    const word = WordService.createWord({
      word: 'ubiquitous',
      meaning: 'present everywhere',
      level: 'C1',
    });

    const first = StudyService.processReview(word.id, 'hard');
    expect(first.learning_state.correct_count).toBe(1);
    expect(first.learning_state.wrong_count).toBe(0);
    expect(first.learning_state.consecutive_correct).toBe(1);
    expect(first.learning_state.interval_step).toBe(0);
    expect(first.learning_state.mastery).toBe(1);

    const second = StudyService.processReview(word.id, 'hard');
    const third = StudyService.processReview(word.id, 'hard');
    expect(second.learning_state.wrong_count).toBe(0);
    expect(third.learning_state.review_count).toBe(3);
    expect(third.learning_state.correct_count).toBe(3);
    expect(third.learning_state.wrong_count).toBe(0);
    expect(third.learning_state.consecutive_correct).toBe(3);

    const stats = HomeService.getDetailedStats();
    expect(stats.accuracy).toBe(100);
    expect(stats.totalWrong).toBe(0);
    expect(stats.difficultWords.map((w) => w.id)).not.toContain(word.id);
  });
});
