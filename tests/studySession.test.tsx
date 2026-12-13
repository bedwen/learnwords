import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  applyStudyRating,
  canRequeueCard,
  countActiveReDrills,
  isReDrillCard,
  MAX_REDRILL_RETRIES,
  StudySessionState,
} from '../src/learning/studySession';
import { SrsRatingBar } from '../src/components/study/SrsRatingBar';
import { SentencePracticeView } from '../src/components/study/SentencePracticeView';
import { isInteractiveShortcutTarget } from '../src/pages/Study';
import { ReviewRating, WordWithState } from '../src/types';

function makeWord(id: string, word: string, intervalStep = 0, sentenceStep?: number): WordWithState {
  return {
    id,
    word,
    meaning: `meaning of ${word}`,
    level: 'C1',
    part_of_speech: 'adjective',
    example_sentence: `Example sentence with ${word}.`,
    example_translation: `Translated example for ${word}.`,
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
      sentence_interval_step: sentenceStep ?? intervalStep,
      sentence_next_review: '2025-01-01T00:00:00.000Z',
      sentence_last_reviewed: null,
    },
  };
}

describe('studySession in-session lapse re-queueing', () => {
  it('re-inserts a lapsed card 2 to 3 slots ahead on Again and marks it for re-drill', () => {
    const words = [
      makeWord('w1', 'ephemeral', 2),
      makeWord('w2', 'lucid', 1),
      makeWord('w3', 'candid', 0),
      makeWord('w4', 'serene', 3),
      makeWord('w5', 'vivid', 0),
    ];

    const initial: StudySessionState = {
      queue: words,
      sessionReviews: [],
      reDrillCounts: {},
      missedWords: [],
    };

    const next = applyStudyRating(initial, 'again', 'words');

    expect(next.shouldSubmitReview).toBe(true);
    expect(next.wasRequeued).toBe(true);
    expect(next.queue.map((w) => w.id)).toEqual(['w2', 'w3', 'w4', 'w1', 'w5']);
    // Resets interval_step to 0 (1d), matching LearningEngine.processReview
    expect(next.queue[3].learning_state.interval_step).toBe(0);
    expect(isReDrillCard('w1', next.reDrillCounts)).toBe(true);
    expect(canRequeueCard('w1', next.reDrillCounts)).toBe(true);
    expect(countActiveReDrills(next.queue, next.reDrillCounts)).toBe(1);
    expect(next.sessionReviews).toEqual([{ wordId: 'w1', rating: 'again', mode: 'words' }]);
    expect(next.missedWords.map((w) => w.id)).toEqual(['w1']);
  });

  it('graduates a re-drill card on Good or Easy without submitting duplicate reviews', () => {
    const w1 = makeWord('w1', 'ephemeral', 1);
    const w2 = makeWord('w2', 'lucid', 0);

    const state: StudySessionState = {
      queue: [w1, w2],
      sessionReviews: [{ wordId: 'w1', rating: 'again', mode: 'words' }],
      reDrillCounts: { w1: 1 },
      missedWords: [w1],
    };

    const graduated = applyStudyRating(state, 'good', 'words');

    expect(graduated.shouldSubmitReview).toBe(false);
    expect(graduated.wasRequeued).toBe(false);
    expect(graduated.queue.map((w) => w.id)).toEqual(['w2']);
    expect(isReDrillCard('w1', graduated.reDrillCounts)).toBe(false);
    expect(countActiveReDrills(graduated.queue, graduated.reDrillCounts)).toBe(0);
    // Session review log is not duplicated
    expect(graduated.sessionReviews).toHaveLength(1);
    // Missed words still remembers w1 so SessionSummary offers Drill Missed
    expect(graduated.missedWords.map((w) => w.id)).toEqual(['w1']);
  });

  it('caps in-session re-drills at 2 retries per card when other cards remain', () => {
    const w1 = makeWord('w1', 'ephemeral', 4);
    const w2 = makeWord('w2', 'lucid', 1);
    let state: StudySessionState = {
      queue: [w1, w2],
      sessionReviews: [],
      reDrillCounts: {},
      missedWords: [],
    };

    // Initial lapse -> retry 1 queued after w2, submits review once
    const r1 = applyStudyRating(state, 'again', 'words');
    expect(r1.shouldSubmitReview).toBe(true);
    expect(r1.wasRequeued).toBe(true);
    expect(r1.reDrillCounts['w1']).toBe(1);
    expect(r1.queue.map((w) => w.id)).toEqual(['w2', 'w1']);

    // Simulate w1 reaching front again while another card (w3) remains in queue
    const w3 = makeWord('w3', 'candid', 0);
    const beforeRetry2: StudySessionState = {
      ...r1,
      queue: [r1.queue[1], w3],
    };

    // 1st re-drill lapse -> retry 2 queued, no duplicate submitReview
    const r2 = applyStudyRating(beforeRetry2, 'again', 'words');
    expect(r2.shouldSubmitReview).toBe(false);
    expect(r2.wasRequeued).toBe(true);
    expect(r2.reDrillCounts['w1']).toBe(MAX_REDRILL_RETRIES);
    expect(canRequeueCard('w1', r2.reDrillCounts)).toBe(false);
    expect(r2.queue.map((w) => w.id)).toEqual(['w3', 'w1']);

    // 2nd re-drill lapse -> cap reached, card exits queue, no duplicate submitReview
    const beforeRetry3: StudySessionState = {
      ...r2,
      queue: [r2.queue[1], w3],
    };
    const r3 = applyStudyRating(beforeRetry3, 'again', 'words');
    expect(r3.shouldSubmitReview).toBe(false);
    expect(r3.wasRequeued).toBe(false);
    expect(r3.queue.map((w) => w.id)).toEqual(['w3']);
    expect(r3.reDrillCounts['w1']).toBeUndefined();
    expect(r3.sessionReviews).toHaveLength(1);
  });

  it('skips in-session requeue on Again when only 1 card remains in the queue', () => {
    const w1 = makeWord('w1', 'ubiquitous', 6, 5);
    const initialWords: StudySessionState = {
      queue: [w1],
      sessionReviews: [],
      reDrillCounts: {},
      missedWords: [],
      sessionKind: 'scheduled',
    };

    const wordsResult = applyStudyRating(initialWords, 'again', 'words');
    expect(wordsResult.shouldSubmitReview).toBe(true);
    expect(wordsResult.wasRequeued).toBe(false);
    expect(wordsResult.queue).toHaveLength(0);
    expect(wordsResult.reDrillCounts['w1']).toBeUndefined();
    expect(wordsResult.sessionReviews).toEqual([{ wordId: 'w1', rating: 'again', mode: 'words' }]);
    expect(wordsResult.missedWords.map((w) => w.id)).toEqual(['w1']);

    const sentencesResult = applyStudyRating(initialWords, 'again', 'sentences');
    expect(sentencesResult.shouldSubmitReview).toBe(true);
    expect(sentencesResult.wasRequeued).toBe(false);
    expect(sentencesResult.queue).toHaveLength(0);
    expect(sentencesResult.reDrillCounts['w1']).toBeUndefined();
    expect(sentencesResult.sessionReviews).toEqual([
      { wordId: 'w1', rating: 'again', mode: 'sentences' },
    ]);
    expect(sentencesResult.missedWords.map((w) => w.id)).toEqual(['w1']);
  });

  it('resets sentence_interval_step to 0 in sentences mode', () => {
    const w1 = makeWord('w1', 'meticulous', 4, 3);
    const w2 = makeWord('w2', 'lucid', 1, 1);

    const next = applyStudyRating(
      {
        queue: [w1, w2],
        sessionReviews: [],
        reDrillCounts: {},
        missedWords: [],
      },
      'again',
      'sentences'
    );

    expect(next.wasRequeued).toBe(true);
    const requeued = next.queue.find((w) => w.id === 'w1')!;
    expect(requeued.learning_state.sentence_interval_step).toBe(0);
    expect(requeued.learning_state.interval_step).toBe(4);
  });

  it('tracks both Again and Hard cards in missedWords without duplicates', () => {
    const w1 = makeWord('w1', 'ephemeral');
    const w2 = makeWord('w2', 'lucid');
    const w3 = makeWord('w3', 'candid');

    let state: StudySessionState = {
      queue: [w1, w2, w3],
      sessionReviews: [],
      reDrillCounts: {},
      missedWords: [],
    };

    state = applyStudyRating(state, 'hard', 'words');
    state = applyStudyRating(state, 'good', 'words');
    state = applyStudyRating(state, 'again', 'words');

    expect(state.missedWords.map((w) => w.id)).toEqual(['w1', 'w3']);
  });

  it('restores queue[0] and sessionReviews on submitReview rejection', async () => {
    const w1 = makeWord('w1', 'ephemeral');
    const w2 = makeWord('w2', 'lucid');

    let state: StudySessionState = {
      queue: [w1, w2],
      sessionReviews: [],
      reDrillCounts: {},
      missedWords: [],
    };

    const submitMock = vi.fn().mockRejectedValue(new Error('Network error'));
    const toastError = vi.fn();

    const snapshot = state;
    const transition = applyStudyRating(state, 'again', 'words');
    state = transition;
    expect(state.queue[0].id).toBe('w2');

    try {
      if (transition.shouldSubmitReview) {
        await submitMock(w1.id, 'again', 'words');
      }
    } catch {
      state = snapshot;
      toastError('Failed to submit review. Please try again.');
    }

    expect(state.queue[0].id).toBe('w1');
    expect(state.sessionReviews).toEqual([]);
    expect(state.reDrillCounts).toEqual({});
    expect(state.missedWords).toEqual([]);
    expect(toastError).toHaveBeenCalledWith('Failed to submit review. Please try again.');
  });

  it('does not regress interval_step or sentence_interval_step a second time on re-drill Again', () => {
    const wWord = makeWord('w1', 'tenacious', 3, 4);
    const wOther = makeWord('w2', 'lucid', 1, 1);
    const initialWords: StudySessionState = {
      queue: [wWord, wOther],
      sessionReviews: [],
      reDrillCounts: {},
      missedWords: [],
      sessionKind: 'scheduled',
    };

    // Initial lapse resets interval_step to 0 and submits
    const first = applyStudyRating(initialWords, 'again', 'words');
    expect(first.shouldSubmitReview).toBe(true);
    expect(first.wasRequeued).toBe(true);
    const requeuedWord = first.queue.find((w) => w.id === 'w1')!;
    expect(requeuedWord.learning_state.interval_step).toBe(0);

    // Re-drill lapse must NOT submit or alter a non-zero step on re-drill
    const reDrillWordState: StudySessionState = {
      ...first,
      queue: [
        {
          ...requeuedWord,
          learning_state: { ...requeuedWord.learning_state, interval_step: 2 },
        },
        wOther,
      ],
    };
    const second = applyStudyRating(reDrillWordState, 'again', 'words');
    expect(second.shouldSubmitReview).toBe(false);
    expect(second.wasRequeued).toBe(true);
    expect(second.queue.find((w) => w.id === 'w1')!.learning_state.interval_step).toBe(2);

    // Same guarantee for sentences mode (sentence_interval_step 4 -> 0 on initial, untouched on re-drill)
    const initialSentences: StudySessionState = {
      queue: [wWord, wOther],
      sessionReviews: [],
      reDrillCounts: {},
      missedWords: [],
      sessionKind: 'scheduled',
    };
    const sFirst = applyStudyRating(initialSentences, 'again', 'sentences');
    expect(sFirst.shouldSubmitReview).toBe(true);
    const requeuedSentenceWord = sFirst.queue.find((w) => w.id === 'w1')!;
    expect(requeuedSentenceWord.learning_state.sentence_interval_step).toBe(0);

    const reDrillSentenceState: StudySessionState = {
      ...sFirst,
      queue: [
        {
          ...requeuedSentenceWord,
          learning_state: { ...requeuedSentenceWord.learning_state, sentence_interval_step: 2 },
        },
        wOther,
      ],
    };
    const sSecond = applyStudyRating(reDrillSentenceState, 'again', 'sentences');
    expect(sSecond.shouldSubmitReview).toBe(false);
    expect(sSecond.wasRequeued).toBe(true);
    expect(sSecond.queue.find((w) => w.id === 'w1')!.learning_state.sentence_interval_step).toBe(2);
  });

  it('never submits reviews or regresses intervals during practice sessions while tracking local progress', () => {
    const w1 = makeWord('w1', 'tenacious', 3, 3);
    const w2 = makeWord('w2', 'lucid', 2, 2);

    const initial: StudySessionState = {
      queue: [w1, w2],
      sessionReviews: [],
      reDrillCounts: {},
      missedWords: [],
      sessionKind: 'practice',
    };

    // Practice Again: no submission, no interval regression, re-queued locally, recorded in sessionReviews & missedWords
    const afterAgain = applyStudyRating(initial, 'again', 'words');
    expect(afterAgain.sessionKind).toBe('practice');
    expect(afterAgain.shouldSubmitReview).toBe(false);
    expect(afterAgain.wasRequeued).toBe(true);
    expect(afterAgain.queue.find((w) => w.id === 'w1')!.learning_state.interval_step).toBe(3);
    expect(afterAgain.sessionReviews).toEqual([{ wordId: 'w1', rating: 'again', mode: 'words' }]);
    expect(afterAgain.missedWords.map((w) => w.id)).toEqual(['w1']);

    // Practice Got it (good) on w2: no submission, clears w2, records locally
    const afterGotIt = applyStudyRating(afterAgain, 'good', 'words');
    expect(afterGotIt.shouldSubmitReview).toBe(false);
    expect(afterGotIt.wasRequeued).toBe(false);
    expect(afterGotIt.sessionReviews).toHaveLength(2);
    expect(afterGotIt.queue.map((w) => w.id)).toEqual(['w1']);

    // Re-drill Got it on w1: no submission, no duplicate sessionReviews, queue finishes
    const finished = applyStudyRating(afterGotIt, 'good', 'words');
    expect(finished.shouldSubmitReview).toBe(false);
    expect(finished.queue).toHaveLength(0);
    expect(finished.sessionReviews).toHaveLength(2);
  });
});

describe('SrsRatingBar component', () => {
  it('renders all four ratings with honest interval previews and [1]-[4] key hints', () => {
    const html = renderToStaticMarkup(
      React.createElement(SrsRatingBar, {
        intervalStep: 6,
        canRequeue: true,
        onRate: vi.fn(),
      })
    );

    expect(html).toContain('Again');
    expect(html).toContain('1d · Re-drill');
    expect(html).not.toContain('This session');
    expect(html).toContain('[1]');
    expect(html).toContain('Hard');
    expect(html).toContain('120d');
    expect(html).toContain('[2]');
    expect(html).toContain('Good');
    expect(html).toContain('180d');
    expect(html).toContain('[3]');
    expect(html).toContain('Easy');
    expect(html).toContain('[4]');
    expect(html).not.toContain('final-card-redrill-hint');
  });

  it('shows persisted 1d interval without Re-drill when canRequeue is false', () => {
    const html = renderToStaticMarkup(
      React.createElement(SrsRatingBar, {
        intervalStep: 2,
        canRequeue: false,
        onRate: vi.fn(),
      })
    );

    expect(html).not.toContain('This session');
    expect(html).not.toContain('Re-drill');
    expect(html).toContain('data-testid="srs-interval-again">1d<');
    expect(html).toContain('data-testid="srs-interval-hard">7d<');
    expect(html).toContain('data-testid="srs-interval-good">14d<');
    expect(html).toContain('data-testid="srs-interval-easy">30d<');
  });

  it('shows calm final-card footer hint on initial scheduled final card only', () => {
    const finalScheduledHtml = renderToStaticMarkup(
      React.createElement(SrsRatingBar, {
        intervalStep: 6,
        canRequeue: false,
        isFinalCard: true,
        onRate: vi.fn(),
      })
    );
    expect(finalScheduledHtml).toContain('data-testid="final-card-redrill-hint"');
    expect(finalScheduledHtml).toContain('skips in-session re-drill to preserve spacing');
    expect(finalScheduledHtml).toContain('data-testid="srs-interval-again">1d<');

    const finalPracticeHtml = renderToStaticMarkup(
      React.createElement(SrsRatingBar, {
        intervalStep: 6,
        canRequeue: false,
        isFinalCard: true,
        sessionKind: 'practice',
        onRate: vi.fn(),
      })
    );
    expect(finalPracticeHtml).not.toContain('final-card-redrill-hint');

    const finalReDrillHtml = renderToStaticMarkup(
      React.createElement(SrsRatingBar, {
        intervalStep: 6,
        canRequeue: false,
        isFinalCard: true,
        isReDrill: true,
        onRate: vi.fn(),
      })
    );
    expect(finalReDrillHtml).not.toContain('final-card-redrill-hint');
  });

  it('passes honest single-card canRequeue and final-card hint in SentencePracticeView', () => {
    const w1 = makeWord('w1', 'ubiquitous', 6, 6);
    const w2 = makeWord('w2', 'ephemeral', 2, 2);

    const multiCardHtml = renderToStaticMarkup(
      React.createElement(SentencePracticeView, {
        queue: [w1, w2],
        folders: [],
        canRequeue: true,
        defaultRevealed: true,
        onReview: vi.fn(),
        onSwitchToFlashcards: vi.fn(),
        onRefreshQueue: vi.fn(),
      })
    );
    expect(multiCardHtml).toContain('data-testid="srs-interval-again">1d · Re-drill<');
    expect(multiCardHtml).not.toContain('final-card-redrill-hint');

    const singleCardHtml = renderToStaticMarkup(
      React.createElement(SentencePracticeView, {
        queue: [w1],
        folders: [],
        canRequeue: true,
        defaultRevealed: true,
        onReview: vi.fn(),
        onSwitchToFlashcards: vi.fn(),
        onRefreshQueue: vi.fn(),
      })
    );
    expect(singleCardHtml).toContain('data-testid="srs-interval-again">1d<');
    expect(singleCardHtml).toContain('data-testid="final-card-redrill-hint"');
  });

  it('invokes onRate with the clicked rating', () => {
    const onRate = vi.fn();
    const tree = SrsRatingBar({
      intervalStep: 1,
      canRequeue: true,
      onRate,
    });
    const grid = tree.props.children[0];
    const ratings: ReviewRating[] = ['again', 'hard', 'good', 'easy'];
    ratings.forEach((rating, idx) => {
      grid.props.children[idx].props.onClick();
      expect(onRate).toHaveBeenLastCalledWith(rating);
    });
    expect(onRate).toHaveBeenCalledTimes(4);
  });

  it('renders two-button binary bar (Again / Got it) for in-session re-drills and practice sessions', () => {
    const reDrillHtml = renderToStaticMarkup(
      React.createElement(SrsRatingBar, {
        intervalStep: 3,
        canRequeue: true,
        isReDrill: true,
        onRate: vi.fn(),
      })
    );

    expect(reDrillHtml).toContain('data-mode="practice"');
    expect(reDrillHtml).toContain('Again');
    expect(reDrillHtml).toContain('This session');
    expect(reDrillHtml).toContain('[1]');
    expect(reDrillHtml).toContain('Got it');
    expect(reDrillHtml).toContain('No schedule change');
    expect(reDrillHtml).toContain('[2]');
    expect(reDrillHtml).toContain('Schedule unchanged');
    expect(reDrillHtml).not.toContain('Hard');
    expect(reDrillHtml).not.toContain('Easy');
    expect(reDrillHtml).not.toContain('[3]');
    expect(reDrillHtml).not.toContain('[4]');

    const capReachedHtml = renderToStaticMarkup(
      React.createElement(SrsRatingBar, {
        intervalStep: 3,
        canRequeue: false,
        sessionKind: 'practice',
        onRate: vi.fn(),
      })
    );
    expect(capReachedHtml).toContain('Finish card');
    expect(capReachedHtml).toContain('Got it');
    expect(capReachedHtml).toContain('No schedule change');

    const onRate = vi.fn();
    const tree = SrsRatingBar({
      intervalStep: 2,
      sessionKind: 'practice',
      onRate,
    });
    const grid = tree.props.children[0];
    expect(grid.props.children).toHaveLength(2);
    grid.props.children[0].props.onClick();
    expect(onRate).toHaveBeenLastCalledWith('again');
    grid.props.children[1].props.onClick();
    expect(onRate).toHaveBeenLastCalledWith('good');
  });
});

describe('Study page mobile scroll centering and keyboard shortcut guards', () => {
  it('identifies focused buttons, links, and nested button descendants as interactive targets', () => {
    expect(isInteractiveShortcutTarget({ tagName: 'BUTTON' })).toBe(true);
    expect(isInteractiveShortcutTarget({ tagName: 'A' })).toBe(true);
    expect(
      isInteractiveShortcutTarget({
        tagName: 'SPAN',
        closest: (selector: string) =>
          selector.includes('button') ? { tagName: 'BUTTON' } : null,
      })
    ).toBe(true);
    expect(
      isInteractiveShortcutTarget({
        tagName: 'DIV',
        closest: (selector: string) =>
          selector.includes('[role="button"]') ? { role: 'button' } : null,
      })
    ).toBe(true);

    expect(
      isInteractiveShortcutTarget({
        tagName: 'DIV',
        closest: () => null,
      })
    ).toBe(false);
    expect(
      isInteractiveShortcutTarget({
        tagName: 'BODY',
        closest: () => null,
      })
    ).toBe(false);
    expect(isInteractiveShortcutTarget(null)).toBe(false);
  });

  it('avoids justify-center on the back-face overflow-y-auto container and wraps content in my-auto space-y-5', () => {
    const studySource = readFileSync(resolve(process.cwd(), 'src/pages/Study.tsx'), 'utf-8');

    const scrollMatch = studySource.match(
      /data-testid="flashcard-back-scroll"[\s\S]*?className="([^"]+)"[\s\S]*?<div className="([^"]+)">/
    );
    expect(scrollMatch).not.toBeNull();
    const [, scrollContainerClasses, innerWrapperClasses] = scrollMatch!;
    expect(scrollContainerClasses).toContain('overflow-y-auto');
    expect(scrollContainerClasses).not.toContain('justify-center');
    expect(scrollContainerClasses).not.toContain('space-y-5');
    expect(innerWrapperClasses).toContain('my-auto');
    expect(innerWrapperClasses).toContain('space-y-5');
  });

  it('guards Space and Enter on interactive targets and disables SentencePracticeView shortcuts behind modals', () => {
    const studySource = readFileSync(resolve(process.cwd(), 'src/pages/Study.tsx'), 'utf-8');
    const sentenceSource = readFileSync(
      resolve(process.cwd(), 'src/components/study/SentencePracticeView.tsx'),
      'utf-8'
    );

    expect(studySource).toContain('e.code === \'Space\' && !e.ctrlKey && !e.metaKey && !e.altKey && !isInteractiveTarget');
    expect(studySource).toContain('e.key === \'Enter\' && !isInteractiveTarget');
    expect(studySource).toContain('shortcutsDisabled={Boolean(editingWord || leaveConfirmOpen)}');
    expect(sentenceSource).toContain('if (shortcutsDisabled) return;');
    expect(sentenceSource).toContain(
      "direction === 'translation_to_sentence' && hintLevel < hintSteps.length"
    );
  });
});
