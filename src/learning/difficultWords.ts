import { LearningState, WordWithState } from '../types';

export const DIFFICULT_MIN_REVIEWS = 3;
export const DIFFICULT_MAX_MASTERY_EXCLUSIVE = 4;
export const DIFFICULT_MAX_CONSECUTIVE_CORRECT_EXCLUSIVE = 3;

/**
 * SQL WHERE predicate fragment matching `isDifficultLearningState` for SQLite queries
 * joining `learning_states AS ls`.
 */
export const DIFFICULT_WORD_SQL_CONDITION =
  `ls.mastery < ${DIFFICULT_MAX_MASTERY_EXCLUSIVE} ` +
  `AND ls.consecutive_correct < ${DIFFICULT_MAX_CONSECUTIVE_CORRECT_EXCLUSIVE} ` +
  `AND ls.wrong_count > ls.correct_count ` +
  `AND ls.review_count >= ${DIFFICULT_MIN_REVIEWS}`;

export type DifficultLearningStateFields = Pick<
  LearningState,
  'mastery' | 'consecutive_correct' | 'wrong_count' | 'correct_count' | 'review_count'
>;

/**
 * Shared state-gated difficulty predicate used by both desktop SQLite and mobile IndexedDB.
 * Excludes words that have reached mastery (`mastery >= 4`) or recently recovered
 * (`consecutive_correct >= 3`), while requiring lifetime difficulty (`wrong_count > correct_count`
 * and `review_count >= 3`).
 */
export function isDifficultLearningState(state: DifficultLearningStateFields): boolean {
  return (
    state.mastery < DIFFICULT_MAX_MASTERY_EXCLUSIVE &&
    state.consecutive_correct < DIFFICULT_MAX_CONSECUTIVE_CORRECT_EXCLUSIVE &&
    state.wrong_count > state.correct_count &&
    state.review_count >= DIFFICULT_MIN_REVIEWS
  );
}

/**
 * Orders difficult words by failure ratio descending (`wrong_count / review_count`),
 * with higher `wrong_count` and earlier `next_review` as deterministic tie-breakers.
 */
export function compareDifficultWords(a: WordWithState, b: WordWithState): number {
  const ratioA =
    a.learning_state.review_count > 0
      ? a.learning_state.wrong_count / a.learning_state.review_count
      : 0;
  const ratioB =
    b.learning_state.review_count > 0
      ? b.learning_state.wrong_count / b.learning_state.review_count
      : 0;
  if (ratioB !== ratioA) {
    return ratioB - ratioA;
  }
  if (b.learning_state.wrong_count !== a.learning_state.wrong_count) {
    return b.learning_state.wrong_count - a.learning_state.wrong_count;
  }
  return a.learning_state.next_review.localeCompare(b.learning_state.next_review);
}
