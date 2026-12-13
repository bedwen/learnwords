export type SentenceHintKind = 'part_of_speech' | 'masked_word' | 'target_word';

export interface SentenceHintStep {
  kind: SentenceHintKind;
  value: string;
}

export interface SentenceHintSource {
  word: string;
  part_of_speech?: string | null;
}

function maskSingleToken(token: string): string {
  const chars = Array.from(token);
  if (chars.length === 0) return '';
  if (chars.length === 1) return '_';
  if (chars.length === 2) return `${chars[0]} _`;

  const middle = new Array<string>(chars.length - 2).fill('_');
  return [chars[0], ...middle, chars[chars.length - 1]].join(' ');
}

/**
 * Produces a masked first-letter cue for a target vocabulary word or phrase
 * (e.g. "lucid" -> "l _ _ _ d", "up" -> "u _").
 */
export function maskTargetWord(word: string): string {
  const trimmed = word.trim();
  if (!trimmed) return '';
  return trimmed
    .split(/\s+/)
    .map(maskSingleToken)
    .filter(Boolean)
    .join('  ');
}

/**
 * Builds the ordered adaptive hint ladder for Translation -> Sentence mode:
 * 1. part_of_speech (omitted when null or blank)
 * 2. masked first-letter target cue
 * 3. full target word
 */
export function buildSentenceHints(source?: SentenceHintSource | null): SentenceHintStep[] {
  if (!source) return [];

  const steps: SentenceHintStep[] = [];
  const pos = source.part_of_speech?.trim();
  if (pos) {
    steps.push({ kind: 'part_of_speech', value: pos });
  }

  const targetWord = source.word?.trim();
  if (targetWord) {
    const masked = maskTargetWord(targetWord);
    if (masked) {
      steps.push({ kind: 'masked_word', value: masked });
    }
    steps.push({ kind: 'target_word', value: targetWord });
  }

  return steps;
}

/**
 * Returns the next hint button label for the current hint level, or null when
 * all hints in the ladder have been revealed.
 */
export function getNextHintButtonLabel(
  steps: SentenceHintStep[],
  hintLevel: number
): string | null {
  if (hintLevel >= steps.length) return null;
  if (hintLevel <= 0) return 'Show hint';

  const nextStep = steps[hintLevel];
  if (nextStep.kind === 'masked_word') {
    return 'Show letter cue';
  }
  if (nextStep.kind === 'target_word') {
    return 'Show target word';
  }
  return 'Show hint';
}

function getHintKindLabel(kind: SentenceHintKind): string {
  switch (kind) {
    case 'part_of_speech':
      return 'part of speech';
    case 'masked_word':
      return 'letter cue';
    case 'target_word':
      return 'target word';
  }
}

/**
 * Formats a concise, calm summary of hints revealed before self-rating
 * (e.g. "Used 2 hints: part of speech, letter cue"), or returns null when no
 * hints were revealed.
 */
export function formatHintUsageSummary(
  steps: SentenceHintStep[],
  hintLevel: number
): string | null {
  if (hintLevel <= 0 || steps.length === 0) return null;
  const used = steps.slice(0, hintLevel);
  if (used.length === 0) return null;
  const labels = used.map((step) => getHintKindLabel(step.kind));
  const unit = used.length === 1 ? 'hint' : 'hints';
  return `Used ${used.length} ${unit}: ${labels.join(', ')}`;
}
