import { describe, it, expect } from 'vitest';
import { LearningEngine, ReviewHistoryRecord } from '../server/services/learningEngine';
import { INTERVAL_STEPS_DAYS, previewIntervals } from '../src/learning/learningEngine';
import { LearningState, ReviewRating } from '../src/types';

describe('LearningEngine', () => {
  const getMockState = (mastery = 0, interval_step = 0): LearningState => ({
    id: 'test',
    word_id: 'word',
    mastery,
    interval_step,
    next_review: '2025-01-01T00:00:00Z',
    review_count: 0,
    correct_count: 0,
    wrong_count: 0,
    consecutive_correct: 0
  });

  const now = '2025-01-01T12:00:00.000Z';

  describe('Basic Progression', () => {
    it('advances interval by 1 step on Good', () => {
      const result = LearningEngine.processReview(getMockState(0, 0), [], 'good', now);
      expect(result.interval_step).toBe(1); // 1 day -> 3 days
      expect(result.mastery).toBe(1); // New -> Learning
    });

    it('advances interval by 2 steps on Easy', () => {
      const result = LearningEngine.processReview(getMockState(0, 0), [], 'easy', now);
      expect(result.interval_step).toBe(2); // 1 day -> 7 days
      expect(result.mastery).toBe(1); // New -> Learning
    });

    it('stays at current interval on Hard', () => {
      const result = LearningEngine.processReview(getMockState(1, 2), [], 'hard', now);
      expect(result.interval_step).toBe(2);
      expect(result.mastery).toBe(1); // Does not progress mastery
    });

    it('resets interval to step 0 (1d) on Again from any step 0..7', () => {
      for (let step = 0; step < INTERVAL_STEPS_DAYS.length; step++) {
        const result = LearningEngine.processReview(getMockState(2, step), [], 'again', now);
        expect(result.interval_step).toBe(0);
        expect(result.next_review).toBe('2025-01-02T12:00:00.000Z');

        const replay = LearningEngine.replayHistory(
          [{ rating: 'again', reviewed_at: now }],
          2,
          step
        );
        expect(replay).not.toBeNull();
        expect(replay!.interval_step).toBe(0);
        expect(replay!.next_review).toBe('2025-01-02T12:00:00.000Z');
      }
    });

    it('does not drop interval below 0', () => {
      const result = LearningEngine.processReview(getMockState(0, 0), [], 'again', now);
      expect(result.interval_step).toBe(0);
    });

    it('transitions New word to Learning (1) with 1 day interval on Again', () => {
      const result = LearningEngine.processReview(getMockState(0, 0), [], 'again', now);
      expect(result.mastery).toBe(1);
      expect(result.interval_step).toBe(0);
      expect(result.next_review).toBe('2025-01-02T12:00:00.000Z');
    });

    it('transitions New word to Learning (1) with 1 day interval on Hard', () => {
      const result = LearningEngine.processReview(getMockState(0, 0), [], 'hard', now);
      expect(result.mastery).toBe(1);
      expect(result.interval_step).toBe(0);
      expect(result.next_review).toBe('2025-01-02T12:00:00.000Z');
    });

    it('does not exceed max interval step 7', () => {
      const result = LearningEngine.processReview(getMockState(3, 7), [], 'good', now);
      expect(result.interval_step).toBe(7);
      
      const resultEasy = LearningEngine.processReview(getMockState(3, 6), [], 'easy', now);
      expect(resultEasy.interval_step).toBe(7);
    });
  });

  describe('Mastery Regression', () => {
    it('drops Familiar to Learning on Again', () => {
      const result = LearningEngine.processReview(getMockState(2, 3), [], 'again', now);
      expect(result.mastery).toBe(1);
    });

    it('drops Strong to Familiar on Again', () => {
      const result = LearningEngine.processReview(getMockState(3, 4), [], 'again', now);
      expect(result.mastery).toBe(2);
    });

    it('drops Mastered to Strong on Again', () => {
      const result = LearningEngine.processReview(getMockState(4, 5), [], 'again', now);
      expect(result.mastery).toBe(3);
    });

    it('never drops to New (0)', () => {
      const result = LearningEngine.processReview(getMockState(1, 1), [], 'again', now);
      expect(result.mastery).toBe(1);
    });
  });

  describe('Mastery Criteria (Mastered)', () => {
    it('promotes to Mastered when all criteria are met', () => {
      const history: ReviewHistoryRecord[] = [
        { rating: 'good', reviewed_at: '2025-01-01T10:00:00Z' },
        { rating: 'good', reviewed_at: '2025-01-02T10:00:00Z' },
        { rating: 'good', reviewed_at: '2025-01-03T10:00:00Z' }, // 3 days covered here
        { rating: 'good', reviewed_at: '2025-01-04T10:00:00Z' }
      ];
      // 5th review today
      const now = '2025-01-05T10:00:00.000Z';

      // We are at step 3, so a 'good' rating takes us to step 4 (30 days).
      // This satisfies the interval >= 30 days criterion.
      const result = LearningEngine.processReview(getMockState(3, 3), history, 'good', now);
      
      expect(result.interval_step).toBe(4);
      expect(result.mastery).toBe(4); // Boom, Mastered!
    });

    it('denies Mastered if interval is less than 30 days', () => {
      const history: ReviewHistoryRecord[] = [
        { rating: 'good', reviewed_at: '2025-01-01T10:00:00Z' },
        { rating: 'good', reviewed_at: '2025-01-02T10:00:00Z' },
        { rating: 'good', reviewed_at: '2025-01-03T10:00:00Z' },
        { rating: 'good', reviewed_at: '2025-01-04T10:00:00Z' },
        { rating: 'good', reviewed_at: '2025-01-05T10:00:00Z' }
      ];
      // State is step 2, good takes to step 3 (14 days)
      const result = LearningEngine.processReview(getMockState(3, 2), history, 'good', now);
      expect(result.interval_step).toBe(3);
      expect(result.mastery).toBe(3); // Stays Strong
    });

    it('denies Mastered if not across 3 calendar days', () => {
      const history: ReviewHistoryRecord[] = [
        { rating: 'good', reviewed_at: '2025-01-01T08:00:00Z' },
        { rating: 'good', reviewed_at: '2025-01-01T10:00:00Z' },
        { rating: 'good', reviewed_at: '2025-01-01T12:00:00Z' },
        { rating: 'good', reviewed_at: '2025-01-01T14:00:00Z' }
      ];
      // Today makes it 2 calendar days
      const today = '2025-01-02T10:00:00.000Z';
      
      const result = LearningEngine.processReview(getMockState(3, 3), history, 'good', today);
      expect(result.mastery).toBe(3); // Stays Strong
    });
  });

  describe('Linear Replay Equivalence (replayHistory)', () => {
    function createRng(seed: number) {
      let s = seed >>> 0;
      return () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 0x100000000;
      };
    }

    it('returns null for empty review history', () => {
      expect(LearningEngine.replayHistory([])).toBeNull();
    });

    it('matches step-by-step processReview bit-for-bit across 100 randomized review histories', () => {
      const ratings: ReviewRating[] = ['again', 'hard', 'good', 'easy'];
      const rng = createRng(20260401);

      for (let trial = 0; trial < 100; trial++) {
        const length = 1 + Math.floor(rng() * 50);
        const history: ReviewHistoryRecord[] = [];
        let currentMs = Date.UTC(2025, 0, 1, 8, 0, 0) + trial * 86400_000;

        for (let i = 0; i < length; i++) {
          // Mix same-day reviews (35%) and multi-day gaps (65%)
          const sameDay = rng() < 0.35;
          currentMs += sameDay
            ? Math.floor(rng() * 3600_000) + 60_000
            : (1 + Math.floor(rng() * 5)) * 86400_000 + Math.floor(rng() * 3600_000);

          // Bias ratings across trials to exercise mastery promotion and regressions
          const r = rng();
          let rating: ReviewRating;
          if (trial % 4 === 0) {
            rating = r < 0.15 ? 'again' : r < 0.25 ? 'hard' : r < 0.7 ? 'good' : 'easy';
          } else {
            rating = ratings[Math.floor(r * ratings.length)];
          }

          history.push({
            rating,
            reviewed_at: new Date(currentMs).toISOString(),
          });
        }

        // Reference step-by-step processReview loop
        let refState = getMockState(0, 0);
        const prior: ReviewHistoryRecord[] = [];
        for (const rev of history) {
          const res = LearningEngine.processReview(refState, prior, rev.rating, rev.reviewed_at);
          const isCorrect = rev.rating !== 'again';
          refState = {
            ...refState,
            mastery: res.mastery,
            interval_step: res.interval_step,
            next_review: res.next_review,
            last_reviewed: rev.reviewed_at,
            review_count: refState.review_count + 1,
            correct_count: refState.correct_count + (isCorrect ? 1 : 0),
            wrong_count: refState.wrong_count + (isCorrect ? 0 : 1),
            consecutive_correct: isCorrect ? refState.consecutive_correct + 1 : 0,
          };
          prior.push(rev);
        }

        const linear = LearningEngine.replayHistory(history);
        expect(linear).not.toBeNull();
        expect(linear!.mastery).toBe(refState.mastery);
        expect(linear!.interval_step).toBe(refState.interval_step);
        expect(linear!.next_review).toBe(refState.next_review);
        expect(linear!.last_reviewed).toBe(refState.last_reviewed);
        expect(linear!.review_count).toBe(refState.review_count);
        expect(linear!.correct_count).toBe(refState.correct_count);
        expect(linear!.wrong_count).toBe(refState.wrong_count);
        expect(linear!.consecutive_correct).toBe(refState.consecutive_correct);
      }
    });

    it('counts Hard as recalled in replayHistory without promoting directly to Mastered', () => {
      const history: ReviewHistoryRecord[] = [
        { rating: 'good', reviewed_at: '2025-01-01T10:00:00.000Z' },
        { rating: 'good', reviewed_at: '2025-01-04T10:00:00.000Z' },
        { rating: 'good', reviewed_at: '2025-01-11T10:00:00.000Z' },
        { rating: 'good', reviewed_at: '2025-01-25T10:00:00.000Z' }, // step 4 (30d), 4 good -> Strong (mastery 3)
        { rating: 'hard', reviewed_at: '2025-02-24T10:00:00.000Z' }, // 5th review, Hard: recalled but must NOT promote to Mastered
      ];

      const result = LearningEngine.replayHistory(history);
      expect(result).not.toBeNull();
      expect(result!.review_count).toBe(5);
      expect(result!.correct_count).toBe(5);
      expect(result!.wrong_count).toBe(0);
      expect(result!.consecutive_correct).toBe(5);
      expect(result!.interval_step).toBe(4);
      expect(result!.mastery).toBe(3); // Held at Strong, not promoted to Mastered
    });
  });

  describe('previewIntervals', () => {
    it('computes formatted day strings matching LearningEngine.processReview for all steps 0..7', () => {
      for (let step = 0; step < INTERVAL_STEPS_DAYS.length; step++) {
        const previews = previewIntervals(step);
        const againRes = LearningEngine.processReview(getMockState(1, step), [], 'again', now);
        const hardRes = LearningEngine.processReview(getMockState(1, step), [], 'hard', now);
        const goodRes = LearningEngine.processReview(getMockState(1, step), [], 'good', now);
        const easyRes = LearningEngine.processReview(getMockState(1, step), [], 'easy', now);

        expect(againRes.interval_step).toBe(0);
        expect(previews.again).toBe(`${INTERVAL_STEPS_DAYS[againRes.interval_step]}d · Re-drill`);
        expect(previews.hard).toBe(`${INTERVAL_STEPS_DAYS[hardRes.interval_step]}d`);
        expect(previews.good).toBe(`${INTERVAL_STEPS_DAYS[goodRes.interval_step]}d`);
        expect(previews.easy).toBe(`${INTERVAL_STEPS_DAYS[easyRes.interval_step]}d`);
      }
    });

    it('returns persisted 1d interval without Re-drill suffix when canRequeue is false', () => {
      expect(previewIntervals(0, { canRequeue: false })).toEqual({
        again: '1d',
        hard: '1d',
        good: '3d',
        easy: '7d',
      });
      expect(previewIntervals(4, { canRequeue: false })).toEqual({
        again: '1d',
        hard: '30d',
        good: '60d',
        easy: '120d',
      });
      expect(previewIntervals(6, { canRequeue: false })).toEqual({
        again: '1d',
        hard: '120d',
        good: '180d',
        easy: '180d',
      });
    });

    it('clamps out-of-range interval steps safely', () => {
      expect(previewIntervals(-2)).toEqual({
        again: '1d · Re-drill',
        hard: '1d',
        good: '3d',
        easy: '7d',
      });
      expect(previewIntervals(99)).toEqual({
        again: '1d · Re-drill',
        hard: '180d',
        good: '180d',
        easy: '180d',
      });
    });
  });
});
