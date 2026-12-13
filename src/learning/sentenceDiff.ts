export type ReferenceDiffStatus = 'matched' | 'missing';
export type AnswerDiffStatus = 'matched' | 'extra';

export interface ReferenceDiffSpan {
  text: string;
  status: ReferenceDiffStatus;
}

export interface AnswerDiffSpan {
  text: string;
  status: AnswerDiffStatus;
}

export interface SentenceDiffResult {
  referenceSpans: ReferenceDiffSpan[];
  answerSpans: AnswerDiffSpan[];
}

/**
 * Normalizes a whitespace-delimited token for case- and punctuation-insensitive
 * comparison while preserving Unicode letters and numbers.
 */
export function normalizeWordToken(token: string): string {
  const lowered = token.toLowerCase().replace(/[\u2018\u2019]/g, "'");
  const stripped = lowered.replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, '');
  return stripped.length > 0 ? stripped : lowered;
}

function splitWhitespaceTokens(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  return trimmed.split(/\s+/);
}

/**
 * Computes a lightweight word-level LCS diff between a reference sentence and
 * the learner's typed answer. Capitalization and leading/trailing punctuation
 * differences are treated as matches.
 */
export function diffSentenceWords(reference: string, answer: string): SentenceDiffResult {
  const refTokens = splitWhitespaceTokens(reference);
  const ansTokens = splitWhitespaceTokens(answer);

  if (refTokens.length === 0 && ansTokens.length === 0) {
    return { referenceSpans: [], answerSpans: [] };
  }
  if (ansTokens.length === 0) {
    return {
      referenceSpans: refTokens.map((text) => ({ text, status: 'missing' })),
      answerSpans: [],
    };
  }
  if (refTokens.length === 0) {
    return {
      referenceSpans: [],
      answerSpans: ansTokens.map((text) => ({ text, status: 'extra' })),
    };
  }

  const refNorm = refTokens.map(normalizeWordToken);
  const ansNorm = ansTokens.map(normalizeWordToken);

  const m = refNorm.length;
  const n = ansNorm.length;

  // Build bottom-up LCS length table
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (refNorm[i] === ansNorm[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const refMatched = new Array<boolean>(m).fill(false);
  const ansMatched = new Array<boolean>(n).fill(false);

  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (refNorm[i] === ansNorm[j]) {
      refMatched[i] = true;
      ansMatched[j] = true;
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      i++;
    } else {
      j++;
    }
  }

  return {
    referenceSpans: refTokens.map((text, idx) => ({
      text,
      status: refMatched[idx] ? 'matched' : 'missing',
    })),
    answerSpans: ansTokens.map((text, idx) => ({
      text,
      status: ansMatched[idx] ? 'matched' : 'extra',
    })),
  };
}

function extractNormalizedWords(text: string): string[] {
  const normalized = text.toLowerCase().replace(/[\u2018\u2019]/g, "'");
  const matches = normalized.match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu);
  return matches ?? [];
}

/**
 * Checks whether the target vocabulary word (or multi-word phrase) appears as
 * a whole-word, case-insensitive match inside the learner's typed input.
 */
export function containsTargetWord(input: string, targetWord: string): boolean {
  const targetTokens = extractNormalizedWords(targetWord);
  if (targetTokens.length === 0) return false;

  const inputTokens = extractNormalizedWords(input);
  if (inputTokens.length < targetTokens.length) return false;

  const limit = inputTokens.length - targetTokens.length;
  for (let start = 0; start <= limit; start++) {
    let allMatch = true;
    for (let offset = 0; offset < targetTokens.length; offset++) {
      if (inputTokens[start + offset] !== targetTokens[offset]) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) return true;
  }

  return false;
}
