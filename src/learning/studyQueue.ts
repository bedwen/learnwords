import { StudyMode, WordWithState } from '../types';

export const NEW_WORDS_PER_SESSION_PRESETS = [0, 5, 10, 15, 20] as const;
export type NewWordsPerSessionPreset = (typeof NEW_WORDS_PER_SESSION_PRESETS)[number];

export const DEFAULT_NEW_WORDS_PER_SESSION: NewWordsPerSessionPreset = 10;
export const DEFAULT_STUDY_QUEUE_LIMIT = 50;
export const NEW_WORDS_LIMIT_STORAGE_KEY = 'learnwords_new_words_per_session';

export function isNewWordsPreset(value: number): value is NewWordsPerSessionPreset {
  return (NEW_WORDS_PER_SESSION_PRESETS as readonly number[]).includes(value);
}

export function normalizeNewWordLimit(value?: number | string | null): number {
  if (value === undefined || value === null || value === '') {
    return DEFAULT_NEW_WORDS_PER_SESSION;
  }
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return DEFAULT_NEW_WORDS_PER_SESSION;
  }
  return Math.floor(parsed);
}

export function loadNewWordsPerSession(): NewWordsPerSessionPreset {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(NEW_WORDS_LIMIT_STORAGE_KEY);
      if (saved !== null) {
        const parsed = Number(saved);
        if (Number.isInteger(parsed) && isNewWordsPreset(parsed)) {
          return parsed;
        }
      }
    }
  } catch {
    // Ignore storage access errors in restricted or test environments
  }
  return DEFAULT_NEW_WORDS_PER_SESSION;
}

export function saveNewWordsPerSession(limit: NewWordsPerSessionPreset): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(NEW_WORDS_LIMIT_STORAGE_KEY, String(limit));
    }
  } catch {
    // Ignore storage access errors in restricted or test environments
  }
}

/**
 * Deterministic FNV-1a 32-bit hash used to break identical next_review timestamp ties
 * (e.g., after batch CSV imports) identically across SQLite and IndexedDB without
 * falling back to raw import order.
 */
export function hashDeterministicKey(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function isSentenceEligibleWord(word: Pick<WordWithState, 'example_sentence' | 'example_translation' | 'deleted_at'>): boolean {
  return (
    !word.deleted_at &&
    (word.example_sentence?.trim() || '').length > 0 &&
    (word.example_translation?.trim() || '').length > 0
  );
}

export function isNewStudyCard(word: WordWithState, mode: StudyMode): boolean {
  if (mode === 'sentences') {
    return (word.learning_state.sentence_mastery ?? 0) === 0;
  }
  return word.learning_state.mastery === 0;
}

export function isDueReviewCard(word: WordWithState, mode: StudyMode, nowIso: string): boolean {
  if (mode === 'sentences') {
    const sentenceMastery = word.learning_state.sentence_mastery ?? 0;
    if (sentenceMastery <= 0) return false;
    const sentenceNext = word.learning_state.sentence_next_review;
    return !sentenceNext || sentenceNext <= nowIso;
  }
  return word.learning_state.mastery > 0 && word.learning_state.next_review <= nowIso;
}

function getScheduledTimestamp(word: WordWithState, mode: StudyMode): string {
  if (mode === 'sentences') {
    return word.learning_state.sentence_next_review || word.learning_state.next_review || '';
  }
  return word.learning_state.next_review || '';
}

function compareByScheduleWithTieBreaker(a: WordWithState, b: WordWithState, mode: StudyMode): number {
  const aNext = getScheduledTimestamp(a, mode);
  const bNext = getScheduledTimestamp(b, mode);
  if (aNext !== bNext) {
    return aNext < bNext ? -1 : 1;
  }
  const aHash = hashDeterministicKey(a.sync_id || a.id);
  const bHash = hashDeterministicKey(b.sync_id || b.id);
  if (aHash !== bHash) {
    return aHash - bHash;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Evenly interleaves capped new cards across due reviews using integer proportional spacing.
 * Always begins with a due review when due cards are present so sessions open with familiar recall.
 */
export function interleaveStudyCards<T>(dueCards: T[], newCards: T[]): T[] {
  const dueCount = dueCards.length;
  const newCount = newCards.length;
  if (dueCount === 0) return [...newCards];
  if (newCount === 0) return [...dueCards];

  const result: T[] = [];
  let dueIdx = 0;
  let newIdx = 0;

  while (dueIdx < dueCount && newIdx < newCount) {
    if (dueIdx === 0 || dueIdx * newCount <= newIdx * dueCount) {
      result.push(dueCards[dueIdx++]);
    } else {
      result.push(newCards[newIdx++]);
    }
  }

  while (dueIdx < dueCount) {
    result.push(dueCards[dueIdx++]);
  }
  while (newIdx < newCount) {
    result.push(newCards[newIdx++]);
  }

  return result;
}

export interface ShapeStudyQueueOptions {
  limit?: number;
  mode?: StudyMode;
  practiceAll?: boolean;
  newLimit?: number;
  nowIso?: string;
}

/**
 * Shared queue-shaping helper called by both SQLite StudyService and IndexedDB LocalRepository
 * so desktop and mobile produce identical queue ordering, capping, and sentence gating.
 */
export function shapeStudyQueue(
  candidates: WordWithState[],
  options: ShapeStudyQueueOptions = {}
): WordWithState[] {
  const limit = Math.max(0, Math.floor(options.limit ?? DEFAULT_STUDY_QUEUE_LIMIT));
  const mode: StudyMode = options.mode === 'sentences' ? 'sentences' : 'words';
  const practiceAll = options.practiceAll === true;
  const newLimit = normalizeNewWordLimit(options.newLimit);
  const nowIso = options.nowIso ?? new Date().toISOString();

  if (limit === 0) return [];

  const activeCandidates = candidates.filter((w) => !w.deleted_at);

  if (practiceAll) {
    const eligible =
      mode === 'sentences'
        ? activeCandidates.filter((w) => isSentenceEligibleWord(w))
        : activeCandidates;

    const sorted = [...eligible].sort((a, b) => {
      const aIsNew = isNewStudyCard(a, mode) ? 1 : 0;
      const bIsNew = isNewStudyCard(b, mode) ? 1 : 0;
      if (aIsNew !== bIsNew) {
        return aIsNew - bIsNew;
      }
      return compareByScheduleWithTieBreaker(a, b, mode);
    });

    return sorted.slice(0, limit);
  }

  const dueCards: WordWithState[] = [];
  const newCards: WordWithState[] = [];

  for (const word of activeCandidates) {
    if (mode === 'sentences') {
      if (!isSentenceEligibleWord(word)) continue;
      // Scheduled Sentence Practice requires prior flashcard exposure (mastery >= 1)
      if (word.learning_state.mastery < 1) continue;
    }

    if (isNewStudyCard(word, mode)) {
      newCards.push(word);
    } else if (isDueReviewCard(word, mode, nowIso)) {
      dueCards.push(word);
    }
  }

  dueCards.sort((a, b) => compareByScheduleWithTieBreaker(a, b, mode));
  newCards.sort((a, b) => compareByScheduleWithTieBreaker(a, b, mode));

  const selectedDue = dueCards.slice(0, limit);
  const remainingSlots = Math.max(0, limit - selectedDue.length);
  const selectedNew = newCards.slice(0, Math.min(newLimit, remainingSlots));

  return interleaveStudyCards(selectedDue, selectedNew);
}

/**
 * Computes the paced session count matching shapeStudyQueue so HomeSummary's dueForReview
 * and dueSentences stay aligned with the active study session size.
 */
export function computePacedQueueCount(
  dueReviewCount: number,
  newCardCount: number,
  newLimit: number = DEFAULT_NEW_WORDS_PER_SESSION,
  sessionLimit: number = DEFAULT_STUDY_QUEUE_LIMIT
): number {
  const safeDue = Math.max(0, Math.floor(dueReviewCount));
  const safeNew = Math.max(0, Math.floor(newCardCount));
  const safeNewLimit = normalizeNewWordLimit(newLimit);
  const safeLimit = Math.max(0, Math.floor(sessionLimit));

  const selectedDue = Math.min(safeDue, safeLimit);
  const remainingSlots = Math.max(0, safeLimit - selectedDue);
  const selectedNew = Math.min(safeNew, safeNewLimit, remainingSlots);
  return selectedDue + selectedNew;
}

export function countQueueSplit(
  queue: WordWithState[],
  mode: StudyMode
): { dueCount: number; newCount: number } {
  let dueCount = 0;
  let newCount = 0;
  for (const word of queue) {
    if (isNewStudyCard(word, mode)) {
      newCount++;
    } else {
      dueCount++;
    }
  }
  return { dueCount, newCount };
}
