import { LearningState, ReviewRating, ReviewHistoryRecord } from '../types';

export type { ReviewHistoryRecord };

export interface EngineResult {
  mastery: number;
  interval_step: number;
  next_review: string;
}

export interface ReplayResult extends EngineResult {
  last_reviewed: string;
  review_count: number;
  correct_count: number;
  wrong_count: number;
  consecutive_correct: number;
}

export const INTERVAL_STEPS_DAYS = [
  1,   // Step 0
  3,   // Step 1
  7,   // Step 2
  14,  // Step 3
  30,  // Step 4
  60,  // Step 5
  120, // Step 6
  180  // Step 7
];

export function formatIntervalDays(days: number): string {
  if (days >= 30 && days % 30 === 0) {
    return `${days / 30}mo`;
  }
  return `${days}d`;
}

export interface PreviewIntervalsOptions {
  canRequeue?: boolean;
}

/**
 * Pure helper that computes formatted next-interval preview labels for all four SRS ratings
 * using INTERVAL_STEPS_DAYS ([1, 3, 7, 14, 30, 60, 120, 180]).
 */
export function previewIntervals(
  intervalStep: number,
  options?: PreviewIntervalsOptions
): Record<ReviewRating, string> {
  const maxStep = INTERVAL_STEPS_DAYS.length - 1;
  const clamped = Math.min(maxStep, Math.max(0, Math.floor(intervalStep || 0)));
  const canRequeue = options?.canRequeue !== false;

  return {
    again: canRequeue
      ? 'This session'
      : `${INTERVAL_STEPS_DAYS[Math.max(0, clamped - 1)]}d`,
    hard: `${INTERVAL_STEPS_DAYS[clamped]}d`,
    good: `${INTERVAL_STEPS_DAYS[Math.min(maxStep, clamped + 1)]}d`,
    easy: `${INTERVAL_STEPS_DAYS[Math.min(maxStep, clamped + 2)]}d`,
  };
}

export function getNextIntervalPreviews(intervalStep: number): Record<ReviewRating, string> {
  return previewIntervals(intervalStep);
}

export class LearningEngine {
  /**
   * Calculate the new state after a review.
   * Pure function, absolutely deterministic.
   */
  static processReview(
    currentState: LearningState,
    history: ReviewHistoryRecord[],
    rating: ReviewRating,
    nowIsoString: string
  ): EngineResult {
    const step = this.computeStep(currentState.mastery, currentState.interval_step, rating);
    const newIntervalStep = step.intervalStep;
    let newMastery = step.mastery;

    // 3. The Mastered Criterion Check
    // "A word may become Mastered only when all conditions are true"
    // We only need to check if the newMastery could be 4 (if it was 3) or if it's already 4.
    if (newMastery === 3 || newMastery === 4) {
      const isMastered = this.checkMasteredCriteria(currentState, history, rating, newIntervalStep, nowIsoString);
      if (isMastered) {
        newMastery = 4;
      } else if (newMastery === 4) {
        newMastery = 3;
      }
    }

    // 4. Calculate next_review date
    return {
      mastery: newMastery,
      interval_step: newIntervalStep,
      next_review: this.computeNextReview(nowIsoString, newIntervalStep),
    };
  }

  /**
   * Replay a chronologically ordered review history in O(R) time with O(1)
   * per-step mastery criteria tracking, sharing exact SRS rules with processReview.
   */
  static replayHistory(
    reviews: ReviewHistoryRecord[],
    initialMastery = 0,
    initialIntervalStep = 0
  ): ReplayResult | null {
    if (reviews.length === 0) {
      return null;
    }

    let mastery = initialMastery;
    let intervalStep = initialIntervalStep;
    let masterySuccessfulCount = 0;
    let masteryConsecutiveSuccessful = 0;
    let correctCount = 0;
    let consecutiveCorrect = 0;
    const distinctDays = new Set<string>();

    for (let i = 0; i < reviews.length; i++) {
      const rev = reviews[i];
      const rating = rev.rating;
      const isMasterySuccess = rating === 'good' || rating === 'easy';
      const isRecalled = rating !== 'again';

      if (isMasterySuccess) {
        masterySuccessfulCount++;
        masteryConsecutiveSuccessful++;
      } else {
        masteryConsecutiveSuccessful = 0;
      }

      if (isRecalled) {
        correctCount++;
        consecutiveCorrect++;
      } else {
        consecutiveCorrect = 0;
      }

      if (distinctDays.size < 3) {
        const reviewedAt = rev.reviewed_at;
        const tIdx = reviewedAt.indexOf('T');
        distinctDays.add(tIdx === -1 ? reviewedAt : reviewedAt.slice(0, tIdx));
      }

      const step = this.computeStep(mastery, intervalStep, rating);
      mastery = step.mastery;
      intervalStep = step.intervalStep;

      if (mastery === 3 || mastery === 4) {
        if (
          this.isMasteredState(
            intervalStep,
            masterySuccessfulCount,
            masteryConsecutiveSuccessful,
            distinctDays.size
          )
        ) {
          mastery = 4;
        } else if (mastery === 4) {
          mastery = 3;
        }
      }
    }

    const lastReviewed = reviews[reviews.length - 1].reviewed_at;

    return {
      mastery,
      interval_step: intervalStep,
      next_review: this.computeNextReview(lastReviewed, intervalStep),
      last_reviewed: lastReviewed,
      review_count: reviews.length,
      correct_count: correctCount,
      wrong_count: reviews.length - correctCount,
      consecutive_correct: consecutiveCorrect,
    };
  }

  private static computeStep(
    currentMastery: number,
    currentIntervalStep: number,
    rating: ReviewRating
  ): { mastery: number; intervalStep: number } {
    let newIntervalStep = currentIntervalStep;
    let newMastery = currentMastery;

    // 1. Calculate new interval step based on rating
    switch (rating) {
      case 'again':
        newIntervalStep = Math.max(0, currentIntervalStep - 1);
        break;
      case 'hard':
        // Stay at current step
        break;
      case 'good':
        newIntervalStep = Math.min(7, currentIntervalStep + 1);
        break;
      case 'easy':
        newIntervalStep = Math.min(7, currentIntervalStep + 2);
        break;
    }

    // 2. Calculate Mastery Progression / Regression
    if (rating === 'again') {
      // Mastery Regression / Transition from New
      if (currentMastery === 0) {
        newMastery = 1; // New -> Learning
      } else if (currentMastery === 1 || currentMastery === 2) {
        newMastery = 1; // Learning, Familiar -> Learning
      } else if (currentMastery === 3) {
        newMastery = 2; // Strong -> Familiar
      } else if (currentMastery === 4) {
        newMastery = 3; // Mastered -> Strong
      }
    } else if (rating === 'hard') {
      if (currentMastery === 0) {
        newMastery = 1; // New -> Learning
      }
    } else if (rating === 'good' || rating === 'easy') {
      // Progression
      if (currentMastery < 3) {
        newMastery = currentMastery + 1;
      }
    }

    return { mastery: newMastery, intervalStep: newIntervalStep };
  }

  private static isMasteredState(
    newIntervalStep: number,
    successfulCount: number,
    consecutiveSuccessful: number,
    distinctDayCount: number
  ): boolean {
    return (
      INTERVAL_STEPS_DAYS[newIntervalStep] >= 30 &&
      successfulCount >= 5 &&
      consecutiveSuccessful >= 3 &&
      distinctDayCount >= 3
    );
  }

  private static computeNextReview(nowIsoString: string, intervalStep: number): string {
    const intervalDays = INTERVAL_STEPS_DAYS[intervalStep];
    const nextReviewDate = new Date(nowIsoString);
    nextReviewDate.setUTCDate(nextReviewDate.getUTCDate() + intervalDays);
    return nextReviewDate.toISOString();
  }

  private static checkMasteredCriteria(
    _currentState: LearningState,
    history: ReviewHistoryRecord[],
    currentRating: ReviewRating,
    newIntervalStep: number,
    nowIsoString: string
  ): boolean {
    // interval is at least 30 days (Step 4)
    if (INTERVAL_STEPS_DAYS[newIntervalStep] < 30) return false;

    const isCurrentSuccessful = currentRating === 'good' || currentRating === 'easy';
    if (!isCurrentSuccessful) return false;

    let successfulCount = 1;
    let consecutiveSuccessful = 1;
    let countingConsecutive = true;
    const distinctDays = new Set<string>();
    const nowTIdx = nowIsoString.indexOf('T');
    distinctDays.add(nowTIdx === -1 ? nowIsoString : nowIsoString.slice(0, nowTIdx));

    for (let i = history.length - 1; i >= 0; i--) {
      const h = history[i];
      const isSuccess = h.rating === 'good' || h.rating === 'easy';
      if (isSuccess) {
        successfulCount++;
        if (countingConsecutive) {
          consecutiveSuccessful++;
        }
      } else {
        countingConsecutive = false;
      }

      if (distinctDays.size < 3) {
        const tIdx = h.reviewed_at.indexOf('T');
        distinctDays.add(tIdx === -1 ? h.reviewed_at : h.reviewed_at.slice(0, tIdx));
      }
    }

    return this.isMasteredState(
      newIntervalStep,
      successfulCount,
      consecutiveSuccessful,
      distinctDays.size
    );
  }
}
