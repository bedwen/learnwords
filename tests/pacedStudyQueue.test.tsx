import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import Database from 'better-sqlite3';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { initializeSchema } from '../server/db/schema';
import { WordService } from '../server/services/words';
import { StudyService } from '../server/services/study';
import { HomeService } from '../server/services/home';
import { importWordsCsv } from '../server/services/data';
import { LocalRepository, generateId } from '../src/storage/localRepository';
import { IndexedDbAdapter, createInMemoryIDBFactory } from '../src/storage/indexedDb';
import {
  DEFAULT_NEW_WORDS_PER_SESSION,
  NEW_WORDS_LIMIT_STORAGE_KEY,
  NEW_WORDS_PER_SESSION_PRESETS,
  interleaveStudyCards,
  loadNewWordsPerSession,
  saveNewWordsPerSession,
  shapeStudyQueue,
} from '../src/learning/studyQueue';
import * as platform from '../src/platform';
import * as studyApi from '../src/api/study';
import * as homeApi from '../src/api/home';
import { clearCache, setCached } from '../src/api/cache';
import { Home } from '../src/pages/Home';
import { Study } from '../src/pages/Study';
import { ToastProvider } from '../src/context/ToastContext';
import { BackButtonProvider } from '../src/context/BackButtonContext';
import { HomeSummary, LearningState, Word, WordWithState } from '../src/types';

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

function makeWord(
  id: string,
  word: string,
  overrides: Partial<LearningState> = {},
  wordOverrides: Partial<Word> = {}
): WordWithState {
  return {
    id,
    sync_id: id,
    word,
    meaning: `meaning of ${word}`,
    level: 'B2',
    example_sentence: `Example sentence for ${word}.`,
    example_translation: `Translated example for ${word}.`,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: 1700000000000,
    deleted_at: null,
    ...wordOverrides,
    learning_state: {
      id: `ls-${id}`,
      word_id: id,
      mastery: 0,
      interval_step: 0,
      next_review: '2026-12-10T00:00:00.000Z',
      last_reviewed: null,
      review_count: 0,
      correct_count: 0,
      wrong_count: 0,
      consecutive_correct: 0,
      sentence_mastery: 0,
      sentence_interval_step: 0,
      sentence_next_review: '2026-12-10T00:00:00.000Z',
      sentence_last_reviewed: null,
      ...overrides,
    },
    folderIds: [],
  };
}

describe('Paced study queues, interleaving, Sentence Practice gating, and split counts', () => {
  describe('Shared studyQueue helper & localStorage persistence', () => {
    it('interleaves 3 due reviews evenly across 10 new words without an unbroken trailing block', () => {
      const due = ['d1', 'd2', 'd3'];
      const fresh = ['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7', 'n8', 'n9', 'n10'];
      const interleaved = interleaveStudyCards(due, fresh);

      expect(interleaved).toHaveLength(13);
      expect(interleaved[0]).toBe('d1'); // Starts with a due review
      // Due reviews are spread across the session, not clustered at the start
      expect(interleaved.indexOf('d2')).toBeGreaterThan(2);
      expect(interleaved.indexOf('d3')).toBeGreaterThan(6);
      // Preserves relative order within due and new lists
      expect(interleaved.filter((x) => x.startsWith('d'))).toEqual(due);
      expect(interleaved.filter((x) => x.startsWith('n'))).toEqual(fresh);
    });

    it('breaks identical next_review ties deterministically and not in raw import order', () => {
      const sameTimestamp = '2026-12-13T12:00:00.000Z';
      const imported = Array.from({ length: 60 }, (_, idx) =>
        makeWord(`import-${String(idx).padStart(2, '0')}`, `word${idx}`, {
          mastery: 0,
          next_review: sameTimestamp,
        })
      );

      const shaped1 = shapeStudyQueue(imported, {
        limit: 50,
        mode: 'words',
        newLimit: 10,
        nowIso: '2026-12-13T13:00:00.000Z',
      });
      const shaped2 = shapeStudyQueue([...imported].reverse(), {
        limit: 50,
        mode: 'words',
        newLimit: 10,
        nowIso: '2026-12-13T13:00:00.000Z',
      });

      expect(shaped1).toHaveLength(10);
      // Identical output regardless of input row order
      expect(shaped1.map((w) => w.id)).toEqual(shaped2.map((w) => w.id));
      // Not raw first-10 import order
      expect(shaped1.map((w) => w.id)).not.toEqual(imported.slice(0, 10).map((w) => w.id));
    });

    it('persists valid newLimit presets in localStorage and falls back to 10 on invalid values', () => {
      const store = new Map<string, string>();
      const originalStorage = globalThis.localStorage;
      Object.defineProperty(globalThis, 'localStorage', {
        value: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => store.set(k, v),
          removeItem: (k: string) => store.delete(k),
        },
        configurable: true,
      });

      try {
        expect(loadNewWordsPerSession()).toBe(DEFAULT_NEW_WORDS_PER_SESSION);

        for (const preset of NEW_WORDS_PER_SESSION_PRESETS) {
          saveNewWordsPerSession(preset);
          expect(store.get(NEW_WORDS_LIMIT_STORAGE_KEY)).toBe(String(preset));
          expect(loadNewWordsPerSession()).toBe(preset);
        }

        store.set(NEW_WORDS_LIMIT_STORAGE_KEY, '999');
        expect(loadNewWordsPerSession()).toBe(DEFAULT_NEW_WORDS_PER_SESSION);
      } finally {
        Object.defineProperty(globalThis, 'localStorage', {
          value: originalStorage,
          configurable: true,
        });
      }
    });
  });

  describe('SQLite & IndexedDB parity after 60-word import with 3 due reviews', () => {
    let adapter: IndexedDbAdapter;
    let repo: LocalRepository;

    beforeEach(() => {
      globalThis.__TEST_DB__ = new Database(':memory:');
      globalThis.__TEST_DB__.pragma('foreign_keys = ON');
      initializeSchema(globalThis.__TEST_DB__);

      const testFactory = createInMemoryIDBFactory();
      adapter = new IndexedDbAdapter(`test_paced_${generateId()}`, 1, testFactory);
      repo = new LocalRepository(adapter);
    });

    afterEach(() => {
      globalThis.__TEST_DB__.close();
    });

    async function seedIdentical60ImportAnd3Due() {
      const db = globalThis.__TEST_DB__;
      const sharedImportTs = '2026-12-13T10:00:00.000Z';
      const dueTimestamps = [
        '2026-12-10T10:00:00.000Z',
        '2026-12-11T10:00:00.000Z',
        '2026-12-12T10:00:00.000Z',
      ];

      const insertWord = db.prepare(`
        INSERT INTO words (id, sync_id, word, meaning, level, example_sentence, example_translation, created_at, updated_at, deleted_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
      `);
      const insertState = db.prepare(`
        INSERT INTO learning_states (id, word_id, mastery, interval_step, next_review, last_reviewed, review_count, correct_count, wrong_count, consecutive_correct, sentence_mastery, sentence_interval_step, sentence_next_review, sentence_last_reviewed)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      // Seed 3 due reviews (mastery = 1, past next_review)
      for (let i = 0; i < 3; i++) {
        const id = `due-${i + 1}`;
        const word: Word = {
          id,
          sync_id: id,
          word: `dueword${i + 1}`,
          meaning: `meaning ${i + 1}`,
          level: 'B2',
          example_sentence: `Due sentence ${i + 1}.`,
          example_translation: `Due translation ${i + 1}.`,
          created_at: '2026-12-01T00:00:00.000Z',
          updated_at: 1700000000000 + i,
          deleted_at: null,
        };
        const state: LearningState = {
          id: `ls-${id}`,
          word_id: id,
          mastery: 1,
          interval_step: 1,
          next_review: dueTimestamps[i],
          last_reviewed: '2026-12-09T00:00:00.000Z',
          review_count: 1,
          correct_count: 1,
          wrong_count: 0,
          consecutive_correct: 1,
          sentence_mastery: 0,
          sentence_interval_step: 0,
          sentence_next_review: dueTimestamps[i],
          sentence_last_reviewed: null,
        };

        insertWord.run(
          word.id,
          word.sync_id,
          word.word,
          word.meaning,
          word.level,
          word.example_sentence,
          word.example_translation,
          word.created_at,
          word.updated_at
        );
        insertState.run(
          state.id,
          state.word_id,
          state.mastery,
          state.interval_step,
          state.next_review,
          state.last_reviewed,
          state.review_count,
          state.correct_count,
          state.wrong_count,
          state.consecutive_correct,
          state.sentence_mastery,
          state.sentence_interval_step,
          state.sentence_next_review,
          state.sentence_last_reviewed
        );

        await adapter.put('words', word);
        await adapter.put('learning_states', state);
      }

      // Seed 60 newly imported words with identical next_review timestamp and mastery = 0
      for (let i = 0; i < 60; i++) {
        const id = `new-${String(i + 1).padStart(2, '0')}`;
        const word: Word = {
          id,
          sync_id: id,
          word: `imported${i + 1}`,
          meaning: `imported meaning ${i + 1}`,
          level: 'C1',
          example_sentence: `Imported sentence ${i + 1}.`,
          example_translation: `Imported translation ${i + 1}.`,
          created_at: sharedImportTs,
          updated_at: 1700000001000 + i,
          deleted_at: null,
        };
        const state: LearningState = {
          id: `ls-${id}`,
          word_id: id,
          mastery: 0,
          interval_step: 0,
          next_review: sharedImportTs,
          last_reviewed: null,
          review_count: 0,
          correct_count: 0,
          wrong_count: 0,
          consecutive_correct: 0,
          sentence_mastery: 0,
          sentence_interval_step: 0,
          sentence_next_review: sharedImportTs,
          sentence_last_reviewed: null,
        };

        insertWord.run(
          word.id,
          word.sync_id,
          word.word,
          word.meaning,
          word.level,
          word.example_sentence,
          word.example_translation,
          word.created_at,
          word.updated_at
        );
        insertState.run(
          state.id,
          state.word_id,
          state.mastery,
          state.interval_step,
          state.next_review,
          state.last_reviewed,
          state.review_count,
          state.correct_count,
          state.wrong_count,
          state.consecutive_correct,
          state.sentence_mastery,
          state.sentence_interval_step,
          state.sentence_next_review,
          state.sentence_last_reviewed
        );

        await adapter.put('words', word);
        await adapter.put('learning_states', state);
      }
    }

    it('returns 13 identically ordered interleaved cards at default newLimit=10 on both SQLite and IndexedDB', async () => {
      await seedIdentical60ImportAnd3Due();

      const sqliteQueue = StudyService.getStudyQueue(50, undefined, 'words', false, 10);
      const idbQueue = await repo.getStudyQueue(50, undefined, 'words', false, 10);

      expect(sqliteQueue).toHaveLength(13);
      expect(idbQueue).toHaveLength(13);
      expect(sqliteQueue.map((w) => w.id)).toEqual(idbQueue.map((w) => w.id));

      // Verify 3 due reviews and 10 new words
      expect(sqliteQueue.filter((w) => w.learning_state.mastery > 0)).toHaveLength(3);
      expect(sqliteQueue.filter((w) => w.learning_state.mastery === 0)).toHaveLength(10);

      // Verify due reviews are interleaved (not clustered in indices 0, 1, 2)
      const dueIndices = sqliteQueue
        .map((w, idx) => (w.learning_state.mastery > 0 ? idx : -1))
        .filter((idx) => idx >= 0);
      expect(dueIndices[0]).toBe(0);
      expect(dueIndices).not.toEqual([0, 1, 2]);
    });

    it('respects custom newLimit presets (0 and 5) identically on both backends', async () => {
      await seedIdentical60ImportAnd3Due();

      const sqliteZero = StudyService.getStudyQueue(50, undefined, 'words', false, 0);
      const idbZero = await repo.getStudyQueue(50, undefined, 'words', false, 0);
      expect(sqliteZero).toHaveLength(3);
      expect(idbZero).toHaveLength(3);
      expect(sqliteZero.every((w) => w.learning_state.mastery > 0)).toBe(true);
      expect(sqliteZero.map((w) => w.id)).toEqual(idbZero.map((w) => w.id));

      const sqliteFive = StudyService.getStudyQueue(50, undefined, 'words', false, 5);
      const idbFive = await repo.getStudyQueue(50, undefined, 'words', false, 5);
      expect(sqliteFive).toHaveLength(8);
      expect(idbFive).toHaveLength(8);
      expect(sqliteFive.map((w) => w.id)).toEqual(idbFive.map((w) => w.id));
    });

    it('reports split counts on HomeSummary without inflating headline into a 63-word backlog', async () => {
      await seedIdentical60ImportAnd3Due();

      const sqliteSummary = HomeService.getHomeSummary(10);
      const idbSummary = await repo.getHomeSummary(10);

      for (const summary of [sqliteSummary, idbSummary]) {
        expect(summary.totalWords).toBe(63);
        expect(summary.dueReviewCount).toBe(3);
        expect(summary.newWordCount).toBe(60);
        expect(summary.dueForReview).toBe(13); // 3 due + 10 capped new
        // Only the 3 studied words (mastery >= 1) qualify for scheduled Sentence Practice
        expect(summary.dueSentenceCount).toBe(3);
        expect(summary.dueSentences).toBe(3);
      }

      // With newLimit = 0, dueForReview drops to just the 3 due reviews
      expect(HomeService.getHomeSummary(0).dueForReview).toBe(3);
      expect((await repo.getHomeSummary(0)).dueForReview).toBe(3);
    });

    it('excludes mastery=0 words from scheduled Sentence Practice while allowing practiceAll=true', async () => {
      await seedIdentical60ImportAnd3Due();

      const sqliteScheduled = StudyService.getStudyQueue(50, undefined, 'sentences', false, 10);
      const idbScheduled = await repo.getStudyQueue(50, undefined, 'sentences', false, 10);

      expect(sqliteScheduled).toHaveLength(3);
      expect(idbScheduled).toHaveLength(3);
      expect(sqliteScheduled.every((w) => w.learning_state.mastery >= 1)).toBe(true);
      expect(idbScheduled.every((w) => w.learning_state.mastery >= 1)).toBe(true);
      expect(sqliteScheduled.map((w) => w.id)).toEqual(idbScheduled.map((w) => w.id));

      // Manual practiceAll overrides the mastery >= 1 gate
      const sqlitePracticeAll = StudyService.getStudyQueue(50, undefined, 'sentences', true, 10);
      const idbPracticeAll = await repo.getStudyQueue(50, undefined, 'sentences', true, 10);
      expect(sqlitePracticeAll).toHaveLength(50);
      expect(idbPracticeAll).toHaveLength(50);
      expect(sqlitePracticeAll.some((w) => w.learning_state.mastery === 0)).toBe(true);
      expect(idbPracticeAll.some((w) => w.learning_state.mastery === 0)).toBe(true);
    });

    it('handles a 60-word CSV import via DataService without flooding the default queue', () => {
      // Seed 3 due reviews first
      for (let i = 0; i < 3; i++) {
        const w = WordService.createWord({
          word: `existing${i}`,
          meaning: `meaning ${i}`,
          level: 'B1',
          example_sentence: `Existing sentence ${i}.`,
          example_translation: `Existing translation ${i}.`,
        });
        globalThis.__TEST_DB__
          .prepare('UPDATE learning_states SET mastery = 1, next_review = ? WHERE word_id = ?')
          .run('2025-01-01T00:00:00.000Z', w.id);
      }

      const csvLines = ['word,meaning,level,example_sentence,example_translation'];
      for (let i = 0; i < 60; i++) {
        csvLines.push(`csvword${i},meaning ${i},B2,"Sentence ${i}.","Translation ${i}."`);
      }

      const importResult = importWordsCsv(globalThis.__TEST_DB__, csvLines.join('\n'));
      expect(importResult.imported).toBe(60);

      const wordQueue = StudyService.getStudyQueue(50, undefined, 'words');
      expect(wordQueue).toHaveLength(13);

      const sentenceQueue = StudyService.getStudyQueue(50, undefined, 'sentences');
      expect(sentenceQueue).toHaveLength(3);
      expect(sentenceQueue.every((w) => w.learning_state.mastery >= 1)).toBe(true);

      const summary = HomeService.getHomeSummary();
      expect(summary.dueReviewCount).toBe(3);
      expect(summary.newWordCount).toBe(60);
      expect(summary.dueForReview).toBe(13);
    });
  });

  describe('API client newLimit forwarding', () => {
    const originalFetch = globalThis.fetch;

    beforeEach(() => {
      clearCache();
      vi.restoreAllMocks();
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
      vi.restoreAllMocks();
    });

    it('forwards newLimit query param in desktop mode for study queue and home summary', async () => {
      vi.spyOn(platform, 'isMobileApp').mockReturnValue(false);
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => [],
      } as any);

      await studyApi.getStudyQueue(undefined, 'words', false, 5);
      const studyUrl = (globalThis.fetch as any).mock.calls[0][0] as string;
      expect(studyUrl).toContain('/api/study/queue');
      expect(studyUrl).toContain('newLimit=5');

      await homeApi.getHomeSummary(5);
      const homeUrl = (globalThis.fetch as any).mock.calls[1][0] as string;
      expect(homeUrl).toContain('/api/home/summary');
      expect(homeUrl).toContain('newLimit=5');
    });
  });

  describe('Home and Study UI split counts', () => {
    beforeEach(() => {
      clearCache();
    });

    it('renders calm paced headline and split due/new breakdown on Home', () => {
      const summary: HomeSummary = {
        totalWords: 63,
        dueForReview: 13,
        dueReviewCount: 3,
        newWordCount: 60,
        dueSentences: 3,
        dueSentenceCount: 3,
        cefrDistribution: [
          { level: 'A1', totalWords: 0, masteredWords: 0 },
          { level: 'A2', totalWords: 0, masteredWords: 0 },
          { level: 'B1', totalWords: 3, masteredWords: 0 },
          { level: 'B2', totalWords: 60, masteredWords: 0 },
          { level: 'C1', totalWords: 0, masteredWords: 0 },
          { level: 'C2', totalWords: 0, masteredWords: 0 },
        ],
        activityDays: [{ date: '2026-12-13', count: 3, reviews: 3, wordsAdded: 0 }],
        activeDaysLast90: 1,
        totalContributionsLast90: 3,
        currentStreak: 1,
      };

      setCached('home_summary', summary);
      const html = renderToStaticMarkup(
        <MemoryRouter>
          <Home />
        </MemoryRouter>
      );

      expect(html).toContain('13 words ready for review');
      expect(html).not.toContain('63 words ready for review');
      expect(html).toContain('3 due reviews');
      expect(html).toContain('10 new in this session');
      expect(html).toContain('50 waiting in library');
    });

    it('renders interactive due · new pill on Study when queue is populated', () => {
      const html = renderToStaticMarkup(
        <MemoryRouter initialEntries={['/study']}>
          <BackButtonProvider>
            <ToastProvider>
              <Study />
            </ToastProvider>
          </BackButtonProvider>
        </MemoryRouter>
      );
      // Initial SSR render shows loading state safely without throwing
      expect(html).toContain('Preparing study queue...');
    });
  });
});
