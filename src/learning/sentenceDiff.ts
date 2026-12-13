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

const IRREGULAR_WORD_FAMILIES: readonly (readonly string[])[] = [
  // Common irregular verbs
  ['be', 'am', 'is', 'are', 'was', 'were', 'been', 'being'],
  ['have', 'has', 'had', 'having'],
  ['do', 'does', 'did', 'done', 'doing'],
  ['go', 'goes', 'went', 'gone', 'going'],
  ['run', 'runs', 'ran', 'running'],
  ['give', 'gives', 'gave', 'given', 'giving'],
  ['take', 'takes', 'took', 'taken', 'taking'],
  ['make', 'makes', 'made', 'making'],
  ['come', 'comes', 'came', 'coming'],
  ['see', 'sees', 'saw', 'seen', 'seeing'],
  ['know', 'knows', 'knew', 'known', 'knowing'],
  ['get', 'gets', 'got', 'gotten', 'getting'],
  ['find', 'finds', 'found', 'finding'],
  ['think', 'thinks', 'thought', 'thinking'],
  ['tell', 'tells', 'told', 'telling'],
  ['become', 'becomes', 'became', 'becoming'],
  ['leave', 'leaves', 'left', 'leaving'],
  ['feel', 'feels', 'felt', 'feeling'],
  ['bring', 'brings', 'brought', 'bringing'],
  ['begin', 'begins', 'began', 'begun', 'beginning'],
  ['keep', 'keeps', 'kept', 'keeping'],
  ['hold', 'holds', 'held', 'holding'],
  ['write', 'writes', 'wrote', 'written', 'writing'],
  ['stand', 'stands', 'stood', 'standing'],
  ['hear', 'hears', 'heard', 'hearing'],
  ['mean', 'means', 'meant', 'meaning'],
  ['meet', 'meets', 'met', 'meeting'],
  ['pay', 'pays', 'paid', 'paying'],
  ['sit', 'sits', 'sat', 'sitting'],
  ['speak', 'speaks', 'spoke', 'spoken', 'speaking'],
  ['lie', 'lies', 'lay', 'lain', 'lying'],
  ['lay', 'lays', 'laid', 'laying'],
  ['lead', 'leads', 'led', 'leading'],
  ['read', 'reads', 'reading'],
  ['grow', 'grows', 'grew', 'grown', 'growing'],
  ['lose', 'loses', 'lost', 'losing'],
  ['fall', 'falls', 'fell', 'fallen', 'falling'],
  ['send', 'sends', 'sent', 'sending'],
  ['build', 'builds', 'built', 'building'],
  ['understand', 'understands', 'understood', 'understanding'],
  ['draw', 'draws', 'drew', 'drawn', 'drawing'],
  ['break', 'breaks', 'broke', 'broken', 'breaking'],
  ['spend', 'spends', 'spent', 'spending'],
  ['cut', 'cuts', 'cutting'],
  ['rise', 'rises', 'rose', 'risen', 'rising'],
  ['drive', 'drives', 'drove', 'driven', 'driving'],
  ['buy', 'buys', 'bought', 'buying'],
  ['wear', 'wears', 'wore', 'worn', 'wearing'],
  ['choose', 'chooses', 'chose', 'chosen', 'choosing'],
  ['seek', 'seeks', 'sought', 'seeking'],
  ['throw', 'throws', 'threw', 'thrown', 'throwing'],
  ['catch', 'catches', 'caught', 'catching'],
  ['deal', 'deals', 'dealt', 'dealing'],
  ['win', 'wins', 'won', 'winning'],
  ['forget', 'forgets', 'forgot', 'forgotten', 'forgetting'],
  ['sell', 'sells', 'sold', 'selling'],
  ['fight', 'fights', 'fought', 'fighting'],
  ['bear', 'bears', 'bore', 'borne', 'born', 'bearing'],
  ['teach', 'teaches', 'taught', 'teaching'],
  ['eat', 'eats', 'ate', 'eaten', 'eating'],
  ['drink', 'drinks', 'drank', 'drunk', 'drinking'],
  ['sing', 'sings', 'sang', 'sung', 'singing'],
  ['swim', 'swims', 'swam', 'swum', 'swimming'],
  ['fly', 'flies', 'flew', 'flown', 'flying'],
  ['blow', 'blows', 'blew', 'blown', 'blowing'],
  ['hide', 'hides', 'hid', 'hidden', 'hiding'],
  ['ride', 'rides', 'rode', 'ridden', 'riding'],
  ['ring', 'rings', 'rang', 'rung', 'ringing'],
  ['shake', 'shakes', 'shook', 'shaken', 'shaking'],
  ['sleep', 'sleeps', 'slept', 'sleeping'],
  ['steal', 'steals', 'stole', 'stolen', 'stealing'],
  ['stick', 'sticks', 'stuck', 'sticking'],
  ['strike', 'strikes', 'struck', 'stricken', 'striking'],
  ['swear', 'swears', 'swore', 'sworn', 'swearing'],
  ['sweep', 'sweeps', 'swept', 'sweeping'],
  ['tear', 'tears', 'tore', 'torn', 'tearing'],
  ['wake', 'wakes', 'woke', 'woken', 'waking'],
  ['say', 'says', 'said', 'saying'],
  ['bend', 'bends', 'bent', 'bending'],
  ['bite', 'bites', 'bit', 'bitten', 'biting'],
  ['bleed', 'bleeds', 'bled', 'bleeding'],
  ['burn', 'burns', 'burnt', 'burned', 'burning'],
  ['creep', 'creeps', 'crept', 'creeping'],
  ['dig', 'digs', 'dug', 'digging'],
  ['feed', 'feeds', 'fed', 'feeding'],
  ['flee', 'flees', 'fled', 'fleeing'],
  ['forgive', 'forgives', 'forgave', 'forgiven', 'forgiving'],
  ['freeze', 'freezes', 'froze', 'frozen', 'freezing'],
  ['hang', 'hangs', 'hung', 'hanged', 'hanging'],
  ['lend', 'lends', 'lent', 'lending'],
  ['light', 'lights', 'lit', 'lighted', 'lighting'],
  ['shine', 'shines', 'shone', 'shining'],
  ['shoot', 'shoots', 'shot', 'shooting'],
  ['shrink', 'shrinks', 'shrank', 'shrunk', 'shrinking'],
  ['sink', 'sinks', 'sank', 'sunk', 'sinking'],
  ['slide', 'slides', 'slid', 'sliding'],
  ['spin', 'spins', 'spun', 'spinning'],
  ['swing', 'swings', 'swung', 'swinging'],
  ['weave', 'weaves', 'wove', 'woven', 'weaving'],
  ['weep', 'weeps', 'wept', 'weeping'],
  ['withdraw', 'withdraws', 'withdrew', 'withdrawn', 'withdrawing'],
  ['overcome', 'overcomes', 'overcame', 'overcoming'],
  ['undertake', 'undertakes', 'undertook', 'undertaken', 'undertaking'],
  ['forbid', 'forbids', 'forbade', 'forbidden', 'forbidding'],
  ['arise', 'arises', 'arose', 'arisen', 'arising'],
  ['awake', 'awakes', 'awoke', 'awoken', 'awaking'],
  // Common irregular nouns
  ['child', 'children'],
  ['person', 'people'],
  ['man', 'men'],
  ['woman', 'women'],
  ['foot', 'feet'],
  ['tooth', 'teeth'],
  ['goose', 'geese'],
  ['mouse', 'mice'],
  ['ox', 'oxen'],
  ['cactus', 'cacti'],
  ['focus', 'foci'],
  ['fungus', 'fungi'],
  ['nucleus', 'nuclei'],
  ['radius', 'radii'],
  ['stimulus', 'stimuli'],
  ['analysis', 'analyses'],
  ['basis', 'bases'],
  ['crisis', 'crises'],
  ['diagnosis', 'diagnoses'],
  ['hypothesis', 'hypotheses'],
  ['oasis', 'oases'],
  ['thesis', 'theses'],
  ['criterion', 'criteria'],
  ['phenomenon', 'phenomena'],
  ['datum', 'data'],
  ['medium', 'media'],
  ['index', 'indices'],
  ['appendix', 'appendices'],
  ['matrix', 'matrices'],
  // Common irregular comparatives / superlatives
  ['good', 'better', 'best'],
  ['bad', 'worse', 'worst'],
  ['far', 'farther', 'farthest', 'further', 'furthest'],
];

const IRREGULAR_FAMILY_MAP: Map<string, Set<string>[]> = (() => {
  const map = new Map<string, Set<string>[]>();
  for (const family of IRREGULAR_WORD_FAMILIES) {
    const set = new Set(family);
    for (const form of family) {
      const existing = map.get(form);
      if (existing) {
        existing.push(set);
      } else {
        map.set(form, [set]);
      }
    }
  }
  return map;
})();

const CONSONANT_Y_RE = /[bcdfghjklmnpqrstvwxyz]y$/;
const ES_SUFFIX_RE = /(?:s|sh|ch|x|z|o)$/;
const CVC_DOUBLE_RE = /(?:qu|[^aeiou])[aeiou][bcdfghjklmnpqrstvz]$/;

function stripPossessive(token: string): string {
  return token.endsWith("'s") && token.length > 2 ? token.slice(0, -2) : token;
}

function sharesIrregularFamily(a: string, b: string): boolean {
  const families = IRREGULAR_FAMILY_MAP.get(a);
  if (!families) return false;
  return families.some((family) => family.has(b));
}

function generateRegularInflections(base: string): Set<string> {
  const forms = new Set<string>([base]);
  if (base.length < 3) {
    return forms;
  }

  forms.add(`${base}'s`);
  forms.add(`${base}s`);

  if (ES_SUFFIX_RE.test(base)) {
    forms.add(`${base}es`);
  }

  if (CONSONANT_Y_RE.test(base)) {
    const stem = base.slice(0, -1);
    forms.add(`${stem}ies`);
    forms.add(`${stem}ied`);
    forms.add(`${stem}ier`);
    forms.add(`${stem}iest`);
  }

  if (base.endsWith('fe')) {
    forms.add(`${base.slice(0, -2)}ves`);
  } else if (base.endsWith('f')) {
    forms.add(`${base.slice(0, -1)}ves`);
  }

  if (base.endsWith('e')) {
    forms.add(`${base}d`);
    forms.add(`${base}r`);
    forms.add(`${base}st`);
    if (base.endsWith('ie')) {
      forms.add(`${base.slice(0, -2)}ying`);
    } else if (base.endsWith('ee') || base.endsWith('oe') || base.endsWith('ye')) {
      forms.add(`${base}ing`);
    } else {
      forms.add(`${base.slice(0, -1)}ing`);
    }
  } else {
    forms.add(`${base}ed`);
    forms.add(`${base}ing`);
    forms.add(`${base}er`);
    forms.add(`${base}est`);

    if (CVC_DOUBLE_RE.test(base)) {
      const doubled = `${base}${base[base.length - 1]}`;
      forms.add(`${doubled}ed`);
      forms.add(`${doubled}ing`);
      forms.add(`${doubled}er`);
      forms.add(`${doubled}est`);
    }

    if (base.endsWith('ic') && base.length >= 4) {
      forms.add(`${base}ked`);
      forms.add(`${base}king`);
    }
  }

  return forms;
}

function extractCandidateBases(token: string): string[] {
  const candidates = new Set<string>();
  const add = (stem: string) => {
    if (stem.length >= 3) {
      candidates.add(stem);
    }
  };

  if (token.endsWith('ies')) {
    add(`${token.slice(0, -3)}y`);
  }
  if (token.endsWith('ied')) {
    add(`${token.slice(0, -3)}y`);
  }
  if (token.endsWith('ier')) {
    add(`${token.slice(0, -3)}y`);
  }
  if (token.endsWith('iest')) {
    add(`${token.slice(0, -4)}y`);
  }
  if (token.endsWith('ves')) {
    add(`${token.slice(0, -3)}f`);
    add(`${token.slice(0, -3)}fe`);
  }
  if (token.endsWith('es')) {
    add(token.slice(0, -2));
    add(token.slice(0, -1));
  } else if (token.endsWith('s')) {
    add(token.slice(0, -1));
  }
  if (token.endsWith('ying')) {
    add(`${token.slice(0, -4)}ie`);
  }
  if (token.endsWith('cking')) {
    add(token.slice(0, -4));
  }
  if (token.endsWith('ing')) {
    const stem = token.slice(0, -3);
    add(stem);
    add(`${stem}e`);
    if (stem.length >= 4 && stem[stem.length - 1] === stem[stem.length - 2]) {
      add(stem.slice(0, -1));
    }
  }
  if (token.endsWith('cked')) {
    add(token.slice(0, -3));
  }
  if (token.endsWith('ed')) {
    const stem = token.slice(0, -2);
    add(stem);
    add(`${stem}e`);
    if (stem.length >= 4 && stem[stem.length - 1] === stem[stem.length - 2]) {
      add(stem.slice(0, -1));
    }
  }
  if (token.endsWith('er')) {
    const stem = token.slice(0, -2);
    add(stem);
    add(`${stem}e`);
    if (stem.length >= 4 && stem[stem.length - 1] === stem[stem.length - 2]) {
      add(stem.slice(0, -1));
    }
  }
  if (token.endsWith('est')) {
    const stem = token.slice(0, -3);
    add(stem);
    add(`${stem}e`);
    if (stem.length >= 4 && stem[stem.length - 1] === stem[stem.length - 2]) {
      add(stem.slice(0, -1));
    }
  }

  return Array.from(candidates);
}

function tokensMatchWithInflections(inputToken: string, targetToken: string): boolean {
  if (inputToken === targetToken) return true;

  const inputBase = stripPossessive(inputToken);
  const targetBase = stripPossessive(targetToken);
  if (inputBase === targetBase) return true;

  if (sharesIrregularFamily(inputBase, targetBase)) return true;

  if (generateRegularInflections(targetBase).has(inputToken)) return true;
  if (generateRegularInflections(targetBase).has(inputBase)) return true;
  if (generateRegularInflections(inputBase).has(targetToken)) return true;
  if (generateRegularInflections(inputBase).has(targetBase)) return true;

  // Match two different regular inflections of the same base (e.g. "stopped" vs "stopping")
  for (const candidateBase of extractCandidateBases(targetBase)) {
    const forms = generateRegularInflections(candidateBase);
    if (forms.has(targetBase) && (forms.has(inputToken) || forms.has(inputBase))) {
      return true;
    }
  }

  return false;
}

/**
 * Checks whether the target vocabulary word (or multi-word phrase) appears as
 * a whole-word, case-insensitive match (including regular and common irregular
 * English inflections) inside the learner's typed input.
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
      if (!tokensMatchWithInflections(inputTokens[start + offset], targetTokens[offset])) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) return true;
  }

  return false;
}
