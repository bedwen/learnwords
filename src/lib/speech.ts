export interface SpeakOptions {
  /** BCP-47 language tag (defaults to 'en-US' for target vocabulary). Pass null to use browser default. */
  lang?: string | null;
  rate?: number;
}

const DEFAULT_TARGET_LANG = 'en-US';

export function isSpeechSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    'speechSynthesis' in window &&
    typeof window.speechSynthesis?.speak === 'function' &&
    typeof window.speechSynthesis?.cancel === 'function' &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

export function selectVoice(lang: string = DEFAULT_TARGET_LANG): SpeechSynthesisVoice | null {
  if (!isSpeechSupported() || typeof window.speechSynthesis.getVoices !== 'function') {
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

  try {
    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(trimmed);
    const targetLang = options.lang === undefined ? DEFAULT_TARGET_LANG : options.lang;

    if (targetLang) {
      utterance.lang = targetLang;
      const voice = selectVoice(targetLang);
      if (voice) {
        utterance.voice = voice;
      }
    }

    if (typeof options.rate === 'number' && Number.isFinite(options.rate)) {
      utterance.rate = options.rate;
    }

    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}
