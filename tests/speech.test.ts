import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const { mockNativeSpeak, mockNativeStop, mockNativeIsAvailable, capacitorState } = vi.hoisted(() => ({
  mockNativeSpeak: vi.fn(),
  mockNativeStop: vi.fn(),
  mockNativeIsAvailable: vi.fn(),
  capacitorState: {
    isNative: false,
    isPluginAvailable: false,
  },
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => capacitorState.isNative,
    isPluginAvailable: (name: string) =>
      name === 'NativeSpeech' ? capacitorState.isPluginAvailable : false,
  },
  registerPlugin: (name: string) => {
    if (name === 'NativeSpeech') {
      return {
        isAvailable: (...args: any[]) => mockNativeIsAvailable(...args),
        speak: (...args: any[]) => mockNativeSpeak(...args),
        stop: (...args: any[]) => mockNativeStop(...args),
      };
    }
    return {};
  },
}));

import { isSpeechSupported, selectVoice, speakText, stopSpeech } from '../src/lib/speech';
import {
  SentencePracticeView,
  resolveSentenceKeyAction,
} from '../src/components/study/SentencePracticeView';
import type { WordWithState } from '../src/types';

class MockUtterance {
  text: string;
  lang = '';
  rate = 1;
  voice: SpeechSynthesisVoice | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: { error?: string }) => void) | null = null;
  constructor(text: string) {
    this.text = text;
  }
}

function makeWord(id: string, word: string): WordWithState {
  return {
    id,
    word,
    meaning: `meaning of ${word}`,
    level: 'C1',
    part_of_speech: 'noun',
    example_sentence: `We discovered ${word} along the trail.`,
    example_translation: `Yol boyunca ${word} kesfettik.`,
    created_at: '2025-01-01T00:00:00.000Z',
    updated_at: 1,
    sync_id: `sync-${id}`,
    deleted_at: null,
    learning_state: {
      id: `ls-${id}`,
      word_id: id,
      mastery: 0,
      interval_step: 0,
      next_review: '2025-01-01T00:00:00.000Z',
      last_reviewed: null,
      review_count: 0,
      correct_count: 0,
      wrong_count: 0,
      consecutive_correct: 0,
    },
  };
}

describe('Web Speech utility (src/lib/speech.ts)', () => {
  const originalWindow = globalThis.window;
  const originalUtterance = (globalThis as any).SpeechSynthesisUtterance;

  beforeEach(() => {
    capacitorState.isNative = false;
    capacitorState.isPluginAvailable = false;
    mockNativeSpeak.mockReset();
    mockNativeStop.mockReset();
    mockNativeIsAvailable.mockReset();
  });

  afterEach(() => {
    stopSpeech();
    vi.restoreAllMocks();
    if (originalWindow === undefined) {
      delete (globalThis as any).window;
    } else {
      Object.defineProperty(globalThis, 'window', {
        value: originalWindow,
        writable: true,
        configurable: true,
      });
    }
    if (originalUtterance === undefined) {
      delete (globalThis as any).SpeechSynthesisUtterance;
    } else {
      (globalThis as any).SpeechSynthesisUtterance = originalUtterance;
    }
  });

  it('degrades gracefully when window or speechSynthesis is unavailable', () => {
    delete (globalThis as any).window;
    expect(isSpeechSupported()).toBe(false);
    expect(selectVoice('en-US')).toBeNull();
    expect(speakText('ephemeral')).toBe(false);
    expect(() => stopSpeech()).not.toThrow();

    Object.defineProperty(globalThis, 'window', {
      value: {},
      writable: true,
      configurable: true,
    });
    expect(isSpeechSupported()).toBe(false);
    expect(speakText('ephemeral')).toBe(false);
    expect(() => stopSpeech()).not.toThrow();
  });

  it('cancels overlapping utterances, selects matching voice, and speaks trimmed text', () => {
    const cancel = vi.fn();
    const speak = vi.fn();
    const voices = [
      { name: 'French', lang: 'fr-FR', default: false, localService: true },
      { name: 'English UK', lang: 'en-GB', default: false, localService: true },
      { name: 'English US Default', lang: 'en-US', default: true, localService: true },
    ] as unknown as SpeechSynthesisVoice[];

    Object.defineProperty(globalThis, 'window', {
      value: {
        speechSynthesis: {
          cancel,
          speak,
          getVoices: () => voices,
        },
      },
      writable: true,
      configurable: true,
    });
    (globalThis as any).SpeechSynthesisUtterance = MockUtterance;

    expect(isSpeechSupported()).toBe(true);
    expect(speakText('   ')).toBe(false);
    expect(speak).not.toHaveBeenCalled();

    const onStart = vi.fn();
    const onEnd = vi.fn();
    const ok = speakText('  ephemeral  ', { lang: 'en-US', rate: 0.95, onStart, onEnd });
    expect(ok).toBe(true);
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenCalledTimes(1);

    const utterance = speak.mock.calls[0][0] as MockUtterance;
    expect(utterance.text).toBe('ephemeral');
    expect(utterance.lang).toBe('en-US');
    expect(utterance.rate).toBe(0.95);
    expect(utterance.voice?.name).toBe('English US Default');

    utterance.onend?.();
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('falls back to prefix match when exact locale voice is unavailable', () => {
    const voices = [
      { name: 'English AU', lang: 'en-AU', default: false, localService: true },
    ] as unknown as SpeechSynthesisVoice[];

    Object.defineProperty(globalThis, 'window', {
      value: {
        speechSynthesis: {
          cancel: vi.fn(),
          speak: vi.fn(),
          getVoices: () => voices,
        },
      },
      writable: true,
      configurable: true,
    });
    (globalThis as any).SpeechSynthesisUtterance = MockUtterance;

    expect(selectVoice('en-US')?.name).toBe('English AU');
  });

  it('stopSpeech cancels active speech cleanly', () => {
    const cancel = vi.fn();
    Object.defineProperty(globalThis, 'window', {
      value: {
        speechSynthesis: {
          cancel,
          speak: vi.fn(),
          getVoices: () => [],
        },
      },
      writable: true,
      configurable: true,
    });

    stopSpeech();
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('routes speakText and stopSpeech to NativeSpeech on native Android without window.speechSynthesis', async () => {
    capacitorState.isNative = true;
    capacitorState.isPluginAvailable = true;
    Object.defineProperty(globalThis, 'window', {
      value: {},
      writable: true,
      configurable: true,
    });
    delete (globalThis as any).SpeechSynthesisUtterance;

    let resolveNativeSpeak!: (value: { spoken: boolean }) => void;
    mockNativeSpeak.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveNativeSpeak = resolve;
        })
    );
    mockNativeStop.mockResolvedValue({ stopped: true });

    expect(isSpeechSupported()).toBe(true);
    expect(selectVoice('en-US')).toBeNull();

    const onStart = vi.fn();
    const onEnd = vi.fn();
    const onError = vi.fn();

    const started = speakText('  serendipity  ', {
      lang: 'en-US',
      rate: 0.9,
      onStart,
      onEnd,
      onError,
    });
    expect(started).toBe(true);
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onEnd).not.toHaveBeenCalled();
    expect(mockNativeSpeak).toHaveBeenCalledWith({
      text: 'serendipity',
      lang: 'en-US',
      rate: 0.9,
    });

    resolveNativeSpeak({ spoken: true });
    await Promise.resolve();
    await Promise.resolve();

    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();

    stopSpeech();
    expect(mockNativeStop).toHaveBeenCalledTimes(1);
  });

  it('invokes onError and clears active state when NativeSpeech rejects', async () => {
    capacitorState.isNative = true;
    capacitorState.isPluginAvailable = true;
    Object.defineProperty(globalThis, 'window', {
      value: {},
      writable: true,
      configurable: true,
    });

    mockNativeSpeak.mockRejectedValueOnce(new Error('Voice data missing'));

    const onStart = vi.fn();
    const onEnd = vi.fn();
    const onError = vi.fn();

    const started = speakText('serendipity', { lang: 'en-US', onStart, onEnd, onError });
    expect(started).toBe(true);
    expect(onStart).toHaveBeenCalledTimes(1);

    await Promise.resolve();
    await Promise.resolve();

    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0].message).toContain('Voice data missing');
  });

  it('returns false when both native plugin and Web Speech are unavailable', () => {
    capacitorState.isNative = true;
    capacitorState.isPluginAvailable = false;
    Object.defineProperty(globalThis, 'window', {
      value: {},
      writable: true,
      configurable: true,
    });
    delete (globalThis as any).SpeechSynthesisUtterance;

    expect(isSpeechSupported()).toBe(false);
    expect(speakText('serendipity')).toBe(false);
    expect(mockNativeSpeak).not.toHaveBeenCalled();
  });

  it('hides speaker buttons and disables A shortcut in SentencePracticeView when speech is unsupported', () => {
    capacitorState.isNative = false;
    capacitorState.isPluginAvailable = false;
    Object.defineProperty(globalThis, 'window', {
      value: {},
      writable: true,
      configurable: true,
    });
    delete (globalThis as any).SpeechSynthesisUtterance;

    const word = makeWord('w1', 'serendipity');
    const htmlWithoutSpeech = renderToStaticMarkup(
      React.createElement(SentencePracticeView, {
        queue: [word],
        folders: [],
        onReview: vi.fn(),
        onSwitchToFlashcards: vi.fn(),
        onRefreshQueue: vi.fn(),
        defaultRevealed: true,
      })
    );
    expect(htmlWithoutSpeech).not.toContain('btn-speak-prompt');
    expect(htmlWithoutSpeech).not.toContain('btn-speak-reference');

    expect(
      resolveSentenceKeyAction(
        { key: 'a', ctrlKey: false, metaKey: false, altKey: false },
        {
          isTextInput: false,
          isPracticeTextarea: false,
          isRevealed: false,
          submitting: false,
          hasWord: true,
          direction: 'sentence_to_translation',
          canShowMoreHints: false,
          speechSupported: false,
        }
      )
    ).toBeNull();

    // When native Android TTS bridge is available, both speaker buttons render
    capacitorState.isNative = true;
    capacitorState.isPluginAvailable = true;
    const htmlWithNativeSpeech = renderToStaticMarkup(
      React.createElement(SentencePracticeView, {
        queue: [word],
        folders: [],
        onReview: vi.fn(),
        onSwitchToFlashcards: vi.fn(),
        onRefreshQueue: vi.fn(),
        defaultRevealed: true,
      })
    );
    expect(htmlWithNativeSpeech).toContain('btn-speak-prompt');
    expect(htmlWithNativeSpeech).toContain('btn-speak-reference');
  });
});
