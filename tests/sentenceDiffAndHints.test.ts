import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  diffSentenceWords,
  containsTargetWord,
  normalizeWordToken,
} from '../src/learning/sentenceDiff';
import {
  maskTargetWord,
  buildSentenceHints,
  getNextHintButtonLabel,
  formatHintUsageSummary,
} from '../src/learning/sentenceHints';
import {
  SentencePracticeView,
  resolveSentenceKeyAction,
} from '../src/components/study/SentencePracticeView';
import type { WordWithState } from '../src/types';

function makeWord(overrides: Partial<WordWithState> = {}): WordWithState {
  return {
    id: 'w-lucid',
    word: 'lucid',
    meaning: 'Expressed clearly; easy to understand.',
    level: 'B2',
    part_of_speech: 'adjective',
    example_sentence: 'She wrote a lucid account of the experiment.',
    example_translation: 'Escribió un relato lúcido del experimento.',
    notes: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: 1,
    sync_id: 'sync-lucid',
    deleted_at: null,
    learning_state: {
      id: 'ls-lucid',
      word_id: 'w-lucid',
      mastery: 0,
      interval_step: 0,
      next_review: '2026-01-01T00:00:00.000Z',
      last_reviewed: null,
      review_count: 0,
      correct_count: 0,
      wrong_count: 0,
      consecutive_correct: 0,
    },
    ...overrides,
  };
}

describe('sentenceDiff: word-level diff & target word verification', () => {
  it('normalizes case, surrounding punctuation, and curly apostrophes', () => {
    expect(normalizeWordToken('Lucid.')).toBe('lucid');
    expect(normalizeWordToken('“experiment,”')).toBe('experiment');
    expect(normalizeWordToken('don’t!')).toBe("don't");
    expect(normalizeWordToken('lúcido.')).toBe('lúcido');
  });

  it('marks substituted word as missing in reference and extra in answer', () => {
    const diff = diffSentenceWords(
      'She wrote a lucid account of the experiment.',
      'She wrote a clear account of the experiment.'
    );

    expect(diff.referenceSpans.filter((s) => s.status === 'missing')).toEqual([
      { text: 'lucid', status: 'missing' },
    ]);
    expect(diff.answerSpans.filter((s) => s.status === 'extra')).toEqual([
      { text: 'clear', status: 'extra' },
    ]);
    expect(diff.referenceSpans.filter((s) => s.status === 'matched')).toHaveLength(7);
    expect(diff.answerSpans.filter((s) => s.status === 'matched')).toHaveLength(7);
  });

  it('does not penalize capitalization or trailing punctuation differences', () => {
    const diff = diffSentenceWords(
      'She wrote a lucid account of the experiment.',
      'she wrote a lucid account of the experiment'
    );

    expect(diff.referenceSpans.every((s) => s.status === 'matched')).toBe(true);
    expect(diff.answerSpans.every((s) => s.status === 'matched')).toBe(true);
  });

  it('handles missing words, extra words, and empty strings cleanly', () => {
    const partial = diffSentenceWords(
      'The human spirit is incredibly resilient.',
      'The spirit is very resilient!'
    );

    expect(partial.referenceSpans.filter((s) => s.status === 'missing').map((s) => s.text)).toEqual([
      'human',
      'incredibly',
    ]);
    expect(partial.answerSpans.filter((s) => s.status === 'extra').map((s) => s.text)).toEqual([
      'very',
    ]);

    const emptyAns = diffSentenceWords('Hello world.', '   ');
    expect(emptyAns.answerSpans).toEqual([]);
    expect(emptyAns.referenceSpans.every((s) => s.status === 'missing')).toBe(true);

    const emptyBoth = diffSentenceWords('', '');
    expect(emptyBoth.referenceSpans).toEqual([]);
    expect(emptyBoth.answerSpans).toEqual([]);
  });

  it('detects target word case-insensitively on word boundaries without substring false positives', () => {
    expect(containsTargetWord('She wrote a LUCID account.', 'lucid')).toBe(true);
    expect(containsTargetWord('Her explanation was lucid, concise, and direct.', 'lucid')).toBe(true);
    expect(containsTargetWord('She wrote a clear account.', 'lucid')).toBe(false);
    // Substring must not match
    expect(containsTargetWord('He started the party early.', 'art')).toBe(false);
    // Multi-word phrasal verb
    expect(containsTargetWord('Never give up on your goals!', 'give up')).toBe(true);
    expect(containsTargetWord('Never give it up!', 'give up')).toBe(false);
    // Empty inputs
    expect(containsTargetWord('', 'lucid')).toBe(false);
    expect(containsTargetWord('She wrote a lucid account.', '')).toBe(false);
  });

  it('matches regular and irregular English inflections bidirectionally while guarding short tokens', () => {
    // Regular inflections
    expect(containsTargetWord('These categories are well defined.', 'category')).toBe(true);
    expect(containsTargetWord('She stopped at the traffic light.', 'stop')).toBe(true);
    expect(containsTargetWord('They are making steady progress.', 'make')).toBe(true);
    expect(containsTargetWord('He packed three boxes of books.', 'box')).toBe(true);
    expect(containsTargetWord('The chef sharpened two knives.', 'knife')).toBe(true);
    expect(containsTargetWord('She felt happier after the walk.', 'happy')).toBe(true);
    expect(containsTargetWord("The category's definition is clear.", 'category')).toBe(true);

    // Irregular inflections
    expect(containsTargetWord('He ran five miles before breakfast.', 'run')).toBe(true);
    expect(containsTargetWord('She wrote a compelling essay.', 'write')).toBe(true);
    expect(containsTargetWord('The children played outside.', 'child')).toBe(true);
    expect(containsTargetWord('The analyses confirmed the hypothesis.', 'analysis')).toBe(true);
    expect(containsTargetWord('This approach is much better.', 'good')).toBe(true);

    // Bidirectional (inflected target matching base or sibling inflection)
    expect(containsTargetWord('I run every morning.', 'ran')).toBe(true);
    expect(containsTargetWord('Each category has a label.', 'categories')).toBe(true);
    expect(containsTargetWord('We are stopping for lunch.', 'stopped')).toBe(true);
    expect(containsTargetWord('She makes great coffee.', 'making')).toBe(true);

    // Multi-word phrasal verbs with inflections stay adjacent-only
    expect(containsTargetWord('He never gave up on his dream.', 'give up')).toBe(true);
    expect(containsTargetWord('She is giving up too easily.', 'give up')).toBe(true);
    expect(containsTargetWord('Never give it up!', 'give up')).toBe(false);

    // Short-token consonant-doubling guards and substring rejection
    expect(containsTargetWord('He started the party early.', 'art')).toBe(false);
    expect(containsTargetWord('Check the upper shelf.', 'up')).toBe(false);
    expect(containsTargetWord('Trust your inner voice.', 'in')).toBe(false);
    expect(containsTargetWord('She got the promotion.', 'go')).toBe(false);
    expect(containsTargetWord('She went to the library.', 'go')).toBe(true);
  });
});

describe('sentenceHints: adaptive hint ladder', () => {
  it('masks target words with first and last letter cues', () => {
    expect(maskTargetWord('lucid')).toBe('l _ _ _ d');
    expect(maskTargetWord('apt')).toBe('a _ t');
    expect(maskTargetWord('up')).toBe('u _');
    expect(maskTargetWord('a')).toBe('_');
    expect(maskTargetWord('give up')).toBe('g _ _ e  u _');
    expect(maskTargetWord('   ')).toBe('');
  });

  it('builds 3-step ladder when part_of_speech is present', () => {
    const steps = buildSentenceHints({ word: 'lucid', part_of_speech: 'adjective' });
    expect(steps).toEqual([
      { kind: 'part_of_speech', value: 'adjective' },
      { kind: 'masked_word', value: 'l _ _ _ d' },
      { kind: 'target_word', value: 'lucid' },
    ]);

    expect(getNextHintButtonLabel(steps, 0)).toBe('Show hint');
    expect(getNextHintButtonLabel(steps, 1)).toBe('Show letter cue');
    expect(getNextHintButtonLabel(steps, 2)).toBe('Show target word');
    expect(getNextHintButtonLabel(steps, 3)).toBeNull();
  });

  it('omits part_of_speech step when null, undefined, or whitespace-only', () => {
    for (const pos of [null, undefined, '', '   ']) {
      const steps = buildSentenceHints({ word: 'lucid', part_of_speech: pos });
      expect(steps).toEqual([
        { kind: 'masked_word', value: 'l _ _ _ d' },
        { kind: 'target_word', value: 'lucid' },
      ]);
      expect(getNextHintButtonLabel(steps, 0)).toBe('Show hint');
      expect(getNextHintButtonLabel(steps, 1)).toBe('Show target word');
      expect(getNextHintButtonLabel(steps, 2)).toBeNull();
    }
  });

  it('formats concise hint usage summaries for revealed cards', () => {
    const fullSteps = buildSentenceHints({ word: 'lucid', part_of_speech: 'adjective' });
    expect(formatHintUsageSummary(fullSteps, 0)).toBeNull();
    expect(formatHintUsageSummary(fullSteps, -1)).toBeNull();
    expect(formatHintUsageSummary(fullSteps, 1)).toBe('Used 1 hint: part of speech');
    expect(formatHintUsageSummary(fullSteps, 2)).toBe('Used 2 hints: part of speech, letter cue');
    expect(formatHintUsageSummary(fullSteps, 3)).toBe(
      'Used 3 hints: part of speech, letter cue, target word'
    );
    // Clamps safely if hintLevel exceeds available steps (e.g. after editing out part_of_speech)
    expect(formatHintUsageSummary(fullSteps, 5)).toBe(
      'Used 3 hints: part of speech, letter cue, target word'
    );

    const noPosSteps = buildSentenceHints({ word: 'lucid', part_of_speech: null });
    expect(formatHintUsageSummary(noPosSteps, 1)).toBe('Used 1 hint: letter cue');
    expect(formatHintUsageSummary(noPosSteps, 2)).toBe('Used 2 hints: letter cue, target word');
    expect(formatHintUsageSummary([], 2)).toBeNull();
  });
});

describe('resolveSentenceKeyAction: keyboard modifier guards & hint shortcuts', () => {
  const revealedCtx = {
    isTextInput: false,
    isPracticeTextarea: false,
    isRevealed: true,
    submitting: false,
    hasWord: true,
    direction: 'translation_to_sentence' as const,
    canShowMoreHints: false,
  };

  it('ignores rating keys 1-4 when Ctrl, Meta/Cmd, or Alt modifiers are active', () => {
    for (const key of ['1', '2', '3', '4']) {
      expect(
        resolveSentenceKeyAction(
          { key, ctrlKey: true, metaKey: false, altKey: false },
          revealedCtx
        )
      ).toBeNull();
      expect(
        resolveSentenceKeyAction(
          { key, ctrlKey: false, metaKey: true, altKey: false },
          revealedCtx
        )
      ).toBeNull();
      expect(
        resolveSentenceKeyAction(
          { key, ctrlKey: false, metaKey: false, altKey: true },
          revealedCtx
        )
      ).toBeNull();
    }
  });

  it('maps unmodified 1-4 to SRS ratings when revealed', () => {
    expect(
      resolveSentenceKeyAction(
        { key: '1', ctrlKey: false, metaKey: false, altKey: false },
        revealedCtx
      )
    ).toEqual({ type: 'rate', rating: 'again', preventDefault: true });
    expect(
      resolveSentenceKeyAction(
        { key: '2', ctrlKey: false, metaKey: false, altKey: false },
        revealedCtx
      )
    ).toEqual({ type: 'rate', rating: 'hard', preventDefault: true });
    expect(
      resolveSentenceKeyAction(
        { key: '3', ctrlKey: false, metaKey: false, altKey: false },
        revealedCtx
      )
    ).toEqual({ type: 'rate', rating: 'good', preventDefault: true });
    expect(
      resolveSentenceKeyAction(
        { key: '4', ctrlKey: false, metaKey: false, altKey: false },
        revealedCtx
      )
    ).toEqual({ type: 'rate', rating: 'easy', preventDefault: true });
  });

  it('triggers hint on Alt+H before reveal even when focus is inside the practice textarea', () => {
    const typingCtx = {
      isTextInput: true,
      isPracticeTextarea: true,
      isRevealed: false,
      submitting: false,
      hasWord: true,
      direction: 'translation_to_sentence' as const,
      canShowMoreHints: true,
    };

    // Standard Alt+H
    expect(
      resolveSentenceKeyAction(
        { key: 'h', code: 'KeyH', ctrlKey: false, metaKey: false, altKey: true },
        typingCtx
      )
    ).toEqual({ type: 'hint', preventDefault: true });

    // macOS Option+H produces key '˙' with code 'KeyH'
    expect(
      resolveSentenceKeyAction(
        { key: '˙', code: 'KeyH', ctrlKey: false, metaKey: false, altKey: true },
        typingCtx
      )
    ).toEqual({ type: 'hint', preventDefault: true });

    // Plain H inside textarea must not hijack typing
    expect(
      resolveSentenceKeyAction(
        { key: 'h', code: 'KeyH', ctrlKey: false, metaKey: false, altKey: false },
        typingCtx
      )
    ).toBeNull();

    // Alt+H in an unrelated modal input must not hijack
    expect(
      resolveSentenceKeyAction(
        { key: 'h', code: 'KeyH', ctrlKey: false, metaKey: false, altKey: true },
        { ...typingCtx, isPracticeTextarea: false }
      )
    ).toBeNull();
  });

  it('triggers hint on plain H when focus is outside text inputs before reveal', () => {
    const outsideCtx = {
      isTextInput: false,
      isPracticeTextarea: false,
      isRevealed: false,
      submitting: false,
      hasWord: true,
      direction: 'translation_to_sentence' as const,
      canShowMoreHints: true,
    };

    expect(
      resolveSentenceKeyAction(
        { key: 'h', code: 'KeyH', ctrlKey: false, metaKey: false, altKey: false },
        outsideCtx
      )
    ).toEqual({ type: 'hint', preventDefault: true });

    // Does not trigger in sentence_to_translation mode
    expect(
      resolveSentenceKeyAction(
        { key: 'h', code: 'KeyH', ctrlKey: false, metaKey: false, altKey: false },
        { ...outsideCtx, direction: 'sentence_to_translation' }
      )
    ).toBeNull();
  });

  it('ignores Alt+H and plain H when canShowMoreHints is false', () => {
    const exhaustedTypingCtx = {
      isTextInput: true,
      isPracticeTextarea: true,
      isRevealed: false,
      submitting: false,
      hasWord: true,
      direction: 'translation_to_sentence' as const,
      canShowMoreHints: false,
    };

    expect(
      resolveSentenceKeyAction(
        { key: 'h', code: 'KeyH', ctrlKey: false, metaKey: false, altKey: true },
        exhaustedTypingCtx
      )
    ).toBeNull();

    // macOS Option+H
    expect(
      resolveSentenceKeyAction(
        { key: '˙', code: 'KeyH', ctrlKey: false, metaKey: false, altKey: true },
        exhaustedTypingCtx
      )
    ).toBeNull();

    expect(
      resolveSentenceKeyAction(
        { key: 'h', code: 'KeyH', ctrlKey: false, metaKey: false, altKey: false },
        { ...exhaustedTypingCtx, isTextInput: false, isPracticeTextarea: false }
      )
    ).toBeNull();
  });

  it('ignores all sentence shortcuts when shortcutsDisabled is true', () => {
    const disabledUnrevealedCtx = {
      isTextInput: false,
      isPracticeTextarea: false,
      isRevealed: false,
      submitting: false,
      hasWord: true,
      direction: 'translation_to_sentence' as const,
      canShowMoreHints: true,
      shortcutsDisabled: true,
    };

    expect(
      resolveSentenceKeyAction(
        { key: 'h', code: 'KeyH', ctrlKey: false, metaKey: false, altKey: true },
        disabledUnrevealedCtx
      )
    ).toBeNull();
    expect(
      resolveSentenceKeyAction(
        { key: 'h', code: 'KeyH', ctrlKey: false, metaKey: false, altKey: false },
        disabledUnrevealedCtx
      )
    ).toBeNull();
    expect(
      resolveSentenceKeyAction(
        { key: 'a', code: 'KeyA', ctrlKey: false, metaKey: false, altKey: false },
        disabledUnrevealedCtx
      )
    ).toBeNull();
    expect(
      resolveSentenceKeyAction(
        { key: '1', ctrlKey: false, metaKey: false, altKey: false },
        { ...disabledUnrevealedCtx, isRevealed: true }
      )
    ).toBeNull();
    expect(
      resolveSentenceKeyAction(
        { key: 'e', code: 'KeyE', ctrlKey: false, metaKey: false, altKey: false },
        disabledUnrevealedCtx
      )
    ).toBeNull();
  });

  it('triggers edit on plain E outside text inputs in both unrevealed and revealed states', () => {
    const unrevealedCtx = {
      isTextInput: false,
      isPracticeTextarea: false,
      isRevealed: false,
      submitting: false,
      hasWord: true,
      direction: 'sentence_to_translation' as const,
      canShowMoreHints: false,
    };

    expect(
      resolveSentenceKeyAction(
        { key: 'e', code: 'KeyE', ctrlKey: false, metaKey: false, altKey: false },
        unrevealedCtx
      )
    ).toEqual({ type: 'edit', preventDefault: true });

    expect(
      resolveSentenceKeyAction(
        { key: 'E', code: 'KeyE', ctrlKey: false, metaKey: false, altKey: false },
        revealedCtx
      )
    ).toEqual({ type: 'edit', preventDefault: true });

    // Never triggers inside text inputs or with modifiers
    expect(
      resolveSentenceKeyAction(
        { key: 'e', code: 'KeyE', ctrlKey: false, metaKey: false, altKey: false },
        { ...unrevealedCtx, isTextInput: true, isPracticeTextarea: true }
      )
    ).toBeNull();
    expect(
      resolveSentenceKeyAction(
        { key: 'e', code: 'KeyE', ctrlKey: true, metaKey: false, altKey: false },
        unrevealedCtx
      )
    ).toBeNull();
    expect(
      resolveSentenceKeyAction(
        { key: 'e', code: 'KeyE', ctrlKey: false, metaKey: true, altKey: false },
        unrevealedCtx
      )
    ).toBeNull();
    expect(
      resolveSentenceKeyAction(
        { key: 'e', code: 'KeyE', ctrlKey: false, metaKey: false, altKey: true },
        unrevealedCtx
      )
    ).toBeNull();
  });
});

describe('SentencePracticeView rendering for touch targets, shortcuts, and target status', () => {
  it('renders 44px mobile hint button and desktop Alt+H cue in translation_to_sentence mode', () => {
    const originalStorage = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (key: string) =>
          key === 'learnwords_sentence_direction' ? 'translation_to_sentence' : null,
        setItem: vi.fn(),
        removeItem: vi.fn(),
      },
      configurable: true,
    });

    try {
      const unrevealedHtml = renderToStaticMarkup(
        React.createElement(SentencePracticeView, {
          queue: [makeWord({ part_of_speech: null })],
          folders: [],
          onReview: vi.fn(),
          onSwitchToFlashcards: vi.fn(),
          onRefreshQueue: vi.fn(),
        })
      );

      expect(unrevealedHtml).toContain('data-testid="btn-show-hint"');
      expect(unrevealedHtml).toContain('min-h-[44px]');
      expect(unrevealedHtml).toContain('data-testid="desktop-hint-shortcut"');
      expect(unrevealedHtml).toContain('Alt+H');
      expect(unrevealedHtml).not.toContain('Part of speech unavailable');

      // When a word has zero hint steps, both the header hint button and desktop Alt+H cue stay hidden
      const noHintsHtml = renderToStaticMarkup(
        React.createElement(SentencePracticeView, {
          queue: [makeWord({ word: '', part_of_speech: null })],
          folders: [],
          onReview: vi.fn(),
          onSwitchToFlashcards: vi.fn(),
          onRefreshQueue: vi.fn(),
        })
      );

      expect(noHintsHtml).not.toContain('data-testid="btn-show-hint"');
      expect(noHintsHtml).not.toContain('data-testid="desktop-hint-shortcut"');

      const revealedHtml = renderToStaticMarkup(
        React.createElement(SentencePracticeView, {
          queue: [makeWord({ part_of_speech: null })],
          folders: [],
          onReview: vi.fn(),
          onSwitchToFlashcards: vi.fn(),
          onRefreshQueue: vi.fn(),
          defaultRevealed: true,
        })
      );

      expect(revealedHtml).toContain('data-testid="target-word-status"');
      expect(revealedHtml).toContain('Target word missing');
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        value: originalStorage,
        configurable: true,
      });
    }
  });

  it('aligns keyboard shortcuts 1-2 and renders binary Again/Got it bar in re-drill or practice mode', () => {
    const practiceCtx = {
      isTextInput: false,
      isPracticeTextarea: false,
      isRevealed: true,
      submitting: false,
      hasWord: true,
      direction: 'sentence_to_translation' as const,
      canShowMoreHints: false,
      isPracticeMode: true,
    };

    expect(
      resolveSentenceKeyAction(
        { key: '1', ctrlKey: false, metaKey: false, altKey: false },
        practiceCtx
      )
    ).toEqual({ type: 'rate', rating: 'again', preventDefault: true });
    expect(
      resolveSentenceKeyAction(
        { key: '2', ctrlKey: false, metaKey: false, altKey: false },
        practiceCtx
      )
    ).toEqual({ type: 'rate', rating: 'good', preventDefault: true });
    expect(
      resolveSentenceKeyAction(
        { key: '3', ctrlKey: false, metaKey: false, altKey: false },
        practiceCtx
      )
    ).toBeNull();
    expect(
      resolveSentenceKeyAction(
        { key: '4', ctrlKey: false, metaKey: false, altKey: false },
        practiceCtx
      )
    ).toBeNull();

    const reDrillHtml = renderToStaticMarkup(
      React.createElement(SentencePracticeView, {
        queue: [makeWord()],
        folders: [],
        isReDrill: true,
        onReview: vi.fn(),
        onSwitchToFlashcards: vi.fn(),
        onRefreshQueue: vi.fn(),
        defaultRevealed: true,
      })
    );

    expect(reDrillHtml).toContain('Re-drill');
    expect(reDrillHtml).toContain('Again');
    expect(reDrillHtml).toContain('Got it');
    expect(reDrillHtml).toContain('No schedule change');
    expect(reDrillHtml).not.toContain('srs-rate-hard');
    expect(reDrillHtml).not.toContain('srs-rate-easy');
  });

  it('disables word diffing and shows Compare meaning cue in sentence_to_translation mode for paraphrases and CJK/Thai', () => {
    const paraphraseHtml = renderToStaticMarkup(
      React.createElement(SentencePracticeView, {
        queue: [
          makeWord({
            example_translation: 'La fama en la era digital suele ser efimera.',
          }),
        ],
        folders: [],
        onReview: vi.fn(),
        onSwitchToFlashcards: vi.fn(),
        onRefreshQueue: vi.fn(),
        onEditWord: vi.fn(),
        defaultRevealed: true,
        restoredAttempt: {
          input: 'La fama en la era digital es frecuentemente pasajera.',
          hintLevel: 0,
        },
      })
    );

    expect(paraphraseHtml).toContain('data-testid="compare-meaning-cue"');
    expect(paraphraseHtml).toContain('Compare meaning');
    expect(paraphraseHtml).toContain('La fama en la era digital suele ser efimera.');
    expect(paraphraseHtml).toContain('La fama en la era digital es frecuentemente pasajera.');
    expect(paraphraseHtml).not.toContain('data-diff="extra"');
    expect(paraphraseHtml).not.toContain('data-diff="missing"');
    expect(paraphraseHtml).not.toContain('line-through');
    expect(paraphraseHtml).not.toContain('data-testid="hint-calibration-cue"');

    // CJK and Thai non-space-delimited scripts render cleanly without strikethrough spans
    const cjkHtml = renderToStaticMarkup(
      React.createElement(SentencePracticeView, {
        queue: [
          makeWord({
            example_translation: 'デジタル時代の名声はしばしば儚い。',
          }),
        ],
        folders: [],
        onReview: vi.fn(),
        onSwitchToFlashcards: vi.fn(),
        onRefreshQueue: vi.fn(),
        defaultRevealed: true,
        restoredAttempt: {
          input: 'デジタル時代の名声はたいてい一時的だ。',
          hintLevel: 0,
        },
      })
    );

    expect(cjkHtml).toContain('デジタル時代の名声はしばしば儚い。');
    expect(cjkHtml).toContain('デジタル時代の名声はたいてい一時的だ。');
    expect(cjkHtml).not.toContain('data-diff="extra"');
    expect(cjkHtml).not.toContain('data-diff="missing"');
  });

  it('uses calm neutral dotted styling for extra tokens and shows hint calibration caption in translation_to_sentence mode', () => {
    const originalStorage = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (key: string) =>
          key === 'learnwords_sentence_direction' ? 'translation_to_sentence' : null,
        setItem: vi.fn(),
        removeItem: vi.fn(),
      },
      configurable: true,
    });

    try {
      const revealedWithHintsHtml = renderToStaticMarkup(
        React.createElement(SentencePracticeView, {
          queue: [makeWord()],
          folders: [],
          onReview: vi.fn(),
          onSwitchToFlashcards: vi.fn(),
          onRefreshQueue: vi.fn(),
          onEditWord: vi.fn(),
          defaultRevealed: true,
          restoredAttempt: {
            input: 'She wrote a clear account of the experiment.',
            hintLevel: 2,
          },
        })
      );

      // Extra token uses calm neutral styling instead of terracotta strikethrough
      expect(revealedWithHintsHtml).toContain('data-diff="extra"');
      expect(revealedWithHintsHtml).toContain(
        'data-diff="extra" class="bg-secondary text-foreground underline decoration-muted-foreground/50 decoration-dotted underline-offset-[3px] px-1 py-0.5 rounded"'
      );
      expect(revealedWithHintsHtml).not.toContain('text-recall-again line-through');
      expect(revealedWithHintsHtml).not.toContain('line-through');
      expect(revealedWithHintsHtml).not.toContain('data-testid="compare-meaning-cue"');

      // Hint calibration caption appears above SrsRatingBar without disabling any rating button
      expect(revealedWithHintsHtml).toContain('data-testid="hint-calibration-cue"');
      expect(revealedWithHintsHtml).toContain('Used 2 hints: part of speech, letter cue');
      expect(revealedWithHintsHtml.indexOf('data-testid="hint-calibration-cue"')).toBeLessThan(
        revealedWithHintsHtml.indexOf('data-testid="srs-rate-again"')
      );
      expect(revealedWithHintsHtml).not.toContain('disabled=""');

      // Header edit button is rendered with accessible labels and 44px mobile touch target
      expect(revealedWithHintsHtml).toContain('data-testid="btn-edit-word"');
      expect(revealedWithHintsHtml).toContain('aria-label="Edit word"');
      expect(revealedWithHintsHtml).toContain('title="Edit word (E)"');
      expect(revealedWithHintsHtml).toContain('h-11 w-11');

      // Zero hints omits the calibration caption
      const noHintsHtml = renderToStaticMarkup(
        React.createElement(SentencePracticeView, {
          queue: [makeWord()],
          folders: [],
          onReview: vi.fn(),
          onSwitchToFlashcards: vi.fn(),
          onRefreshQueue: vi.fn(),
          defaultRevealed: true,
          restoredAttempt: {
            input: 'She wrote a lucid account of the experiment.',
            hintLevel: 0,
          },
        })
      );

      expect(noHintsHtml).not.toContain('data-testid="hint-calibration-cue"');
      expect(noHintsHtml).not.toContain('data-testid="btn-edit-word"');
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        value: originalStorage,
        configurable: true,
      });
    }
  });
});
