import { describe, it, expect, afterEach, vi } from 'vitest';
import { isSpeechSupported, selectVoice, speakText, stopSpeech } from '../src/lib/speech';

class MockUtterance {
  text: string;
  lang = '';
  rate = 1;
  voice: SpeechSynthesisVoice | null = null;
  constructor(text: string) {
    this.text = text;
  }
}

describe('Web Speech utility (src/lib/speech.ts)', () => {
  const originalWindow = globalThis.window;
  const originalUtterance = (globalThis as any).SpeechSynthesisUtterance;

  afterEach(() => {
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

    const ok = speakText('  ephemeral  ', { lang: 'en-US', rate: 0.95 });
    expect(ok).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenCalledTimes(1);

    const utterance = speak.mock.calls[0][0] as MockUtterance;
    expect(utterance.text).toBe('ephemeral');
    expect(utterance.lang).toBe('en-US');
    expect(utterance.rate).toBe(0.95);
    expect(utterance.voice?.name).toBe('English US Default');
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
});
