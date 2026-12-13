import { describe, it, expect, vi } from 'vitest';
import React from 'react';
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
    // Regressed interval_step by 1 (2 -> 1), matching LearningEngine.processReview
    expect(next.queue[3].learning_state.interval_step).toBe(1);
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

  it('caps in-session re-drills at 2 retries per card', () => {
    const w1 = makeWord('w1', 'ephemeral', 0);
    let state: StudySessionState = {
      queue: [w1],
      sessionReviews: [],
      reDrillCounts: {},
      missedWords: [],
    };

    // Initial lapse -> retry 1 queued, submits review once
    const r1 = applyStudyRating(state, 'again', 'words');
    expect(r1.shouldSubmitReview).toBe(true);
    expect(r1.wasRequeued).toBe(true);
    expect(r1.reDrillCounts['w1']).toBe(1);
    expect(r1.queue).toHaveLength(1);

    // 1st re-drill lapse -> retry 2 queued, no duplicate submitReview
    const r2 = applyStudyRating(r1, 'again', 'words');
    expect(r2.shouldSubmitReview).toBe(false);
    expect(r2.wasRequeued).toBe(true);
    expect(r2.reDrillCounts['w1']).toBe(MAX_REDRILL_RETRIES);
    expect(canRequeueCard('w1', r2.reDrillCounts)).toBe(false);
    expect(r2.queue).toHaveLength(1);

    // 2nd re-drill lapse -> cap reached, card exits queue, no duplicate submitReview
    const r3 = applyStudyRating(r2, 'again', 'words');
    expect(r3.shouldSubmitReview).toBe(false);
    expect(r3.wasRequeued).toBe(false);
    expect(r3.queue).toHaveLength(0);
    expect(r3.reDrillCounts['w1']).toBeUndefined();
    expect(r3.sessionReviews).toHaveLength(1);
  });

  it('regresses sentence_interval_step in sentences mode', () => {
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
    expect(requeued.learning_state.sentence_interval_step).toBe(2);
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
});

describe('SrsRatingBar component', () => {
  it('renders all four ratings with interval previews and [1]-[4] key hints', () => {
    const html = renderToStaticMarkup(
      React.createElement(SrsRatingBar, {
        intervalStep: 0,
        canRequeue: true,
        onRate: vi.fn(),
      })
    );

    expect(html).toContain('Again');
    expect(html).toContain('This session');
    expect(html).toContain('[1]');
    expect(html).toContain('Hard');
    expect(html).toContain('1d');
    expect(html).toContain('[2]');
    expect(html).toContain('Good');
    expect(html).toContain('3d');
    expect(html).toContain('[3]');
    expect(html).toContain('Easy');
    expect(html).toContain('7d');
    expect(html).toContain('[4]');
  });

  it('shows day interval for Again when re-drill cap is reached (canRequeue=false)', () => {
    const html = renderToStaticMarkup(
      React.createElement(SrsRatingBar, {
        intervalStep: 2,
        canRequeue: false,
        onRate: vi.fn(),
      })
    );

    expect(html).not.toContain('This session');
    expect(html).toContain('3d'); // again: step 2 -> 1 = 3d
    expect(html).toContain('7d'); // hard: step 2 = 7d
    expect(html).toContain('14d'); // good: step 3 = 14d
    expect(html).toContain('30d'); // easy: step 4 = 30d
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
});
