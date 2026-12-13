import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  applyStudyRating,
  patchWordInSession,
  PendingReview,
  SentenceAttemptSnapshot,
  StudySessionState,
  UNDO_WINDOW_MS,
} from '../src/learning/studySession';
import { StudyUndoBar } from '../src/components/study/StudyUndoBar';
import { SrsRatingBar } from '../src/components/study/SrsRatingBar';
import { SentencePracticeView } from '../src/components/study/SentencePracticeView';
import { WordWithState } from '../src/types';

function makeWord(id: string, word: string, intervalStep = 1): WordWithState {
  return {
    id,
    word,
    meaning: `meaning of ${word}`,
    level: 'C1',
    part_of_speech: 'adjective',
    example_sentence: `Example sentence with ${word}.`,
    example_translation: `Translated example for ${word}.`,
    notes: 'initial note',
    created_at: '2025-01-01T00:00:00.000Z',
    updated_at: 1,
    sync_id: `sync-${id}`,
    deleted_at: null,
    learning_state: {
      id: `ls-${id}`,
      word_id: id,
      mastery: 1,
      interval_step: intervalStep,
      next_review: '2025-01-01T00:00:00.000Z',
      last_reviewed: null,
      review_count: 1,
      correct_count: 1,
      wrong_count: 0,
      consecutive_correct: 1,
      sentence_mastery: 1,
      sentence_interval_step: intervalStep,
      sentence_next_review: '2025-01-01T00:00:00.000Z',
      sentence_last_reviewed: null,
    },
  };
}

describe('Deferred undo, word patching, and compact controls', () => {
  it('uses a 5-second undo grace window', () => {
    expect(UNDO_WINDOW_MS).toBe(5000);
  });

  it('patches an edited word in queue and missedWords while preserving queue order and learning_state', () => {
    const w1 = makeWord('w1', 'ephemral', 2);
    const w2 = makeWord('w2', 'lucid', 1);

    // Rate w1 as Again so it is re-queued with regressed interval_step (1) and tracked in missedWords
    const afterAgain = applyStudyRating(
      {
        queue: [w1, w2],
        sessionReviews: [],
        reDrillCounts: {},
        missedWords: [],
      },
      'again',
      'words'
    );

    const editedWord: WordWithState = {
      ...w1,
      word: 'ephemeral',
      meaning: 'lasting for a very short time',
      example_sentence: 'Fame is often ephemeral.',
      // Suppose backend returned original learning_state before buffered review flushed
      learning_state: {
        ...w1.learning_state,
        interval_step: 2,
      },
    };

    const patched = patchWordInSession(afterAgain, editedWord);

    // Queue order unchanged: w2 then w1
    expect(patched.queue.map((w) => w.id)).toEqual(['w2', 'w1']);
    expect(patched.queue[1].word).toBe('ephemeral');
    expect(patched.queue[1].meaning).toBe('lasting for a very short time');
    // Preserves in-session regressed interval_step (1) rather than clobbering it
    expect(patched.queue[1].learning_state.interval_step).toBe(1);

    // Also patches missedWords
    expect(patched.missedWords).toHaveLength(1);
    expect(patched.missedWords[0].word).toBe('ephemeral');
    expect(patched.missedWords[0].meaning).toBe('lasting for a very short time');

    // Session reviews and reDrillCounts remain untouched
    expect(patched.sessionReviews).toEqual(afterAgain.sessionReviews);
    expect(patched.reDrillCounts).toEqual(afterAgain.reDrillCounts);
  });

  it('supports deferred commit and zero-write undo rollback', () => {
    vi.useFakeTimers();
    try {
      const w1 = makeWord('w1', 'ubiquitous');
      const w2 = makeWord('w2', 'ephemeral');
      const submitMock = vi.fn().mockResolvedValue(undefined);

      const initial: StudySessionState = {
        queue: [w1, w2],
        sessionReviews: [],
        reDrillCounts: {},
        missedWords: [],
      };

      const transition = applyStudyRating(initial, 'good', 'words');
      let currentState: StudySessionState = transition;
      let timer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
        if (transition.shouldSubmitReview) {
          void submitMock(w1.id, 'good', 'words');
        }
      }, UNDO_WINDOW_MS);

      // Before 5s expires: submitReview has NOT been called
      vi.advanceTimersByTime(3000);
      expect(submitMock).not.toHaveBeenCalled();
      expect(currentState.queue[0].id).toBe('w2');

      // Undo cancels timer and restores full previous state
      clearTimeout(timer);
      timer = null;
      currentState = initial;

      vi.advanceTimersByTime(5000);
      expect(submitMock).not.toHaveBeenCalled();
      expect(currentState.queue[0].id).toBe('w1');
      expect(currentState.sessionReviews).toEqual([]);
      expect(currentState.reDrillCounts).toEqual({});
      expect(currentState.missedWords).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('renders StudyUndoBar with word, rating label, and Undo action', () => {
    const html = renderToStaticMarkup(
      React.createElement(StudyUndoBar, {
        word: 'ubiquitous',
        rating: 'good',
        onUndo: vi.fn(),
      })
    );

    expect(html).toContain('study-undo-bar');
    expect(html).toContain('Rated');
    expect(html).toContain('ubiquitous');
    expect(html).toContain('Good');
    expect(html).toContain('Undo');
    expect(html).toContain('btn-undo-rating');

    const practiceHtml = renderToStaticMarkup(
      React.createElement(StudyUndoBar, {
        word: 'tenacious',
        rating: 'good',
        isPracticeRating: true,
        onUndo: vi.fn(),
      })
    );
    expect(practiceHtml).toContain('tenacious');
    expect(practiceHtml).toContain('Got it');
  });

  it('hides [1]-[4] key hints on mobile viewports in SrsRatingBar with hidden md:inline', () => {
    const html = renderToStaticMarkup(
      React.createElement(SrsRatingBar, {
        intervalStep: 1,
        canRequeue: true,
        onRate: vi.fn(),
      })
    );

    const matches = html.match(/hidden md:inline[^"]*">\[[1-4]\]/g);
    expect(matches).toHaveLength(4);
  });

  it('renders speaker controls for prompt and reference sentences in SentencePracticeView', () => {
    const w1 = makeWord('w1', 'ephemeral');

    const unrevealedHtml = renderToStaticMarkup(
      React.createElement(SentencePracticeView, {
        queue: [w1],
        folders: [],
        onReview: vi.fn(),
        onSwitchToFlashcards: vi.fn(),
        onRefreshQueue: vi.fn(),
      })
    );
    expect(unrevealedHtml).toContain('btn-speak-prompt');
    expect(unrevealedHtml).not.toContain('btn-speak-reference');

    const revealedHtml = renderToStaticMarkup(
      React.createElement(SentencePracticeView, {
        queue: [w1],
        folders: [],
        onReview: vi.fn(),
        onSwitchToFlashcards: vi.fn(),
        onRefreshQueue: vi.fn(),
        defaultRevealed: true,
      })
    );
    expect(revealedHtml).toContain('btn-speak-prompt');
    expect(revealedHtml).toContain('btn-speak-reference');
  });

  it('snapshots sentence attempt on PendingReview and restores typed input and target status on undo', () => {
    const w1 = makeWord('w1', 'run');
    w1.example_sentence = 'He ran five miles before breakfast.';
    const w2 = makeWord('w2', 'category');

    const previousState: StudySessionState = {
      queue: [w1, w2],
      sessionReviews: [],
      reDrillCounts: {},
      missedWords: [],
      sessionKind: 'scheduled',
    };
    const attempt: SentenceAttemptSnapshot = {
      input: 'He ran five miles before breakfast.',
      hintLevel: 2,
    };

    const pending: PendingReview = {
      wordId: w1.id,
      wordText: w1.word,
      rating: 'good',
      mode: 'sentences',
      shouldSubmitReview: true,
      previousState,
      sentenceAttempt: attempt,
    };

    expect(pending.sentenceAttempt).toEqual({
      input: 'He ran five miles before breakfast.',
      hintLevel: 2,
    });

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
      const restoredHtml = renderToStaticMarkup(
        React.createElement(SentencePracticeView, {
          queue: pending.previousState.queue,
          folders: [],
          onReview: vi.fn(),
          onSwitchToFlashcards: vi.fn(),
          onRefreshQueue: vi.fn(),
          restoreRevealedKey: 1,
          restoredAttempt: pending.sentenceAttempt,
        })
      );

      expect(restoredHtml).toContain('He ran five miles before breakfast.');
      expect(restoredHtml).not.toContain('(No text entered)');
      expect(restoredHtml).toContain('data-status="present"');
      expect(restoredHtml).toContain('Target word used');
      expect(restoredHtml).toContain('data-testid="hint-calibration-cue"');
      expect(restoredHtml).toContain('Used 2 hints: part of speech, letter cue');

      // Empty-attempt undo fallback renders cleanly without error
      const emptyRestoredHtml = renderToStaticMarkup(
        React.createElement(SentencePracticeView, {
          queue: pending.previousState.queue,
          folders: [],
          onReview: vi.fn(),
          onSwitchToFlashcards: vi.fn(),
          onRefreshQueue: vi.fn(),
          restoreRevealedKey: 2,
          restoredAttempt: { input: '', hintLevel: 0 },
        })
      );

      expect(emptyRestoredHtml).toContain('(No text entered)');
      expect(emptyRestoredHtml).toContain('data-status="missing"');
      expect(emptyRestoredHtml).toContain('Target word missing');
      expect(emptyRestoredHtml).not.toContain('data-testid="hint-calibration-cue"');
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        value: originalStorage,
        configurable: true,
      });
    }
  });
});
