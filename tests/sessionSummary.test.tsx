import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  SessionSummary,
  calculateSessionMetrics,
  SessionSummaryProps,
  VISIBLE_MISSED_WORDS_LIMIT,
} from '../src/components/study/SessionSummary';
import { StudyEmptyState } from '../src/components/study/StudyEmptyState';
import { SessionReviewItem, WordWithState } from '../src/types';

function makeWord(
  id: string,
  word: string,
  meaning: string,
  overrides: Partial<WordWithState> = {}
): WordWithState {
  return {
    id,
    word,
    meaning,
    level: 'C1',
    part_of_speech: 'adjective',
    created_at: '2025-01-01T00:00:00.000Z',
    updated_at: 1,
    sync_id: `s-${id}`,
    deleted_at: null,
    learning_state: {
      id: `ls-${id}`,
      word_id: id,
      mastery: 1,
      interval_step: 0,
      next_review: '2025-01-02T00:00:00.000Z',
      review_count: 1,
      correct_count: 0,
      wrong_count: 1,
      consecutive_correct: 0,
    },
    ...overrides,
  };
}

function findElementByTestId(node: React.ReactNode, testId: string): React.ReactElement | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElementByTestId(child, testId);
      if (found) return found;
    }
    return null;
  }
  if (React.isValidElement(node)) {
    const props = node.props as Record<string, unknown>;
    if (props['data-testid'] === testId) {
      return node;
    }
    return findElementByTestId(props.children as React.ReactNode, testId);
  }
  return null;
}

describe('calculateSessionMetrics', () => {
  it('returns zeros and 0% accuracy when reviews array is empty', () => {
    const metrics = calculateSessionMetrics([]);
    expect(metrics).toEqual({
      total: 0,
      againCount: 0,
      hardCount: 0,
      goodCount: 0,
      easyCount: 0,
      correctCount: 0,
      needsReviewCount: 0,
      accuracy: 0,
    });
  });

  it('correctly aggregates rating counts and calculates 100% accuracy', () => {
    const reviews: SessionReviewItem[] = [
      { wordId: 'w1', rating: 'good', mode: 'words' },
      { wordId: 'w2', rating: 'easy', mode: 'words' },
      { wordId: 'w3', rating: 'good', mode: 'words' },
    ];
    const metrics = calculateSessionMetrics(reviews);
    expect(metrics.total).toBe(3);
    expect(metrics.goodCount).toBe(2);
    expect(metrics.easyCount).toBe(1);
    expect(metrics.againCount).toBe(0);
    expect(metrics.hardCount).toBe(0);
    expect(metrics.correctCount).toBe(3);
    expect(metrics.needsReviewCount).toBe(0);
    expect(metrics.accuracy).toBe(100);
  });

  it('counts Hard as recalled in accuracy while still tracking it in needsReviewCount', () => {
    const reviews: SessionReviewItem[] = [
      { wordId: 'w1', rating: 'again', mode: 'words' },
      { wordId: 'w2', rating: 'hard', mode: 'words' },
    ];
    const metrics = calculateSessionMetrics(reviews);
    expect(metrics.total).toBe(2);
    expect(metrics.correctCount).toBe(1);
    expect(metrics.needsReviewCount).toBe(2);
    expect(metrics.accuracy).toBe(50);

    const allAgain = calculateSessionMetrics([{ wordId: 'w1', rating: 'again' }]);
    expect(allAgain.correctCount).toBe(0);
    expect(allAgain.accuracy).toBe(0);

    const hardAndGood = calculateSessionMetrics([
      { wordId: 'w1', rating: 'hard' },
      { wordId: 'w2', rating: 'hard' },
      { wordId: 'w3', rating: 'good' },
      { wordId: 'w4', rating: 'good' },
      { wordId: 'w5', rating: 'good' },
    ]);
    expect(hardAndGood.correctCount).toBe(5);
    expect(hardAndGood.needsReviewCount).toBe(2);
    expect(hardAndGood.accuracy).toBe(100);
  });

  it('rounds accuracy percentage to nearest integer (e.g. 2/3 = 67% and 1/3 = 33%)', () => {
    const reviews67: SessionReviewItem[] = [
      { wordId: 'w1', rating: 'easy', mode: 'words' },
      { wordId: 'w2', rating: 'hard', mode: 'words' },
      { wordId: 'w3', rating: 'again', mode: 'words' },
    ];
    expect(calculateSessionMetrics(reviews67).accuracy).toBe(67);

    const reviews33: SessionReviewItem[] = [
      { wordId: 'w1', rating: 'good', mode: 'sentences' },
      { wordId: 'w2', rating: 'again', mode: 'sentences' },
      { wordId: 'w3', rating: 'again', mode: 'sentences' },
    ];
    expect(calculateSessionMetrics(reviews33).accuracy).toBe(33);
  });
});

describe('SessionSummary Component Markup', () => {
  it('renders calm session complete header with folder and word mode', () => {
    const reviews: SessionReviewItem[] = [
      { wordId: 'w1', rating: 'good', mode: 'words' },
      { wordId: 'w2', rating: 'hard', mode: 'words' },
    ];
    const html = renderToStaticMarkup(
      <SessionSummary
        reviews={reviews}
        mode="words"
        folderName="Academic Vocabulary"
        onPracticeAll={() => {}}
        onToggleMode={() => {}}
        onNavigateHome={() => {}}
        onNavigateWords={() => {}}
      />
    );

    expect(html).toContain('Session Complete');
    expect(html).not.toContain('Session Complete!');
    expect(html).toContain('Word Flashcards');
    expect(html).toContain('Academic Vocabulary');
    expect(html).toContain('Practice All Words');
    expect(html).toContain('Sentence Practice');
    expect(html).toContain('Browse Words');
    expect(html).toContain('Home');
  });

  it('renders sentence practice mode title and switch button in sentences mode', () => {
    const reviews: SessionReviewItem[] = [
      { wordId: 'w1', rating: 'easy', mode: 'sentences' },
    ];
    const html = renderToStaticMarkup(
      <SessionSummary
        reviews={reviews}
        mode="sentences"
        folderName="Technology"
        onPracticeAll={() => {}}
        onToggleMode={() => {}}
        onNavigateHome={() => {}}
        onNavigateWords={() => {}}
      />
    );

    expect(html).toContain('Sentence Practice');
    expect(html).toContain('Technology');
    expect(html).toContain('Practice All Sentences');
    expect(html).toContain('Word Flashcards');
  });

  it('renders 3 top metrics, segmented rating bar, and inline count legend with recall tokens', () => {
    const reviews: SessionReviewItem[] = [
      { wordId: 'w1', rating: 'again', mode: 'words' },
      { wordId: 'w2', rating: 'hard', mode: 'words' },
      { wordId: 'w3', rating: 'good', mode: 'words' },
      { wordId: 'w4', rating: 'easy', mode: 'words' },
    ];
    const html = renderToStaticMarkup(
      <SessionSummary
        reviews={reviews}
        mode="words"
        folderName="All Words"
        onPracticeAll={() => {}}
        onToggleMode={() => {}}
        onNavigateHome={() => {}}
        onNavigateWords={() => {}}
      />
    );

    // 3 top metrics (no redundant Retained tile or Rating Distribution heading)
    expect(html).toContain('data-testid="metric-total"');
    expect(html).toContain('data-testid="metric-accuracy"');
    expect(html).toContain('data-testid="metric-needs-review"');
    expect(html).toContain('75%');
    expect(html).toContain('Reviewed');
    expect(html).toContain('Accuracy');
    expect(html).toContain('Needs Review');
    expect(html).not.toContain('Retained');
    expect(html).not.toContain('Rating Distribution');

    // Segmented rating bar & inline count legend with existing testids
    expect(html).toContain('data-testid="rating-distribution-bar"');
    expect(html).toContain('bg-recall-again');
    expect(html).toContain('bg-recall-hard');
    expect(html).toContain('bg-recall-good');
    expect(html).toContain('bg-recall-easy');
    expect(html).toContain('data-testid="count-again"');
    expect(html).toContain('data-testid="count-hard"');
    expect(html).toContain('data-testid="count-good"');
    expect(html).toContain('data-testid="count-easy"');
  });

  it('hides Words to review section when missedWords is empty or omitted', () => {
    const htmlOmitted = renderToStaticMarkup(
      <SessionSummary
        reviews={[{ wordId: 'w1', rating: 'good', mode: 'words' }]}
        mode="words"
        folderName="All Words"
        onPracticeAll={() => {}}
        onToggleMode={() => {}}
        onNavigateHome={() => {}}
        onNavigateWords={() => {}}
      />
    );
    expect(htmlOmitted).not.toContain('Words to review');
    expect(htmlOmitted).not.toContain('words-to-review-section');

    const htmlEmpty = renderToStaticMarkup(
      <SessionSummary
        reviews={[{ wordId: 'w1', rating: 'good', mode: 'words' }]}
        mode="words"
        folderName="All Words"
        missedWords={[]}
        onPracticeAll={() => {}}
        onToggleMode={() => {}}
        onNavigateHome={() => {}}
        onNavigateWords={() => {}}
      />
    );
    expect(htmlEmpty).not.toContain('Words to review');
  });

  it('hides word meanings by default in Words to review and reveals them when toggled', () => {
    const w1 = makeWord('w1', 'ephemeral', 'Lasting for a very short time.');
    const w2 = makeWord('w2', 'lucid', 'Clear and easy to understand.', {
      level: 'B2',
      part_of_speech: 'adjective',
    });

    const baseProps: SessionSummaryProps = {
      reviews: [
        { wordId: 'w1', rating: 'hard', mode: 'words' },
        { wordId: 'w2', rating: 'again', mode: 'words' },
        { wordId: 'w3', rating: 'good', mode: 'words' },
      ],
      mode: 'words',
      folderName: 'Literary & Editorial',
      missedWords: [w1, w2],
      onDrillMissed: vi.fn(),
      onPracticeAll: vi.fn(),
      onToggleMode: vi.fn(),
      onNavigateHome: vi.fn(),
      onNavigateWords: vi.fn(),
    };

    const hiddenHtml = renderToStaticMarkup(<SessionSummary {...baseProps} />);

    expect(hiddenHtml).toContain('Words to review');
    expect(hiddenHtml).toContain('data-testid="btn-toggle-meanings"');
    expect(hiddenHtml).toContain('Show meanings');
    expect(hiddenHtml).toContain('aria-pressed="false"');
    expect(hiddenHtml).toContain('ephemeral');
    expect(hiddenHtml).not.toContain('Lasting for a very short time.');
    expect(hiddenHtml).toContain('data-testid="missed-word-rating-w1"');
    expect(hiddenHtml).toContain('Hard');
    expect(hiddenHtml).toContain('lucid');
    expect(hiddenHtml).not.toContain('Clear and easy to understand.');
    expect(hiddenHtml).toContain('data-testid="missed-word-rating-w2"');
    expect(hiddenHtml).toContain('Again');
    expect(hiddenHtml).toContain('Review Flagged (2)');
    expect(hiddenHtml).not.toContain('btn-toggle-missed-words');

    const revealedHtml = renderToStaticMarkup(
      <SessionSummary {...baseProps} defaultShowMeanings={true} />
    );

    expect(revealedHtml).toContain('Hide meanings');
    expect(revealedHtml).toContain('aria-pressed="true"');
    expect(revealedHtml).toContain('Lasting for a very short time.');
    expect(revealedHtml).toContain('Clear and easy to understand.');
  });

  it('displays 100% accuracy, text-recall-hard accent, and Practice Hard Words (2) for Hard-only flagged sessions', () => {
    const w1 = makeWord('w1', 'ephemeral', 'Lasting for a very short time.');
    const w2 = makeWord('w2', 'ubiquitous', 'Present, appearing, or found everywhere.');

    const html = renderToStaticMarkup(
      <SessionSummary
        reviews={[
          { wordId: 'w1', rating: 'hard', mode: 'words' },
          { wordId: 'w2', rating: 'hard', mode: 'words' },
          { wordId: 'w3', rating: 'good', mode: 'words' },
          { wordId: 'w4', rating: 'good', mode: 'words' },
          { wordId: 'w5', rating: 'good', mode: 'words' },
        ]}
        mode="words"
        folderName="Core Vocabulary"
        missedWords={[w1, w2]}
        onDrillMissed={vi.fn()}
        onPracticeAll={vi.fn()}
        onToggleMode={vi.fn()}
        onNavigateHome={vi.fn()}
        onNavigateWords={vi.fn()}
      />
    );

    expect(html).toContain('100%');
    expect(html).toContain('Practice Hard Words (2)');
    expect(html).toMatch(/class="[^"]*text-recall-hard[^"]*" data-testid="metric-needs-review"/);
    expect(html).not.toMatch(/class="[^"]*text-recall-again[^"]*" data-testid="metric-needs-review"/);
    expect(html).not.toContain('Lasting for a very short time.');
    expect(html).not.toContain('Present, appearing, or found everywhere.');
  });

  it('caps missed words to 5 items initially and reveals remaining items when expanded', () => {
    const words = Array.from({ length: 7 }, (_, idx) =>
      makeWord(`w${idx + 1}`, `word-${idx + 1}`, `meaning-${idx + 1}`)
    );
    const reviews: SessionReviewItem[] = words.map((w, idx) => ({
      wordId: w.id,
      rating: idx % 2 === 0 ? 'again' : 'hard',
      mode: 'words',
    }));

    expect(VISIBLE_MISSED_WORDS_LIMIT).toBe(5);

    const collapsedHtml = renderToStaticMarkup(
      <SessionSummary
        reviews={reviews}
        mode="words"
        folderName="All Words"
        missedWords={words}
        onDrillMissed={vi.fn()}
        onPracticeAll={vi.fn()}
        onToggleMode={vi.fn()}
        onNavigateHome={vi.fn()}
        onNavigateWords={vi.fn()}
      />
    );

    expect(collapsedHtml).toContain('word-1');
    expect(collapsedHtml).toContain('word-5');
    expect(collapsedHtml).not.toContain('word-6');
    expect(collapsedHtml).not.toContain('word-7');
    expect(collapsedHtml).toContain('data-testid="btn-toggle-missed-words"');
    expect(collapsedHtml).toContain('Show 2 more');
    expect(collapsedHtml).toContain('aria-expanded="false"');

    const expandedHtml = renderToStaticMarkup(
      <SessionSummary
        reviews={reviews}
        mode="words"
        folderName="All Words"
        missedWords={words}
        defaultExpandMissed={true}
        onDrillMissed={vi.fn()}
        onPracticeAll={vi.fn()}
        onToggleMode={vi.fn()}
        onNavigateHome={vi.fn()}
        onNavigateWords={vi.fn()}
      />
    );

    expect(expandedHtml).toContain('word-6');
    expect(expandedHtml).toContain('word-7');
    expect(expandedHtml).toContain('Show fewer');
    expect(expandedHtml).toContain('aria-expanded="true"');
  });

  it('renders practice completion summary with Practice Complete, No schedule change, and Again/Got it breakdown', () => {
    const html = renderToStaticMarkup(
      <SessionSummary
        reviews={[
          { wordId: 'w1', rating: 'again', mode: 'words' },
          { wordId: 'w2', rating: 'good', mode: 'words' },
          { wordId: 'w3', rating: 'good', mode: 'words' },
        ]}
        mode="words"
        sessionKind="practice"
        folderName="All Words"
        onPracticeAll={vi.fn()}
        onToggleMode={vi.fn()}
        onNavigateHome={vi.fn()}
        onNavigateWords={vi.fn()}
      />
    );

    expect(html).toContain('Practice Complete');
    expect(html).not.toContain('Session Complete');
    expect(html).toContain('No schedule change');
    expect(html).toContain('Practiced');
    expect(html).toContain('Missed');
    expect(html).toContain('Got it');
    expect(html).not.toContain('data-testid="count-hard"');
    expect(html).not.toContain('data-testid="count-easy"');
  });
});

describe('SessionSummary Action Callbacks', () => {
  it('triggers primary and utility action callbacks when no missed words exist', () => {
    const onPracticeAll = vi.fn();
    const onToggleMode = vi.fn();
    const onNavigateHome = vi.fn();
    const onNavigateWords = vi.fn();

    const props: SessionSummaryProps = {
      reviews: [{ wordId: 'w1', rating: 'good', mode: 'sentences' }],
      mode: 'sentences',
      folderName: 'All Words',
      onPracticeAll,
      onToggleMode,
      onNavigateHome,
      onNavigateWords,
    };

    const tree = SessionSummary(props);
    findElementByTestId(tree, 'btn-practice-all')?.props.onClick();
    findElementByTestId(tree, 'btn-toggle-mode')?.props.onClick();
    findElementByTestId(tree, 'btn-navigate-words')?.props.onClick();
    findElementByTestId(tree, 'btn-navigate-home')?.props.onClick();

    expect(onPracticeAll).toHaveBeenCalledTimes(1);
    expect(onToggleMode).toHaveBeenCalledTimes(1);
    expect(onNavigateWords).toHaveBeenCalledTimes(1);
    expect(onNavigateHome).toHaveBeenCalledTimes(1);
  });

  it('renders Drill Missed (N) when needsReviewCount > 0 and triggers all callbacks including utility mode switch', () => {
    const onDrillMissed = vi.fn();
    const onPracticeAll = vi.fn();
    const onToggleMode = vi.fn();
    const onNavigateHome = vi.fn();
    const onNavigateWords = vi.fn();
    const missedWord = makeWord('w1', 'ephemeral', 'short-lived');

    const props: SessionSummaryProps = {
      reviews: [
        { wordId: 'w1', rating: 'again', mode: 'words' },
        { wordId: 'w2', rating: 'good', mode: 'words' },
      ],
      mode: 'words',
      folderName: 'All Words',
      missedWords: [missedWord],
      onDrillMissed,
      onPracticeAll,
      onToggleMode,
      onNavigateHome,
      onNavigateWords,
    };

    const html = renderToStaticMarkup(<SessionSummary {...props} />);
    expect(html).toContain('Drill Missed (1)');

    const tree = SessionSummary(props);
    findElementByTestId(tree, 'btn-drill-missed')?.props.onClick();
    findElementByTestId(tree, 'btn-practice-all')?.props.onClick();
    findElementByTestId(tree, 'btn-toggle-mode')?.props.onClick();
    findElementByTestId(tree, 'btn-navigate-words')?.props.onClick();
    findElementByTestId(tree, 'btn-navigate-home')?.props.onClick();

    expect(onDrillMissed).toHaveBeenCalledTimes(1);
    expect(onDrillMissed).toHaveBeenCalledWith([missedWord]);
    expect(onPracticeAll).toHaveBeenCalledTimes(1);
    expect(onToggleMode).toHaveBeenCalledTimes(1);
    expect(onNavigateWords).toHaveBeenCalledTimes(1);
    expect(onNavigateHome).toHaveBeenCalledTimes(1);
  });

  it('omits Drill Missed button when needsReviewCount is 0', () => {
    const html = renderToStaticMarkup(
      <SessionSummary
        reviews={[{ wordId: 'w1', rating: 'good', mode: 'words' }]}
        mode="words"
        folderName="All Words"
        missedWords={[]}
        onDrillMissed={vi.fn()}
        onPracticeAll={vi.fn()}
        onToggleMode={vi.fn()}
        onNavigateHome={vi.fn()}
        onNavigateWords={vi.fn()}
      />
    );

    expect(html).not.toContain('Drill Missed');
  });
});

describe('StudyEmptyState', () => {
  it('renders calm Queue Complete heading and symmetric actions in words mode', () => {
    const onPracticeAll = vi.fn();
    const onToggleMode = vi.fn();
    const onNavigateWords = vi.fn();
    const onNavigateHome = vi.fn();

    const html = renderToStaticMarkup(
      <StudyEmptyState
        mode="words"
        onPracticeAll={onPracticeAll}
        onToggleMode={onToggleMode}
        onNavigateWords={onNavigateWords}
        onNavigateHome={onNavigateHome}
      />
    );

    expect(html).toContain('Queue Complete');
    expect(html).toContain('All scheduled reviews for today are finished.');
    expect(html).toContain('Practice All Words');
    expect(html).toContain('Sentence Practice');
    expect(html).toContain('Browse Words');
    expect(html).toContain('Home');

    const tree = StudyEmptyState({
      mode: 'words',
      onPracticeAll,
      onToggleMode,
      onNavigateWords,
      onNavigateHome,
    });
    findElementByTestId(tree, 'btn-empty-practice-all')?.props.onClick();
    findElementByTestId(tree, 'btn-empty-toggle-mode')?.props.onClick();
    findElementByTestId(tree, 'btn-empty-browse-words')?.props.onClick();
    findElementByTestId(tree, 'btn-empty-home')?.props.onClick();

    expect(onPracticeAll).toHaveBeenCalledTimes(1);
    expect(onToggleMode).toHaveBeenCalledTimes(1);
    expect(onNavigateWords).toHaveBeenCalledTimes(1);
    expect(onNavigateHome).toHaveBeenCalledTimes(1);
  });

  it('renders calm Sentence Practice Complete heading and symmetric actions in sentences mode', () => {
    const html = renderToStaticMarkup(
      <StudyEmptyState
        mode="sentences"
        folderName="Academic"
        isFolderFiltered={true}
        onPracticeAll={vi.fn()}
        onToggleMode={vi.fn()}
        onNavigateWords={vi.fn()}
        onNavigateHome={vi.fn()}
      />
    );

    expect(html).toContain('Sentence Practice Complete');
    expect(html).not.toContain('Sentence Practice Complete!');
    expect(html).toContain('No sentence items due in &quot;Academic&quot; right now.');
    expect(html).toContain('Practice All Sentences');
    expect(html).toContain('Word Flashcards');
    expect(html).toContain('Browse Words');
    expect(html).toContain('Home');
  });

  it('gracefully falls back to primary actions when utility navigation callbacks are omitted', () => {
    const html = renderToStaticMarkup(
      <StudyEmptyState
        mode="sentences"
        description="No sentence practice cards due in this queue."
        onPracticeAll={vi.fn()}
        practiceAllLabel="Check Again"
        onToggleMode={vi.fn()}
      />
    );

    expect(html).toContain('Sentence Practice Complete');
    expect(html).toContain('Check Again');
    expect(html).toContain('Word Flashcards');
    expect(html).not.toContain('Browse Words');
    expect(html).not.toContain('Home');
  });
});
