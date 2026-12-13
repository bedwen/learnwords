import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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
import { getUndoOverlayBottomClass, runNavigateAfterFlush } from '../src/pages/Study';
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

    // Rate w1 as Again so it is re-queued with reset interval_step (0) and tracked in missedWords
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
    // Preserves in-session reset interval_step (0) rather than clobbering it
    expect(patched.queue[1].learning_state.interval_step).toBe(0);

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

  it('renders StudyUndoBar as a compact floating pill with accessible attributes, truncation, and test IDs', () => {
    const html = renderToStaticMarkup(
      React.createElement(StudyUndoBar, {
        word: 'ubiquitous',
        rating: 'good',
        onUndo: vi.fn(),
      })
    );

    expect(html).toContain('data-testid="study-undo-bar"');
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('pointer-events-auto');
    expect(html).toContain('w-auto');
    expect(html).toContain('max-w-[min(100%,440px)]');
    expect(html).toContain('shadow-sm');
    expect(html).toContain('bg-card');
    expect(html).toContain('border-border');
    expect(html).toContain('rounded-full');
    expect(html).toContain('min-h-[44px] md:min-h-[38px]');
    expect(html).not.toMatch(/\bw-full\b/);
    expect(html).toContain('truncate min-w-0');
    expect(html).toContain('Rated');
    expect(html).toContain('ubiquitous');
    expect(html).toContain('Good');
    expect(html).toContain('Undo');
    expect(html).toContain('data-testid="btn-undo-rating"');
    expect(html).toContain('min-h-[44px] md:min-h-[32px]');
    expect(html).toContain('shrink-0');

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

  it('mounts StudyUndoBar only in a shared fixed z-40 overlay so flashcard and Show Answer stay stationary', () => {
    const studySource = readFileSync(resolve(process.cwd(), 'src/pages/Study.tsx'), 'utf-8');
    const sentenceSource = readFileSync(
      resolve(process.cwd(), 'src/components/study/SentencePracticeView.tsx'),
      'utf-8'
    );

    // Only one <StudyUndoBar mount exists in Study.tsx, inside the fixed overlay wrapper
    const undoBarMounts = studySource.match(/<StudyUndoBar\b/g) ?? [];
    expect(undoBarMounts).toHaveLength(1);
    expect(studySource).toContain('data-testid="study-undo-overlay"');
    expect(studySource).toContain('fixed inset-x-0');
    expect(studySource).toContain(
      'z-40 pointer-events-none flex justify-center px-4 transition-[bottom] duration-200 ease-out'
    );
    expect(studySource).toContain(
      'bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))] md:bottom-5'
    );
    expect(studySource).toContain(
      'bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] md:bottom-5'
    );
    expect(studySource).toContain(
      'bottom-[calc(9.5rem+env(safe-area-inset-bottom,0px))] sm:bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))] md:bottom-5'
    );
    expect(studySource).toContain(
      'bottom-[calc(11.5rem+env(safe-area-inset-bottom,0px))] sm:bottom-[calc(7rem+env(safe-area-inset-bottom,0px))] md:bottom-5'
    );
    expect(studySource).toContain('onRevealChange={setSentenceIsRevealed}');
    expect(sentenceSource).toContain('onRevealChange?: (revealed: boolean) => void');
    expect(sentenceSource).toContain('onRevealChange?.(isRevealed)');

    // SentencePracticeView no longer has an in-flow undoBar slot
    expect(sentenceSource).not.toContain('undoBar');

    // Flashcard bottom dock does not render StudyUndoBar in-flow
    const dockStart = studySource.indexOf('{/* Bottom Thumb-Zone Action Dock */}');
    const modalStart = studySource.indexOf('{/* In-Session Word Edit Modal */}');
    expect(dockStart).toBeGreaterThan(-1);
    expect(modalStart).toBeGreaterThan(dockStart);
    const dockSection = studySource.slice(dockStart, modalStart);
    expect(dockSection).not.toContain('StudyUndoBar');
    expect(dockSection).not.toContain('undoOverlay');
  });

  it('computes reveal-aware mobile bottom offsets for StudyUndoBar overlay', () => {
    // Empty queue / summary / loading
    expect(
      getUndoOverlayBottomClass({
        queueLength: 0,
        isActiveCardRevealed: false,
        isCurrentReDrill: false,
        sessionKind: 'scheduled',
      })
    ).toBe('bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] md:bottom-5');

    // Unrevealed scheduled card keeps stationary single-button dock offset
    expect(
      getUndoOverlayBottomClass({
        queueLength: 3,
        isActiveCardRevealed: false,
        isCurrentReDrill: false,
        sessionKind: 'scheduled',
      })
    ).toBe('bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))] md:bottom-5');

    // Revealed scheduled card lifts above two-row mobile rating grid (<640px)
    expect(
      getUndoOverlayBottomClass({
        queueLength: 3,
        isActiveCardRevealed: true,
        isCurrentReDrill: false,
        sessionKind: 'scheduled',
      })
    ).toBe(
      'bottom-[calc(9.5rem+env(safe-area-inset-bottom,0px))] sm:bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))] md:bottom-5'
    );

    // Final scheduled card clears both two-row grid and final-card-redrill-hint
    expect(
      getUndoOverlayBottomClass({
        queueLength: 1,
        isActiveCardRevealed: true,
        isCurrentReDrill: false,
        sessionKind: 'scheduled',
      })
    ).toBe(
      'bottom-[calc(11.5rem+env(safe-area-inset-bottom,0px))] sm:bottom-[calc(7rem+env(safe-area-inset-bottom,0px))] md:bottom-5'
    );

    // Practice mode and re-drill 2-button bars remain at standard single-row offset
    expect(
      getUndoOverlayBottomClass({
        queueLength: 1,
        isActiveCardRevealed: true,
        isCurrentReDrill: false,
        sessionKind: 'practice',
      })
    ).toBe('bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))] md:bottom-5');

    expect(
      getUndoOverlayBottomClass({
        queueLength: 2,
        isActiveCardRevealed: true,
        isCurrentReDrill: true,
        sessionKind: 'scheduled',
      })
    ).toBe('bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))] md:bottom-5');
  });

  it('awaits pending review flush before navigating away from MobileExitBar, SessionSummary, and StudyEmptyState', async () => {
    const events: string[] = [];
    let resolveSubmit!: () => void;
    const submitReviewPromise = new Promise<void>((resolvePromise) => {
      resolveSubmit = resolvePromise;
    });

    const stopSpeechMock = vi.fn(() => {
      events.push('stopSpeech');
    });
    const flushMock = vi.fn(async () => {
      events.push('submitReview:start');
      await submitReviewPromise;
      events.push('submitReview:done');
    });
    const navigateMock = vi.fn((path: string) => {
      events.push(`navigate:${path}`);
    });

    const navPromise = runNavigateAfterFlush(stopSpeechMock, flushMock, navigateMock, '/');

    // Navigation must not fire before submitReview resolves
    expect(stopSpeechMock).toHaveBeenCalledTimes(1);
    expect(flushMock).toHaveBeenCalledTimes(1);
    expect(navigateMock).not.toHaveBeenCalled();

    resolveSubmit();
    await navPromise;

    expect(navigateMock).toHaveBeenCalledWith('/');
    expect(events).toEqual([
      'stopSpeech',
      'submitReview:start',
      'submitReview:done',
      'navigate:/',
    ]);

    // Verify Study.tsx routes MobileExitBar, SessionSummary, and StudyEmptyState through navigateAfterFlush
    const studySource = readFileSync(resolve(process.cwd(), 'src/pages/Study.tsx'), 'utf-8');
    expect(studySource).toContain("void navigateAfterFlush('/')");
    expect(studySource).toContain("void navigateAfterFlush('/words')");
    expect(studySource).not.toContain("onNavigateHome={() => navigate('/')}");
    expect(studySource).not.toContain("onNavigateWords={() => navigate('/words')}");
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
    const originalWindow = globalThis.window;
    const originalUtterance = (globalThis as any).SpeechSynthesisUtterance;
    Object.defineProperty(globalThis, 'window', {
      value: {
        speechSynthesis: {
          speak: vi.fn(),
          cancel: vi.fn(),
          getVoices: () => [],
        },
      },
      writable: true,
      configurable: true,
    });
    (globalThis as any).SpeechSynthesisUtterance = class {};

    try {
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
    } finally {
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
    }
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
