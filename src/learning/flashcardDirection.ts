import { FlashcardDirection } from '../types';

export const FLASHCARD_DIRECTION_STORAGE_KEY = 'learnwords_flashcard_direction';

export function loadFlashcardDirection(): FlashcardDirection {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(FLASHCARD_DIRECTION_STORAGE_KEY);
      if (saved === 'word_to_meaning' || saved === 'meaning_to_word') {
        return saved;
      }
    }
  } catch {
    // Ignore storage access errors in restricted or test environments
  }
  return 'word_to_meaning';
}

export function saveFlashcardDirection(direction: FlashcardDirection): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FLASHCARD_DIRECTION_STORAGE_KEY, direction);
    }
  } catch {
    // Ignore storage access errors in restricted or test environments
  }
}

/**
 * In meaning_to_word mode, speaking the target word before reveal would spoil the answer.
 * In word_to_meaning mode, pronunciation is available on both faces.
 */
export function canSpeakFlashcardWord(
  direction: FlashcardDirection,
  isRevealed: boolean
): boolean {
  return direction === 'word_to_meaning' || isRevealed;
}
