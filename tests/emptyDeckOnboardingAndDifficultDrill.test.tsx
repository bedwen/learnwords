import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import Database from 'better-sqlite3';
import { initializeSchema } from '../server/db/schema';
import { WordService } from '../server/services/words';
import { StudyService } from '../server/services/study';
import { HomeService } from '../server/services/home';
import { LocalRepository, generateId, localRepository } from '../src/storage/localRepository';
import { IndexedDbAdapter, createInMemoryIDBFactory } from '../src/storage/indexedDb';
import {
  isDifficultLearningState,
  compareDifficultWords,
} from '../src/learning/difficultWords';
import * as platform from '../src/platform';
import * as studyApi from '../src/api/study';
import { setCached, clearCache } from '../src/api/cache';
import { Home } from '../src/pages/Home';
import { Statistics } from '../src/pages/Statistics';
import { StudyEmptyState } from '../src/components/study/StudyEmptyState';
import { DetailedStats, HomeSummary, LearningState, WordWithState } from '../src/types';

vi.mock('../server/db', () => ({
  getDatabase: () => globalThis.__TEST_DB__,
}));
vi.mock('../server/db/connection', () => ({
  getDatabase: () => globalThis.__TEST_DB__,
  createTestDatabase: vi.fn(),
  closeDatabase: vi.fn(),
}));

declare global {
  var __TEST_DB__: Database.Database;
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

function makeHomeSummary(overrides: Partial<HomeSummary> = {}): HomeSummary {
  return {
    totalWords: 0,
    dueForReview: 0,
    dueSentences: 0,
    cefrDistribution: [
      { level: 'A1', totalWords: 0, masteredWords: 0 },
      { level: 'A2', totalWords: 0, masteredWords: 0 },
      { level: 'B1', totalWords: 0, masteredWords: 0 },
      { level: 'B2', totalWords: 0, masteredWords: 0 },
      { level: 'C1', totalWords: 0, masteredWords: 0 },
      { level: 'C2', totalWords: 0, masteredWords: 0 },
    ],
    activityDays: [],
    activeDaysLast90: 0,
    totalContributionsLast90: 0,
    currentStreak: 0,
    ...overrides,
  };
}

function makeDetailedStats(overrides: Partial<DetailedStats> = {}): DetailedStats {
  return {
    totalWords: 0,
    cefrDistribution: [],
    masteryDistribution: [],
    totalReviews: 0,
    totalCorrect: 0,
    totalWrong: 0,
    accuracy: 0,
    difficultWords: [],
    recentReviews: [],
    ...overrides,
  };
}

describe('Shared state-gated difficult-word helper', () => {
  it('excludes mastered words and words with 3+ consecutive correct recalls', () => {
    // 6 early again + 5 good -> mastery 4, consecutive_correct 5 -> excluded
    expect(
      isDifficultLearningState({
        mastery: 4,
        consecutive_correct: 5,
        wrong_count: 6,
        correct_count: 5,
        review_count: 11,
      })
    ).toBe(false);

    // Recovered word with 3 consecutive correct -> excluded
    expect(
      isDifficultLearningState({
        mastery: 2,
        consecutive_correct: 3,
        wrong_count: 5,
        correct_count: 3,
        review_count: 8,
      })
    ).toBe(false);

    // Mastered word even if consecutive_correct < 3 -> excluded
    expect(
      isDifficultLearningState({
        mastery: 4,
        consecutive_correct: 2,
        wrong_count: 5,
        correct_count: 4,
        review_count: 9,
      })
    ).toBe(false);

    // Fewer than 3 reviews -> excluded
    expect(
      isDifficultLearningState({
        mastery: 1,
        consecutive_correct: 0,
        wrong_count: 2,
        correct_count: 0,
        review_count: 2,
      })
    ).toBe(false);

    // Active unmastered difficult word -> included
    expect(
      isDifficultLearningState({
        mastery: 1,
        consecutive_correct: 1,
        wrong_count: 4,
        correct_count: 2,
        review_count: 6,
      })
    ).toBe(true);
  });

  it('orders difficult words by failure ratio descending', () => {
    const makeCandidate = (id: string, wrong: number, correct: number): WordWithState => ({
      id,
      word: id,
      meaning: 'm',
      level: 'B2',
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: 1,
      sync_id: id,
      deleted_at: null,
      learning_state: {
        id: `ls-${id}`,
        word_id: id,
        mastery: 1,
        interval_step: 0,
        next_review: '2026-12-20T00:00:00.000Z',
        review_count: wrong + correct,
        correct_count: correct,
        wrong_count: wrong,
        consecutive_correct: 0,
      },
    });

    const a = makeCandidate('low', 3, 2); // 0.6
    const b = makeCandidate('high', 4, 1); // 0.8
    expect([a, b].sort(compareDifficultWords).map((w) => w.id)).toEqual(['high', 'low']);
  });
});

describe('SQLite and IndexedDB parity for state-gated difficult words & focus=difficult queue', () => {
  let adapter: IndexedDbAdapter;
  let repo: LocalRepository;

  beforeEach(() => {
    globalThis.__TEST_DB__ = new Database(':memory:');
    globalThis.__TEST_DB__.pragma('foreign_keys = ON');
    initializeSchema(globalThis.__TEST_DB__);

    const testFactory = createInMemoryIDBFactory();
    adapter = new IndexedDbAdapter(`test_parity_${generateId()}`, 1, testFactory);
    repo = new LocalRepository(adapter);
  });

  afterEach(() => {
    globalThis.__TEST_DB__.close();
  });

  it('excludes mastered (6 again + 5 good) and recently recovered (3 consecutive correct) words and returns identical difficult queues', async () => {
    const futureReview = new Date(Date.now() + 14 * 86400000).toISOString();

    const fixtures: Array<{
      word: string;
      state: Partial<LearningState>;
      deleted?: boolean;
    }> = [
      // 1. 6 early again + 5 good -> mastery 4, consecutive_correct 5 -> MUST BE EXCLUDED
      {
        word: 'mastered-recovered',
        state: {
          mastery: 4,
          interval_step: 4,
          next_review: futureReview,
          review_count: 11,
          correct_count: 5,
          wrong_count: 6,
          consecutive_correct: 5,
        },
      },
      // 2. Recently recovered (3 consecutive correct, mastery 2) -> MUST BE EXCLUDED
      {
        word: 'streak-recovered',
        state: {
          mastery: 2,
          interval_step: 2,
          next_review: futureReview,
          review_count: 8,
          correct_count: 3,
          wrong_count: 5,
          consecutive_correct: 3,
        },
      },
      // 3. Active difficult word (not due yet, highest failure ratio 4/5 = 0.8) -> MUST BE INCLUDED #1
      {
        word: 'ubiquitous',
        state: {
          mastery: 1,
          interval_step: 1,
          next_review: futureReview,
          review_count: 5,
          correct_count: 1,
          wrong_count: 4,
          consecutive_correct: 0,
        },
      },
      // 4. Active difficult word (ratio 4/6 = 0.67) -> MUST BE INCLUDED #2
      {
        word: 'equivocal',
        state: {
          mastery: 1,
          interval_step: 1,
          next_review: futureReview,
          review_count: 6,
          correct_count: 2,
          wrong_count: 4,
          consecutive_correct: 2,
        },
      },
      // 5. Soft-deleted difficult word -> MUST BE EXCLUDED
      {
        word: 'deleted-difficult',
        state: {
          mastery: 1,
          interval_step: 0,
          next_review: futureReview,
          review_count: 5,
          correct_count: 0,
          wrong_count: 5,
          consecutive_correct: 0,
        },
        deleted: true,
      },
    ];

    // Seed identical fixtures in SQLite and IndexedDB
    for (const f of fixtures) {
      const sqliteWord = WordService.createWord({
        word: f.word,
        meaning: `meaning of ${f.word}`,
        level: 'C1',
      });
      globalThis.__TEST_DB__
        .prepare(
          `UPDATE learning_states
           SET mastery = ?, interval_step = ?, next_review = ?, review_count = ?, correct_count = ?, wrong_count = ?, consecutive_correct = ?
           WHERE word_id = ?`
        )
        .run(
          f.state.mastery,
          f.state.interval_step,
          f.state.next_review,
          f.state.review_count,
          f.state.correct_count,
          f.state.wrong_count,
          f.state.consecutive_correct,
          sqliteWord.id
        );
      if (f.deleted) {
        WordService.deleteWord(sqliteWord.id);
      }

      const idbWord = await repo.createWord({
        word: f.word,
        meaning: `meaning of ${f.word}`,
        level: 'C1',
      });
      await adapter.put<LearningState>('learning_states', {
        ...idbWord.learning_state,
        ...f.state,
      });
      if (f.deleted) {
        await repo.deleteWord(idbWord.id);
      }
    }

    const sqliteStats = HomeService.getDetailedStats();
    const idbStats = await repo.getDetailedStats();

    expect(sqliteStats.difficultWords.map((w) => w.word)).toEqual(['ubiquitous', 'equivocal']);
    expect(idbStats.difficultWords.map((w) => w.word)).toEqual(['ubiquitous', 'equivocal']);

    // Verify scheduled queue is empty (all next_review in future), while focus='difficult' returns both
    expect(StudyService.getStudyQueue(50, undefined, 'words', false)).toHaveLength(0);
    expect(await repo.getStudyQueue(50, undefined, 'words', false)).toHaveLength(0);

    const sqliteDifficultQueue = StudyService.getStudyQueue(
      50,
      undefined,
      'words',
      false,
      'difficult'
    );
    const idbDifficultQueue = await repo.getStudyQueue(50, undefined, 'words', false, 'difficult');

    expect(sqliteDifficultQueue.map((w) => w.word)).toEqual(['ubiquitous', 'equivocal']);
    expect(idbDifficultQueue.map((w) => w.word)).toEqual(['ubiquitous', 'equivocal']);
  });
});

describe('Dual-mode study API focus=difficult forwarding', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearCache();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('forwards focus=difficult as query param on desktop HTTP and bypasses scheduled queue cache', async () => {
    vi.spyOn(platform, 'isMobileApp').mockReturnValue(false);
    setCached('study_queue_all_words', []);

    const mockQueue = [{ id: 'w-diff', word: 'ubiquitous' }];
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockQueue,
    } as any);

    const result = await studyApi.getStudyQueue(undefined, 'words', false, 'difficult');
    expect(result).toEqual(mockQueue);
    const calledUrl = (globalThis.fetch as any).mock.calls[0][0] as string;
    expect(calledUrl).toContain('/api/study/queue');
    expect(calledUrl).toContain('focus=difficult');
  });

  it('forwards focus=difficult to localRepository.getStudyQueue on mobile', async () => {
    vi.spyOn(platform, 'isMobileApp').mockReturnValue(true);
    const repoSpy = vi
      .spyOn(localRepository, 'getStudyQueue')
      .mockResolvedValue([{ id: 'w-diff' }] as any);

    const result = await studyApi.getStudyQueue(undefined, 'words', false, 'difficult');
    expect(result).toEqual([{ id: 'w-diff' }]);
    expect(repoSpy).toHaveBeenCalledWith(50, undefined, 'words', false, 'difficult');
  });
});

describe('Empty-deck onboarding & Statistics UI states', () => {
  beforeEach(() => {
    clearCache();
  });

  it('renders calm onboarding desk on Home when totalWords === 0', () => {
    setCached('home_summary', makeHomeSummary({ totalWords: 0, dueForReview: 0, dueSentences: 0 }));
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <Home />
      </MemoryRouter>
    );

    expect(html).toContain('Start building your vocabulary');
    expect(html).toContain('Add First Word');
    expect(html).toContain('Import Data');
    expect(html).toContain('No words yet');
    expect(html).toContain('Builds after reviews');
    expect(html).toContain('—');
    expect(html).not.toContain('Your review queue is clear');
    expect(html).not.toContain('Practice Vocabulary');
  });

  it('renders empty-deck onboarding state on StudyEmptyState without Queue Complete or Practice All Words', () => {
    const onNavigateWords = vi.fn();
    const onNavigateData = vi.fn();
    const onNavigateHome = vi.fn();

    const html = renderToStaticMarkup(
      <StudyEmptyState
        mode="words"
        isEmptyDeck={true}
        onNavigateWords={onNavigateWords}
        onNavigateData={onNavigateData}
        onNavigateHome={onNavigateHome}
      />
    );

    expect(html).toContain('No words to study yet');
    expect(html).toContain('Add First Word');
    expect(html).toContain('Import Data');
    expect(html).toContain('Home');
    expect(html).not.toContain('Queue Complete');
    expect(html).not.toContain('Practice All Words');

    const tree = StudyEmptyState({
      mode: 'words',
      isEmptyDeck: true,
      onNavigateWords,
      onNavigateData,
      onNavigateHome,
    });
    findElementByTestId(tree, 'btn-empty-add-word')?.props.onClick();
    findElementByTestId(tree, 'btn-empty-import-data')?.props.onClick();
    findElementByTestId(tree, 'btn-empty-home')?.props.onClick();

    expect(onNavigateWords).toHaveBeenCalledTimes(1);
    expect(onNavigateData).toHaveBeenCalledTimes(1);
    expect(onNavigateHome).toHaveBeenCalledTimes(1);
  });

  it('renders neutral unmeasured states on Statistics when totalReviews === 0', () => {
    setCached('detailed_stats', makeDetailedStats({ totalWords: 0, totalReviews: 0, accuracy: 0 }));
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <Statistics />
      </MemoryRouter>
    );

    expect(html).toContain('—');
    expect(html).toContain('No reviews yet');
    expect(html).toContain('No review history yet');
    expect(html).not.toContain('All steady');
    expect(html).not.toContain('btn-practice-difficult');
    expect(html).not.toContain('0 recalled');
  });

  it('renders Practice Difficult CTA in Words Needing Practice header when difficultWords exist', () => {
    setCached(
      'detailed_stats',
      makeDetailedStats({
        totalWords: 10,
        totalReviews: 12,
        totalCorrect: 8,
        totalWrong: 4,
        accuracy: 67,
        difficultWords: [
          {
            id: 'w-1',
            word: 'ubiquitous',
            meaning: 'present everywhere',
            level: 'C1',
            created_at: '2026-12-01T00:00:00.000Z',
            updated_at: 1700000000000,
            sync_id: 'sync-w-1',
            deleted_at: null,
            learning_state: {
              id: 'ls-1',
              word_id: 'w-1',
              mastery: 1,
              interval_step: 1,
              next_review: '2026-12-20T00:00:00.000Z',
              review_count: 5,
              correct_count: 1,
              wrong_count: 4,
              consecutive_correct: 0,
            },
          },
        ],
      })
    );
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <Statistics />
      </MemoryRouter>
    );

    expect(html).toContain('data-testid="btn-practice-difficult"');
    expect(html).toContain('Practice Difficult');
    expect(html).toContain('h-11 min-w-[44px]');
  });
});
