import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  FLASHCARD_DIRECTION_STORAGE_KEY,
  loadFlashcardDirection,
  saveFlashcardDirection,
  canSpeakFlashcardWord,
} from '../src/learning/flashcardDirection';

describe('Flashcard direction preference and audio gating', () => {
  const originalLocalStorage = globalThis.localStorage;
  let store: Map<string, string>;

  beforeEach(() => {
    store = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
        setItem: (key: string, value: string) => {
          store.set(key, String(value));
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
        clear: () => {
          store.clear();
        },
      },
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: originalLocalStorage,
    });
  });

  it('defaults to word_to_meaning when localStorage is empty or invalid', () => {
    expect(loadFlashcardDirection()).toBe('word_to_meaning');

    store.set(FLASHCARD_DIRECTION_STORAGE_KEY, 'invalid_value');
    expect(loadFlashcardDirection()).toBe('word_to_meaning');
  });

  it('persists and restores meaning_to_word and word_to_meaning across reloads', () => {
    saveFlashcardDirection('meaning_to_word');
    expect(store.get(FLASHCARD_DIRECTION_STORAGE_KEY)).toBe('meaning_to_word');
    expect(loadFlashcardDirection()).toBe('meaning_to_word');

    saveFlashcardDirection('word_to_meaning');
    expect(store.get(FLASHCARD_DIRECTION_STORAGE_KEY)).toBe('word_to_meaning');
    expect(loadFlashcardDirection()).toBe('word_to_meaning');
  });

  it('gates audio pronunciation shortcut on unrevealed meaning_to_word cards', () => {
    expect(canSpeakFlashcardWord('word_to_meaning', false)).toBe(true);
    expect(canSpeakFlashcardWord('word_to_meaning', true)).toBe(true);
    expect(canSpeakFlashcardWord('meaning_to_word', false)).toBe(false);
    expect(canSpeakFlashcardWord('meaning_to_word', true)).toBe(true);
  });
});
