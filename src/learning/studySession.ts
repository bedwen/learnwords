import {
  ReviewRating,
  SessionReviewItem,
  StudyMode,
  StudySessionKind,
  WordWithState,
} from '../types';

export type { StudySessionKind };

export const MAX_REDRILL_RETRIES = 2;
export const REQUEUE_MIN_OFFSET = 2;
export const REQUEUE_MAX_OFFSET = 3;
export const UNDO_WINDOW_MS = 5000;

export interface StudySessionState {
  queue: WordWithState[];
  sessionReviews: SessionReviewItem[];
  reDrillCounts: Record<string, number>;
  missedWords: WordWithState[];
  sessionKind?: StudySessionKind;
}

export interface SentenceAttemptSnapshot {
  input: string;
  hintLevel: number;
}

export interface PendingReview {
  wordId: string;
  wordText: string;
  rating: ReviewRating;
  mode: StudyMode;
  shouldSubmitReview: boolean;
  isPracticeRating?: boolean;
  previousState: StudySessionState;
  sentenceAttempt?: SentenceAttemptSnapshot;
}

export interface StudyRatingTransition extends StudySessionState {
  sessionKind: StudySessionKind;
  shouldSubmitReview: boolean;
  wasRequeued: boolean;
}

/**
 * Patches an edited word in place across `queue` and `missedWords` without
 * resetting queue order, session progress, or in-session `learning_state`.
 */
export function patchWordInSession(
  state: StudySessionState,
  updatedWord: WordWithState
): StudySessionState {
  const mergeWord = (existing: WordWithState): WordWithState =>
    existing.id === updatedWord.id
      ? {
          ...existing,
          ...updatedWord,
          learning_state: existing.learning_state,
        }
      : existing;

  return {
    ...state,
    queue: state.queue.map(mergeWord),
    missedWords: state.missedWords.map(mergeWord),
  };
}

export function isReDrillCard(
  wordId: string,
  reDrillCounts: Record<string, number>
): boolean {
  return (reDrillCounts[wordId] ?? 0) > 0;
}

export function canRequeueCard(
  wordId: string,
  reDrillCounts: Record<string, number>
): boolean {
  return (reDrillCounts[wordId] ?? 0) < MAX_REDRILL_RETRIES;
}

export function countActiveReDrills(
  queue: WordWithState[],
  reDrillCounts: Record<string, number>
): number {
  let count = 0;
  for (const word of queue) {
    if ((reDrillCounts[word.id] ?? 0) > 0) {
      count++;
    }
  }
  return count;
}

/**
 * Returns true only while a study session is actively in progress with at least
 * one recorded review or active re-drill remaining in a non-empty queue.
 */
export function hasActiveStudyProgress(
  queue: WordWithState[],
  sessionReviews: SessionReviewItem[],
  reDrillCounts: Record<string, number>
): boolean {
  if (queue.length === 0) return false;
  return sessionReviews.length > 0 || countActiveReDrills(queue, reDrillCounts) > 0;
}

/**
 * Computes the next in-session queue, re-drill tracking map, session review log,
 * and missed-words collection for a single rating action.
 *
 * - Initial scheduled attempts (`sessionKind === 'scheduled'` and `retryCount === 0`)
 *   submit a review to persistence and regress in-memory interval_step on `again`.
 * - Re-drill attempts (`retryCount >= 1`) and `practice` sessions never submit reviews
 *   and never regress `interval_step` or `sentence_interval_step` in memory.
 * - Initial attempts (`retryCount === 0`) record in `sessionReviews` and track `again`/`hard`
 *   in `missedWords` for local progress and `SessionSummary`.
 * - Rating `again` re-inserts the card 2 to 3 positions ahead while `retryCount < MAX_REDRILL_RETRIES` (2).
 */
export function applyStudyRating(
  state: StudySessionState,
  rating: ReviewRating,
  mode: StudyMode
): StudyRatingTransition {
  const sessionKind: StudySessionKind = state.sessionKind ?? 'scheduled';

  if (state.queue.length === 0) {
    return {
      ...state,
      sessionKind,
      shouldSubmitReview: false,
      wasRequeued: false,
    };
  }

  const currentWord = state.queue[0];
  const rest = state.queue.slice(1);
  const retryCount = state.reDrillCounts[currentWord.id] ?? 0;
  const isReDrill = retryCount > 0;
  const isPractice = sessionKind === 'practice';
  const isInitialAttempt = !isReDrill;
  const shouldSubmitReview = !isPractice && isInitialAttempt;

  const nextSessionReviews = isInitialAttempt
    ? [...state.sessionReviews, { wordId: currentWord.id, rating, mode }]
    : state.sessionReviews;

  let nextMissedWords = state.missedWords;
  if (isInitialAttempt && (rating === 'again' || rating === 'hard')) {
    const alreadyTracked = state.missedWords.some((w) => w.id === currentWord.id);
    if (!alreadyTracked) {
      nextMissedWords = [...state.missedWords, currentWord];
    }
  }

  const nextReDrillCounts = { ...state.reDrillCounts };
  let nextQueue = rest;
  let wasRequeued = false;

  if (rating === 'again' && retryCount < MAX_REDRILL_RETRIES) {
    let requeuedWord: WordWithState = currentWord;

    if (shouldSubmitReview) {
      const currentStep =
        mode === 'sentences'
          ? (currentWord.learning_state.sentence_interval_step ??
              currentWord.learning_state.interval_step)
          : currentWord.learning_state.interval_step;
      const regressedStep = Math.max(0, currentStep - 1);

      requeuedWord = {
        ...currentWord,
        learning_state: {
          ...currentWord.learning_state,
          ...(mode === 'sentences'
            ? { sentence_interval_step: regressedStep }
            : { interval_step: regressedStep }),
        },
      };
    }

    const targetOffset =
      rest.length >= REQUEUE_MAX_OFFSET ? REQUEUE_MAX_OFFSET : REQUEUE_MIN_OFFSET;
    const insertAt = Math.min(targetOffset, rest.length);
    nextQueue = [...rest.slice(0, insertAt), requeuedWord, ...rest.slice(insertAt)];
    nextReDrillCounts[currentWord.id] = retryCount + 1;
    wasRequeued = true;
  } else {
    delete nextReDrillCounts[currentWord.id];
  }

  return {
    queue: nextQueue,
    sessionReviews: nextSessionReviews,
    reDrillCounts: nextReDrillCounts,
    missedWords: nextMissedWords,
    sessionKind,
    shouldSubmitReview,
    wasRequeued,
  };
}
