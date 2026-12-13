import { Capacitor, registerPlugin } from '@capacitor/core';

export interface SpeakOptions {
  /** BCP-47 language tag (defaults to 'en-US' for target vocabulary). Pass null to use device/browser default. */
  lang?: string | null;
  rate?: number;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (error: Error) => void;
}

interface NativeSpeechPlugin {
  isAvailable(): Promise<{ available: boolean }>;
  speak(options: {
    text: string;
    lang?: string | null;
    rate?: number;
  }): Promise<{ spoken: boolean; interrupted?: boolean }>;
  stop(): Promise<{ stopped: boolean }>;
}

const NativeSpeech = registerPlugin<NativeSpeechPlugin>('NativeSpeech');

const DEFAULT_TARGET_LANG = 'en-US';

let activeSpeechToken = 0;
let activeOnEnd: (() => void) | null = null;

function notifyActiveSpeechEnded(): void {
  const callback = activeOnEnd;
  activeOnEnd = null;
  if (callback) {
    try {
      callback();
    } catch {
      // Ignore UI callback errors during speech teardown
    }
  }
}

function isNativeSpeechAvailable(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('NativeSpeech');
  } catch {
    return false;
  }
}

function isWebSpeechAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    'speechSynthesis' in window &&
    typeof window.speechSynthesis?.speak === 'function' &&
    typeof window.speechSynthesis?.cancel === 'function' &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

export function isSpeechSupported(): boolean {
  return isNativeSpeechAvailable() || isWebSpeechAvailable();
}

export function selectVoice(lang: string = DEFAULT_TARGET_LANG): SpeechSynthesisVoice | null {
  if (!isWebSpeechAvailable() || typeof window.speechSynthesis.getVoices !== 'function') {
    return null;
  }

  let voices: SpeechSynthesisVoice[];
  try {
    voices = window.speechSynthesis.getVoices();
  } catch {
    return null;
  }

  if (!voices || voices.length === 0) return null;

  const normalized = lang.toLowerCase();
  const baseLang = normalized.split('-')[0];

  const exactMatches = voices.filter((v) => v.lang?.toLowerCase() === normalized);
  if (exactMatches.length > 0) {
    return (
      exactMatches.find((v) => v.default) ??
      exactMatches.find((v) => v.localService) ??
      exactMatches[0]
    );
  }

  const prefixMatches = voices.filter((v) => {
    const voiceLang = v.lang?.toLowerCase() ?? '';
    return voiceLang === baseLang || voiceLang.startsWith(`${baseLang}-`);
  });
  if (prefixMatches.length > 0) {
    return (
      prefixMatches.find((v) => v.default) ??
      prefixMatches.find((v) => v.localService) ??
      prefixMatches[0]
    );
  }

  return null;
}

export function stopSpeech(): void {
  activeSpeechToken += 1;
  notifyActiveSpeechEnded();

  if (isNativeSpeechAvailable()) {
    try {
      void Promise.resolve(NativeSpeech.stop()).catch(() => {
        // Ignore stop errors from native TTS engine
      });
    } catch {
      // Ignore synchronous bridge errors
    }
  }

  if (typeof window === 'undefined') return;
  try {
    if ('speechSynthesis' in window && typeof window.speechSynthesis?.cancel === 'function') {
      window.speechSynthesis.cancel();
    }
  } catch {
    // Ignore errors from restricted or unsupported speech synthesis implementations
  }
}

export function speakText(text: string, options: SpeakOptions = {}): boolean {
  const trimmed = text.trim();
  if (!trimmed || !isSpeechSupported()) {
    return false;
  }

  activeSpeechToken += 1;
  const token = activeSpeechToken;
  notifyActiveSpeechEnded();

  const targetLang = options.lang === undefined ? DEFAULT_TARGET_LANG : options.lang;
  const validRate =
    typeof options.rate === 'number' && Number.isFinite(options.rate) ? options.rate : undefined;

  const finishIfCurrent = () => {
    if (token !== activeSpeechToken) return;
    activeOnEnd = null;
    try {
      options.onEnd?.();
    } catch {
      // Ignore UI callback errors
    }
  };

  const failIfCurrent = (error: Error) => {
    if (token !== activeSpeechToken) return;
    activeOnEnd = null;
    try {
      options.onEnd?.();
    } catch {
      // Ignore UI callback errors
    }
    try {
      options.onError?.(error);
    } catch {
      // Ignore UI callback errors
    }
  };

  if (isNativeSpeechAvailable()) {
    activeOnEnd = options.onEnd ?? null;
    try {
      options.onStart?.();
      const nativeOptions: { text: string; lang?: string | null; rate?: number } = {
        text: trimmed,
        lang: targetLang,
      };
      if (validRate !== undefined) {
        nativeOptions.rate = validRate;
      }

      void Promise.resolve(NativeSpeech.speak(nativeOptions))
        .then(() => {
          finishIfCurrent();
        })
        .catch((err: unknown) => {
          const error =
            err instanceof Error
              ? err
              : new Error(typeof err === 'string' && err ? err : 'Pronunciation playback failed');
          failIfCurrent(error);
        });
      return true;
    } catch (err) {
      const error =
        err instanceof Error ? err : new Error('Pronunciation playback failed');
      failIfCurrent(error);
      return false;
    }
  }

  try {
    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(trimmed);

    if (targetLang) {
      utterance.lang = targetLang;
      const voice = selectVoice(targetLang);
      if (voice) {
        utterance.voice = voice;
      }
    }

    if (validRate !== undefined) {
      utterance.rate = validRate;
    }

    utterance.onend = () => {
      finishIfCurrent();
    };
    utterance.onerror = (event: SpeechSynthesisErrorEvent) => {
      const code = event?.error;
      if (code === 'interrupted' || code === 'canceled') {
        finishIfCurrent();
        return;
      }
      failIfCurrent(new Error(code ? `Speech synthesis error: ${code}` : 'Pronunciation playback failed'));
    };

    activeOnEnd = options.onEnd ?? null;
    options.onStart?.();
    window.speechSynthesis.speak(utterance);
    return true;
  } catch (err) {
    const error = err instanceof Error ? err : new Error('Pronunciation playback failed');
    failIfCurrent(error);
    return false;
  }
}
