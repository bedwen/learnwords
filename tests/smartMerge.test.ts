import { describe, it, expect, beforeEach, vi } from 'vitest';
import { performance } from 'node:perf_hooks';
import {
  mergeWords,
  mergeFolders,
  mergeReviews,
  harmonizeWordLearningState,
  executeSmartMerge,
  normalizeTimestamp,
} from '../src/storage/smartMerge';
import { LearningEngine } from '../src/learning/learningEngine';
import {
  LocalRepository,
  generateId,
} from '../src/storage/localRepository';
import {
  IndexedDbAdapter,
  createInMemoryIDBFactory,
} from '../src/storage/indexedDb';
import {
  Word,
  Folder,
  LearningState,
  LocalReviewHistoryRecord,
  ReviewRating,
  SyncBundle,
} from '../src/types';

describe('Smart Merge Engine (Pure Functions)', () => {
  describe('mergeWords (Last-Write-Wins & Soft Delete)', () => {
    it('inserts unseen incoming words', () => {
      const localWords: Word[] = [
        {
          id: 'w1',
          sync_id: 'sync-w1',
          word: 'resilient',
          meaning: 'able to recover quickly',
          level: 'B2',
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: 1000,
          deleted_at: null,
        },
      ];

      const incomingWords: Word[] = [
        {
          id: 'w2-remote',
          sync_id: 'sync-w2',
          word: 'ephemeral',
          meaning: 'lasting a very short time',
          level: 'C1',
          created_at: '2026-01-02T00:00:00.000Z',
          updated_at: 2000,
          deleted_at: null,
        },
      ];

      const result = mergeWords(localWords, incomingWords);
      expect(result.added).toBe(1);
      expect(result.updated).toBe(0);
      expect(result.deleted).toBe(0);
      expect(result.merged).toHaveLength(2);
      expect(result.merged.find((w) => w.sync_id === 'sync-w2')).toBeDefined();
    });

    it('LWW: newer incoming word overwrites local word', () => {
      const localWords: Word[] = [
        {
          id: 'w1',
          sync_id: 'sync-w1',
          word: 'ubiquitous',
          meaning: 'present everywhere',
          level: 'B2',
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: 1000,
          deleted_at: null,
        },
      ];

      const incomingWords: Word[] = [
        {
          id: 'w1-remote',
          sync_id: 'sync-w1',
          word: 'ubiquitous',
          meaning: 'present, appearing, or found everywhere (updated)',
          level: 'C1',
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: 2000, // Newer!
          deleted_at: null,
        },
      ];

      const result = mergeWords(localWords, incomingWords);
      expect(result.added).toBe(0);
      expect(result.updated).toBe(1);
      expect(result.deleted).toBe(0);
      expect(result.merged).toHaveLength(1);

      const merged = result.merged[0];
      expect(merged.id).toBe('w1'); // Local ID preserved
      expect(merged.meaning).toBe('present, appearing, or found everywhere (updated)');
      expect(merged.level).toBe('C1');
      expect(merged.updated_at).toBe(2000);
    });

    it('LWW: older incoming word is ignored', () => {
      const localWords: Word[] = [
        {
          id: 'w1',
          sync_id: 'sync-w1',
          word: 'lucid',
          meaning: 'expressed clearly',
          level: 'B2',
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: 5000, // Newer local
          deleted_at: null,
        },
      ];

      const incomingWords: Word[] = [
        {
          id: 'w1-remote',
          sync_id: 'sync-w1',
          word: 'lucid',
          meaning: 'old meaning',
          level: 'B1',
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: 3000, // Older remote
          deleted_at: null,
        },
      ];

      const result = mergeWords(localWords, incomingWords);
      expect(result.added).toBe(0);
      expect(result.updated).toBe(0);
      expect(result.deleted).toBe(0);
      expect(result.merged[0].meaning).toBe('expressed clearly');
      expect(result.merged[0].updated_at).toBe(5000);
    });

    it('propagates soft-deletion when remote deleted_at is newer', () => {
      const localWords: Word[] = [
        {
          id: 'w1',
          sync_id: 'sync-w1',
          word: 'obsolete',
          meaning: 'no longer produced or used',
          level: 'C1',
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: 1000,
          deleted_at: null,
        },
      ];

      const incomingWords: Word[] = [
        {
          id: 'w1-remote',
          sync_id: 'sync-w1',
          word: 'obsolete',
          meaning: 'no longer produced or used',
          level: 'C1',
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: 3000,
          deleted_at: 3000, // Deleted remotely
        },
      ];

      const result = mergeWords(localWords, incomingWords);
      expect(result.deleted).toBe(1);
      expect(result.updated).toBe(0);
      expect(result.merged[0].deleted_at).toBe(3000);
    });

    it('matches by word text as fallback when sync_id is absent on legacy records', () => {
      const localWords: Word[] = [
        {
          id: 'w1',
          sync_id: 'sync-local-1',
          word: 'Pragmatic',
          meaning: 'practical',
          level: 'B2',
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: 1000,
          deleted_at: null,
        },
      ];

      const incomingWords: Word[] = [
        {
          id: 'w-legacy',
          sync_id: '', // Empty sync_id
          word: 'pragmatic',
          meaning: 'dealing with things sensibly and realistically',
          level: 'C1',
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: 2000,
          deleted_at: null,
        },
      ];

      const result = mergeWords(localWords, incomingWords);
      expect(result.added).toBe(0);
      expect(result.updated).toBe(1);
      expect(result.merged).toHaveLength(1);
      expect(result.merged[0].meaning).toBe('dealing with things sensibly and realistically');
    });
  });

  describe('mergeFolders (Last-Write-Wins & Soft Delete)', () => {
    it('merges new folders and applies LWW', () => {
      const localFolders: Folder[] = [
        {
          id: 'f1',
          sync_id: 'sync-f1',
          name: 'Academic',
          color: '#3b82f6',
          wordCount: 5,
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: 1000,
          deleted_at: null,
        },
      ];

      const incomingFolders: Folder[] = [
        {
          id: 'f1-remote',
          sync_id: 'sync-f1',
          name: 'Academic Vocab',
          color: '#6366f1',
          wordCount: 0,
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: 2000, // Newer
          deleted_at: null,
        },
        {
          id: 'f2-remote',
          sync_id: 'sync-f2',
          name: 'Idioms',
          color: '#10b981',
          wordCount: 0,
          created_at: '2026-01-02T00:00:00.000Z',
          updated_at: 1500,
          deleted_at: null,
        },
      ];

      const result = mergeFolders(localFolders, incomingFolders);
      expect(result.added).toBe(1);
      expect(result.updated).toBe(1);
      expect(result.merged).toHaveLength(2);

      const f1 = result.merged.find((f) => f.sync_id === 'sync-f1')!;
      expect(f1.name).toBe('Academic Vocab');
      expect(f1.color).toBe('#6366f1');
    });

    it('propagates folder soft-deletion', () => {
      const localFolders: Folder[] = [
        {
          id: 'f1',
          sync_id: 'sync-f1',
          name: 'Old Folder',
          color: '#ef4444',
          wordCount: 0,
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: 1000,
          deleted_at: null,
        },
      ];

      const incomingFolders: Folder[] = [
        {
          id: 'f1-remote',
          sync_id: 'sync-f1',
          name: 'Old Folder',
          color: '#ef4444',
          wordCount: 0,
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: 2000,
          deleted_at: 2000,
        },
      ];

      const result = mergeFolders(localFolders, incomingFolders);
      expect(result.deleted).toBe(1);
      expect(result.merged[0].deleted_at).toBe(2000);
    });
  });

  describe('mergeReviews (Lossless Deduplicated Union)', () => {
    it('losslessly combines reviews across nodes with deduplication by sync_id', () => {
      const localReviews: LocalReviewHistoryRecord[] = [
        {
          id: 'r1',
          sync_id: 'sync-r1',
          word_id: 'w1',
          rating: 'good',
          mastery_before: 0,
          mastery_after: 1,
          interval_step_before: 0,
          interval_step_after: 1,
          reviewed_at: '2026-01-01T10:00:00.000Z',
        },
        {
          id: 'r2',
          sync_id: 'sync-r2',
          word_id: 'w1',
          rating: 'easy',
          mastery_before: 1,
          mastery_after: 2,
          interval_step_before: 1,
          interval_step_after: 3,
          reviewed_at: '2026-01-04T10:00:00.000Z',
        },
      ];

      const incomingReviews: LocalReviewHistoryRecord[] = [
        // Duplicate review from sync
        {
          id: 'r1-dup',
          sync_id: 'sync-r1',
          word_id: 'w1',
          rating: 'good',
          mastery_before: 0,
          mastery_after: 1,
          interval_step_before: 0,
          interval_step_after: 1,
          reviewed_at: '2026-01-01T10:00:00.000Z',
        },
        // New review done on mobile node
        {
          id: 'r3-mobile',
          sync_id: 'sync-r3-mobile',
          word_id: 'w1',
          rating: 'good',
          mastery_before: 2,
          mastery_after: 3,
          interval_step_before: 3,
          interval_step_after: 4,
          reviewed_at: '2026-01-18T10:00:00.000Z',
        },
      ];

      const result = mergeReviews(localReviews, incomingReviews);
      expect(result.added).toBe(1);
      expect(result.merged).toHaveLength(3);
      expect(result.merged.map((r) => r.sync_id)).toEqual(['sync-r1', 'sync-r2', 'sync-r3-mobile']);
      expect(result.affectedWordIds).toEqual(new Set(['w1']));
    });

    it('returns empty affectedWordIds when all incoming reviews are duplicates', () => {
      const localReviews: LocalReviewHistoryRecord[] = [
        {
          id: 'r1',
          sync_id: 'sync-r1',
          word_id: 'w1',
          rating: 'good',
          mastery_before: 0,
          mastery_after: 1,
          interval_step_before: 0,
          interval_step_after: 1,
          reviewed_at: '2026-01-01T10:00:00.000Z',
        },
      ];

      const result = mergeReviews(localReviews, [
        { ...localReviews[0], id: 'r1-copy' },
      ]);
      expect(result.added).toBe(0);
      expect(result.affectedWordIds.size).toBe(0);
    });
  });

  describe('harmonizeWordLearningState (Deterministic Event Sourcing)', () => {
    it('correctly calculates unified learning state from merged review logs', () => {
      const word: Word = {
        id: 'w1',
        sync_id: 'sync-w1',
        word: 'tenacious',
        meaning: 'persistent',
        level: 'C1',
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: 1000,
        deleted_at: null,
      };

      const reviews: LocalReviewHistoryRecord[] = [
        {
          id: 'r1',
          sync_id: 'sync-r1',
          word_id: 'w1',
          rating: 'good', // Step 0 -> Step 1 (3 days)
          mastery_before: 0,
          mastery_after: 1,
          interval_step_before: 0,
          interval_step_after: 1,
          reviewed_at: '2026-01-01T10:00:00.000Z',
        },
        {
          id: 'r2',
          sync_id: 'sync-r2',
          word_id: 'w1',
          rating: 'good', // Step 1 -> Step 2 (7 days)
          mastery_before: 1,
          mastery_after: 2,
          interval_step_before: 1,
          interval_step_after: 2,
          reviewed_at: '2026-01-04T10:00:00.000Z',
        },
        {
          id: 'r3',
          sync_id: 'sync-r3',
          word_id: 'w1',
          rating: 'good', // Step 2 -> Step 3 (14 days)
          mastery_before: 2,
          mastery_after: 3,
          interval_step_before: 2,
          interval_step_after: 3,
          reviewed_at: '2026-01-11T10:00:00.000Z',
        },
      ];

      const state = harmonizeWordLearningState(word, undefined, reviews);
      expect(state.review_count).toBe(3);
      expect(state.correct_count).toBe(3);
      expect(state.wrong_count).toBe(0);
      expect(state.consecutive_correct).toBe(3);
      expect(state.interval_step).toBe(3);
      expect(state.mastery).toBe(3);
      expect(state.last_reviewed).toBe('2026-01-11T10:00:00.000Z');
    });

    it('matches step-by-step processReview bit-for-bit across 100 randomized review histories (including out-of-order timestamps)', () => {
      const ratings: ReviewRating[] = ['again', 'hard', 'good', 'easy'];
      let seed = 987654321;
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 0x100000000;
      };

      for (let trial = 0; trial < 100; trial++) {
        const word: Word = {
          id: `w-prop-${trial}`,
          sync_id: `sync-w-prop-${trial}`,
          word: `word_${trial}`,
          meaning: 'test',
          level: 'B2',
          created_at: '2025-01-01T00:00:00.000Z',
          updated_at: 1000,
          deleted_at: null,
        };

        const existingState: LearningState | undefined =
          trial % 2 === 0
            ? {
                id: `ls-${trial}`,
                word_id: word.id,
                mastery: 0,
                interval_step: 0,
                next_review: word.created_at,
                last_reviewed: null,
                review_count: 0,
                correct_count: 0,
                wrong_count: 0,
                consecutive_correct: 0,
                sentence_mastery: 2,
                sentence_interval_step: 3,
                sentence_next_review: '2026-03-01T00:00:00.000Z',
                sentence_last_reviewed: '2026-02-15T00:00:00.000Z',
              }
            : undefined;

        const len = 1 + Math.floor(rand() * 50);
        const reviews: LocalReviewHistoryRecord[] = [];
        let tsMs = Date.UTC(2025, 0, 1, 9, 0, 0);

        for (let i = 0; i < len; i++) {
          const sameDay = rand() < 0.3;
          tsMs += sameDay
            ? Math.floor(rand() * 3600_000) + 1000
            : (1 + Math.floor(rand() * 4)) * 86400_000;
          const r = rand();
          const rating: ReviewRating =
            trial % 3 === 0
              ? r < 0.15
                ? 'again'
                : r < 0.25
                  ? 'hard'
                  : r < 0.7
                    ? 'good'
                    : 'easy'
              : ratings[Math.floor(r * ratings.length)];

          reviews.push({
            id: `rev-${trial}-${i}`,
            sync_id: `sync-rev-${trial}-${i}`,
            word_id: word.id,
            rating,
            mastery_before: 0,
            mastery_after: 1,
            interval_step_before: 0,
            interval_step_after: 1,
            reviewed_at: new Date(tsMs).toISOString(),
          });
        }

        // Shuffle every odd trial to exercise out-of-order sorting path
        if (trial % 2 === 1) {
          for (let i = reviews.length - 1; i > 0; i--) {
            const j = Math.floor(rand() * (i + 1));
            [reviews[i], reviews[j]] = [reviews[j], reviews[i]];
          }
        }

        // Reference step-by-step processReview loop
        const sortedRef = [...reviews].sort((a, b) => a.reviewed_at.localeCompare(b.reviewed_at));
        let expected: LearningState = {
          id: existingState?.id || 'placeholder-id',
          word_id: word.id,
          mastery: 0,
          interval_step: 0,
          next_review: word.created_at || sortedRef[0].reviewed_at,
          last_reviewed: null,
          review_count: 0,
          correct_count: 0,
          wrong_count: 0,
          consecutive_correct: 0,
          sentence_mastery: existingState?.sentence_mastery ?? 0,
          sentence_interval_step: existingState?.sentence_interval_step ?? 0,
          sentence_next_review:
            existingState?.sentence_next_review ?? (word.created_at || sortedRef[0].reviewed_at),
          sentence_last_reviewed: existingState?.sentence_last_reviewed ?? null,
        };
        const prior: { rating: ReviewRating; reviewed_at: string }[] = [];
        for (const rev of sortedRef) {
          const res = LearningEngine.processReview(expected, prior, rev.rating, rev.reviewed_at);
          const isCorrect = rev.rating !== 'again';
          expected = {
            ...expected,
            mastery: res.mastery,
            interval_step: res.interval_step,
            next_review: res.next_review,
            last_reviewed: rev.reviewed_at,
            review_count: expected.review_count + 1,
            correct_count: expected.correct_count + (isCorrect ? 1 : 0),
            wrong_count: expected.wrong_count + (isCorrect ? 0 : 1),
            consecutive_correct: isCorrect ? expected.consecutive_correct + 1 : 0,
          };
          prior.push({ rating: rev.rating, reviewed_at: rev.reviewed_at });
        }

        const actual = harmonizeWordLearningState(word, existingState, reviews);
        if (!existingState) {
          expected.id = actual.id;
        }
        expect(actual).toEqual(expected);
      }
    });

    it('produces identical correct_count, wrong_count, and consecutive_correct as LearningEngine.replayHistory for Hard ratings', () => {
      const word: Word = {
        id: 'w-hard-eq',
        sync_id: 'sync-w-hard-eq',
        word: 'ephemeral',
        meaning: 'short-lived',
        level: 'C1',
        created_at: '2025-01-01T00:00:00.000Z',
        updated_at: 1000,
        deleted_at: null,
      };
      const reviews: LocalReviewHistoryRecord[] = [
        {
          id: 'r1',
          sync_id: 's1',
          word_id: word.id,
          rating: 'again',
          mode: 'words',
          mastery_before: 0,
          mastery_after: 1,
          interval_step_before: 0,
          interval_step_after: 0,
          reviewed_at: '2025-01-02T10:00:00.000Z',
        },
        {
          id: 'r2',
          sync_id: 's2',
          word_id: word.id,
          rating: 'hard',
          mode: 'words',
          mastery_before: 1,
          mastery_after: 1,
          interval_step_before: 0,
          interval_step_after: 0,
          reviewed_at: '2025-01-03T10:00:00.000Z',
        },
        {
          id: 'r3',
          sync_id: 's3',
          word_id: word.id,
          rating: 'good',
          mode: 'words',
          mastery_before: 1,
          mastery_after: 2,
          interval_step_before: 0,
          interval_step_after: 1,
          reviewed_at: '2025-01-04T10:00:00.000Z',
        },
        {
          id: 'r4',
          sync_id: 's4',
          word_id: word.id,
          rating: 'hard',
          mode: 'words',
          mastery_before: 2,
          mastery_after: 2,
          interval_step_before: 1,
          interval_step_after: 1,
          reviewed_at: '2025-01-05T10:00:00.000Z',
        },
      ];

      const replay = LearningEngine.replayHistory(reviews)!;
      const harmonized = harmonizeWordLearningState(word, undefined, reviews);

      expect(harmonized.correct_count).toBe(3);
      expect(harmonized.wrong_count).toBe(1);
      expect(harmonized.consecutive_correct).toBe(3);
      expect(harmonized.correct_count).toBe(replay.correct_count);
      expect(harmonized.wrong_count).toBe(replay.wrong_count);
      expect(harmonized.consecutive_correct).toBe(replay.consecutive_correct);
    });

    it('scales linearly when review count doubles from 100 to 200 per word', () => {
      const makeReviews = (count: number): LocalReviewHistoryRecord[] => {
        const list: LocalReviewHistoryRecord[] = [];
        const baseMs = Date.UTC(2025, 0, 1, 10, 0, 0);
        for (let i = 0; i < count; i++) {
          list.push({
            id: `r-${i}`,
            sync_id: `sr-${i}`,
            word_id: 'w-scale',
            rating: i % 10 === 0 ? 'again' : 'good',
            mastery_before: 0,
            mastery_after: 1,
            interval_step_before: 0,
            interval_step_after: 1,
            reviewed_at: new Date(baseMs + i * 86400_000).toISOString(),
          });
        }
        return list;
      };

      const word: Word = {
        id: 'w-scale',
        sync_id: 'sync-w-scale',
        word: 'scalable',
        meaning: 'able to scale',
        level: 'C1',
        created_at: '2025-01-01T00:00:00.000Z',
        updated_at: 1000,
        deleted_at: null,
      };

      const reviews100 = makeReviews(100);
      const reviews200 = makeReviews(200);

      // Warmup JIT
      for (let i = 0; i < 50; i++) {
        harmonizeWordLearningState(word, undefined, reviews100);
        harmonizeWordLearningState(word, undefined, reviews200);
      }

      const iterations = 400;
      const start100 = performance.now();
      for (let i = 0; i < iterations; i++) {
        harmonizeWordLearningState(word, undefined, reviews100);
      }
      const time100 = performance.now() - start100;

      const start200 = performance.now();
      for (let i = 0; i < iterations; i++) {
        harmonizeWordLearningState(word, undefined, reviews200);
      }
      const time200 = performance.now() - start200;

      const ratio = time200 / time100;
      expect(ratio).toBeLessThanOrEqual(2.5);
    });
  });

  describe('normalizeTimestamp', () => {
    it('parses SQLite UTC strings identically to their ISO UTC equivalent', () => {
      const sqliteUtc = '2026-10-18 12:00:00';
      const isoUtc = '2026-10-18T12:00:00.000Z';
      const sqliteEpoch = normalizeTimestamp(sqliteUtc);
      const isoEpoch = normalizeTimestamp(isoUtc);

      expect(sqliteEpoch).toBe(isoEpoch);
      expect(sqliteEpoch).toBe(Date.UTC(2026, 9, 18, 12, 0, 0));
    });

    it('parses SQLite UTC strings with fractional seconds identically to ISO UTC', () => {
      const sqliteUtcMs = '2026-10-18 12:00:00.500';
      const isoUtcMs = '2026-10-18T12:00:00.500Z';
      expect(normalizeTimestamp(sqliteUtcMs)).toBe(normalizeTimestamp(isoUtcMs));
      expect(normalizeTimestamp(sqliteUtcMs)).toBe(Date.UTC(2026, 9, 18, 12, 0, 0, 500));
    });

    it('correctly handles integer epoch milliseconds', () => {
      const epoch = 1771329600000;
      expect(normalizeTimestamp(epoch)).toBe(epoch);
      expect(normalizeTimestamp(0)).toBe(0);
    });

    it('correctly handles invalid values and edge cases', () => {
      expect(normalizeTimestamp(null)).toBe(0);
      expect(normalizeTimestamp(undefined)).toBe(0);
      expect(normalizeTimestamp('')).toBe(0);
      expect(normalizeTimestamp('   ')).toBe(0);
      expect(normalizeTimestamp('not-a-timestamp')).toBe(0);
      expect(normalizeTimestamp(NaN)).toBe(0);
      expect(normalizeTimestamp({})).toBe(0);
      expect(normalizeTimestamp([])).toBe(0);
    });
  });
});

describe('SyncBundle Integration & LocalRepository Roundtrip', () => {
  let adapterA: IndexedDbAdapter;
  let repoA: LocalRepository;
  let adapterB: IndexedDbAdapter;
  let repoB: LocalRepository;

  beforeEach(async () => {
    const factoryA = createInMemoryIDBFactory();
    adapterA = new IndexedDbAdapter(`device_a_${generateId()}`, 2, factoryA);
    repoA = new LocalRepository(adapterA);

    const factoryB = createInMemoryIDBFactory();
    adapterB = new IndexedDbAdapter(`device_b_${generateId()}`, 2, factoryB);
    repoB = new LocalRepository(adapterB);
  });

  it('exports from Node A and non-destructively merges into Node B', async () => {
    // 1. Device A creates folder, words, and reviews
    const folderA = await repoA.createFolder('Travel', '#0284c7');
    const wordA1 = await repoA.createWord({
      word: 'itinerary',
      meaning: 'planned route',
      level: 'B1',
      folderIds: [folderA.id],
    });
    const wordA2 = await repoA.createWord({
      word: 'sojourn',
      meaning: 'temporary stay',
      level: 'C2',
      folderIds: [folderA.id],
    });

    await repoA.processReview(wordA1.id, 'good');

    // 2. Device B has its own independent word
    const wordB = await repoB.createWord({
      word: 'wanderlust',
      meaning: 'strong desire to travel',
      level: 'B2',
    });

    // 3. Export bundle from Device A
    const bundleA: SyncBundle = await repoA.exportSyncBundle();
    expect(bundleA.version).toBe(1);
    expect(bundleA.words).toHaveLength(2);
    expect(bundleA.folders).toHaveLength(1);
    expect(bundleA.review_history).toHaveLength(1);

    // 4. Merge bundle into Device B
    const mergeResult = await repoB.mergeSyncBundle(bundleA);
    expect(mergeResult.success).toBe(true);
    expect(mergeResult.wordsAdded).toBe(2);
    expect(mergeResult.foldersAdded).toBe(1);
    expect(mergeResult.reviewsMerged).toBe(1);

    // 5. Verify Device B contains all words (local + merged)
    const wordsOnB = await repoB.getWords();
    expect(wordsOnB).toHaveLength(3);
    expect(wordsOnB.map((w) => w.word).sort()).toEqual(['itinerary', 'sojourn', 'wanderlust']);

    // Verify Device B folder exists with correct word count
    const foldersOnB = await repoB.getFolders();
    expect(foldersOnB.folders).toHaveLength(1);
    expect(foldersOnB.folders[0].name).toBe('Travel');
    expect(foldersOnB.folders[0].wordCount).toBe(2);

    // Verify learning state on Device B reflects the review from Device A
    const itineraryOnB = wordsOnB.find((w) => w.word === 'itinerary')!;
    expect(itineraryOnB.learning_state.review_count).toBe(1);
    expect(itineraryOnB.learning_state.mastery).toBe(1);
  });

  it('propagates soft-delete bidirectionally between nodes', async () => {
    // 1. Node A creates word and exports to Node B
    const word = await repoA.createWord({
      word: 'transient',
      meaning: 'lasting only for a short time',
      level: 'C1',
    });
    const bundle1 = await repoA.exportSyncBundle();
    await repoB.mergeSyncBundle(bundle1);

    expect(await repoB.getWordById(word.id)).not.toBeNull();

    // 2. Node B soft-deletes the word
    const deletedOnB = await repoB.deleteWord(word.id);
    expect(deletedOnB).toBe(true);
    expect(await repoB.getWordById(word.id)).toBeNull();

    // 3. Node B exports sync bundle back to Node A
    const bundle2 = await repoB.exportSyncBundle();
    const mergeResultA = await repoA.mergeSyncBundle(bundle2);
    expect(mergeResultA.wordsDeleted).toBe(1);

    // 4. Verify Node A now sees the word as soft-deleted and hidden from active UI
    expect(await repoA.getWordById(word.id)).toBeNull();
    const wordsOnA = await repoA.getWords();
    expect(wordsOnA).toHaveLength(0);
  });

  it('skips replay for unchanged words while replaying dirty, missing-state, and count-mismatched words', async () => {
    const cleanWord = await repoA.createWord({
      word: 'unchanged',
      meaning: 'stays the same',
      level: 'B1',
    });
    const dirtyWord = await repoA.createWord({
      word: 'updated_reviews',
      meaning: 'gets new reviews',
      level: 'B2',
    });
    const missingStateWord = await repoA.createWord({
      word: 'missing_state',
      meaning: 'loses learning_state row',
      level: 'C1',
    });
    const mismatchedWord = await repoA.createWord({
      word: 'mismatched_count',
      meaning: 'has stale review_count',
      level: 'C2',
    });

    await repoA.processReview(cleanWord.id, 'good');
    await repoA.processReview(dirtyWord.id, 'good');
    await repoA.processReview(missingStateWord.id, 'good');
    await repoA.processReview(mismatchedWord.id, 'good');

    // Set custom sentence_* fields on cleanWord to verify they remain intact when skipped
    const allStates = await adapterA.getAll<LearningState>('learning_states');
    const cleanState = allStates.find((s) => s.word_id === cleanWord.id)!;
    const updatedCleanState: LearningState = {
      ...cleanState,
      sentence_mastery: 3,
      sentence_interval_step: 4,
      sentence_next_review: '2026-09-01T00:00:00.000Z',
      sentence_last_reviewed: '2026-08-01T00:00:00.000Z',
    };
    await adapterA.put('learning_states', updatedCleanState);

    // Delete learning_state for missingStateWord to test self-healing
    const missingStateRow = allStates.find((s) => s.word_id === missingStateWord.id)!;
    await adapterA.delete('learning_states', missingStateRow.id);

    // Corrupt review_count for mismatchedWord to test self-healing
    const mismatchedStateRow = allStates.find((s) => s.word_id === mismatchedWord.id)!;
    await adapterA.put('learning_states', {
      ...mismatchedStateRow,
      review_count: 99,
    });

    const incomingBundle: SyncBundle = {
      version: 1,
      deviceId: 'remote-device',
      exportedAt: new Date().toISOString(),
      words: [],
      folders: [],
      word_folders: [],
      review_history: [
        {
          id: 'new-rev-dirty',
          sync_id: 'sync-new-rev-dirty',
          word_id: dirtyWord.id,
          rating: 'easy',
          mastery_before: 1,
          mastery_after: 2,
          interval_step_before: 1,
          interval_step_after: 3,
          reviewed_at: '2026-08-10T10:00:00.000Z',
        },
      ],
    };

    const replaySpy = vi.spyOn(LearningEngine, 'replayHistory');
    try {
      await executeSmartMerge(adapterA, incomingBundle);

      // Exactly 3 words should be replayed: dirtyWord, missingStateWord, mismatchedWord.
      // cleanWord must be skipped!
      expect(replaySpy).toHaveBeenCalledTimes(3);
    } finally {
      replaySpy.mockRestore();
    }

    const postStates = await adapterA.getAll<LearningState>('learning_states');
    const postClean = postStates.find((s) => s.word_id === cleanWord.id)!;
    expect(postClean).toEqual(updatedCleanState);

    const postDirty = postStates.find((s) => s.word_id === dirtyWord.id)!;
    expect(postDirty.review_count).toBe(2);

    const postMissing = postStates.find((s) => s.word_id === missingStateWord.id)!;
    expect(postMissing).toBeDefined();
    expect(postMissing.review_count).toBe(1);

    const postMismatched = postStates.find((s) => s.word_id === mismatchedWord.id)!;
    expect(postMismatched.review_count).toBe(1);
  });

  it('partitions word and sentence reviews into separate mastery states and defaults legacy rows to words', async () => {
    const word: Word = {
      id: 'w-mixed',
      sync_id: 'sync-w-mixed',
      word: 'tenacious',
      meaning: 'persistent',
      level: 'C1',
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: 1000,
      deleted_at: null,
    };

    const mixedReviews: LocalReviewHistoryRecord[] = [
      // Legacy mode-less records default to 'words'
      {
        id: 'r1',
        sync_id: 'sr1',
        word_id: word.id,
        rating: 'good',
        mastery_before: 0,
        mastery_after: 1,
        interval_step_before: 0,
        interval_step_after: 1,
        reviewed_at: '2026-01-02T10:00:00.000Z',
      },
      {
        id: 'r2',
        sync_id: 'sr2',
        word_id: word.id,
        rating: 'good',
        mode: 'words',
        mastery_before: 1,
        mastery_after: 2,
        interval_step_before: 1,
        interval_step_after: 2,
        reviewed_at: '2026-01-06T10:00:00.000Z',
      },
      {
        id: 'r3',
        sync_id: 'sr3',
        word_id: word.id,
        rating: 'good',
        mode: 'words',
        mastery_before: 2,
        mastery_after: 3,
        interval_step_before: 2,
        interval_step_after: 3,
        reviewed_at: '2026-01-14T10:00:00.000Z',
      },
      {
        id: 'r4',
        sync_id: 'sr4',
        word_id: word.id,
        rating: 'good',
        mode: 'words',
        mastery_before: 3,
        mastery_after: 3,
        interval_step_before: 3,
        interval_step_after: 4,
        reviewed_at: '2026-01-30T10:00:00.000Z',
      },
      // Interleaved sentence practice failure must NOT break flashcard mastery streak
      {
        id: 'r5-sent',
        sync_id: 'sr5-sent',
        word_id: word.id,
        rating: 'again',
        mode: 'sentences',
        mastery_before: 0,
        mastery_after: 1,
        interval_step_before: 0,
        interval_step_after: 0,
        reviewed_at: '2026-02-01T10:00:00.000Z',
      },
      {
        id: 'r6',
        sync_id: 'sr6',
        word_id: word.id,
        rating: 'good',
        mode: 'words',
        mastery_before: 3,
        mastery_after: 4,
        interval_step_before: 4,
        interval_step_after: 5,
        reviewed_at: '2026-03-02T10:00:00.000Z',
      },
    ];

    const state = harmonizeWordLearningState(word, undefined, mixedReviews);

    // Flashcard state reaches Mastered (4) despite sentence 'again'
    expect(state.mastery).toBe(4);
    expect(state.interval_step).toBe(5);
    expect(state.last_reviewed).toBe('2026-03-02T10:00:00.000Z');

    // Sentence state reflects only the single sentence 'again' review
    expect(state.sentence_mastery).toBe(1);
    expect(state.sentence_interval_step).toBe(0);
    expect(state.sentence_last_reviewed).toBe('2026-02-01T10:00:00.000Z');

    // Aggregate counters cover all 6 reviews
    expect(state.review_count).toBe(6);
    expect(state.correct_count).toBe(5);
    expect(state.wrong_count).toBe(1);
  });

  describe('Delta-only persistence & pure delta collections', () => {
    it('returns exact changed arrays from mergeWords/mergeFolders and addedRecords from mergeReviews', () => {
      const localWords: Word[] = [
        {
          id: 'w1',
          sync_id: 'sync-w1',
          word: 'unchanged',
          meaning: 'same',
          level: 'A1',
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: 5000,
          deleted_at: null,
        },
        {
          id: 'w2',
          sync_id: 'sync-w2',
          word: 'to_update',
          meaning: 'old',
          level: 'A2',
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: 1000,
          deleted_at: null,
        },
      ];
      const incomingWords: Word[] = [
        { ...localWords[0], updated_at: 4000 }, // Older -> ignored
        { ...localWords[1], meaning: 'new', updated_at: 2000 }, // Newer -> updated
        {
          id: 'w3',
          sync_id: 'sync-w3',
          word: 'brand_new',
          meaning: 'inserted',
          level: 'B1',
          created_at: '2026-01-02T00:00:00.000Z',
          updated_at: 3000,
          deleted_at: null,
        },
      ];

      const wordRes = mergeWords(localWords, incomingWords);
      expect(wordRes.merged).toHaveLength(3);
      expect(wordRes.changed).toHaveLength(2);
      expect(wordRes.changed.map((w) => w.id).sort()).toEqual(['w2', 'w3']);

      const noChangeWordRes = mergeWords(localWords, [localWords[0], localWords[1]]);
      expect(noChangeWordRes.changed).toHaveLength(0);

      const localFolders: Folder[] = [
        {
          id: 'f1',
          sync_id: 'sync-f1',
          name: 'Keep',
          color: '#3b82f6',
          wordCount: 0,
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: 5000,
          deleted_at: null,
        },
        {
          id: 'f2',
          sync_id: 'sync-f2',
          name: 'Rename',
          color: '#ef4444',
          wordCount: 0,
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: 1000,
          deleted_at: null,
        },
      ];
      const folderRes = mergeFolders(localFolders, [
        { ...localFolders[0], updated_at: 5000 },
        { ...localFolders[1], name: 'Renamed', updated_at: 2000 },
        {
          id: 'f3',
          sync_id: 'sync-f3',
          name: 'New Folder',
          color: '#10b981',
          wordCount: 0,
          created_at: '2026-01-02T00:00:00.000Z',
          updated_at: 3000,
          deleted_at: null,
        },
      ]);
      expect(folderRes.merged).toHaveLength(3);
      expect(folderRes.changed).toHaveLength(2);
      expect(folderRes.changed.map((f) => f.id).sort()).toEqual(['f2', 'f3']);

      const localReviews: LocalReviewHistoryRecord[] = [
        {
          id: 'r1',
          sync_id: 'sync-r1',
          word_id: 'w1',
          rating: 'good',
          mode: 'words',
          mastery_before: 0,
          mastery_after: 1,
          interval_step_before: 0,
          interval_step_after: 1,
          reviewed_at: '2026-01-01T10:00:00.000Z',
        },
      ];
      const reviewRes = mergeReviews(localReviews, [
        { ...localReviews[0], id: 'r1-dup' },
        {
          id: 'r2',
          sync_id: 'sync-r2',
          word_id: 'w2',
          rating: 'easy',
          mastery_before: 0,
          mastery_after: 2,
          interval_step_before: 0,
          interval_step_after: 2,
          reviewed_at: '2026-01-02T10:00:00.000Z',
        },
      ]);
      expect(reviewRes.merged).toHaveLength(2);
      expect(reviewRes.added).toBe(1);
      expect(reviewRes.addedRecords).toHaveLength(1);
      expect(reviewRes.addedRecords[0].sync_id).toBe('sync-r2');
      expect(reviewRes.addedRecords[0].mode).toBe('words');
    });

    it('executes 0 putMany writes across all 5 entity stores on a 0-change sync and updates only sync_meta', async () => {
      const folder = await repoA.createFolder('Core', '#3b82f6');
      for (let i = 0; i < 10; i++) {
        const w = await repoA.createWord({
          word: `vocab_${i}`,
          meaning: `meaning_${i}`,
          level: 'B1',
          folderIds: [folder.id],
        });
        await repoA.processReview(w.id, 'good');
      }

      const identicalBundle = await repoA.exportSyncBundle();

      const putManySpy = vi.spyOn(adapterA, 'putMany');
      const putSpy = vi.spyOn(adapterA, 'put');
      const deleteSpy = vi.spyOn(adapterA, 'delete');

      try {
        const result = await executeSmartMerge(adapterA, identicalBundle);
        expect(result.success).toBe(true);
        expect(result.wordsAdded).toBe(0);
        expect(result.wordsUpdated).toBe(0);
        expect(result.reviewsMerged).toBe(0);

        expect(putManySpy).not.toHaveBeenCalled();
        expect(deleteSpy).not.toHaveBeenCalled();
        expect(putSpy).toHaveBeenCalledTimes(1);
        expect(putSpy).toHaveBeenCalledWith(
          'sync_meta',
          expect.objectContaining({ key: 'last_sync_at' })
        );
      } finally {
        putManySpy.mockRestore();
        putSpy.mockRestore();
        deleteSpy.mockRestore();
      }
    });

    it('writes only the 1 changed word, 1 new review, and 1 affected learning state on an incremental sync', async () => {
      const folder = await repoA.createFolder('Deck', '#6366f1');
      const createdWords: Word[] = [];
      for (let i = 0; i < 20; i++) {
        const w = await repoA.createWord({
          word: `item_${i}`,
          meaning: `meaning_${i}`,
          level: 'B2',
          folderIds: [folder.id],
        });
        createdWords.push(w);
        await repoA.processReview(w.id, 'good');
      }

      const bundle = await repoA.exportSyncBundle();
      const targetWord = bundle.words[0];
      const deltaBundle: SyncBundle = {
        ...bundle,
        words: bundle.words.map((w) =>
          w.id === targetWord.id
            ? { ...w, meaning: 'updated_meaning', updated_at: w.updated_at + 10_000 }
            : w
        ),
        review_history: [
          ...bundle.review_history,
          {
            id: 'rev-inc-1',
            sync_id: 'sync-rev-inc-1',
            word_id: targetWord.id,
            rating: 'easy',
            mode: 'words',
            mastery_before: 1,
            mastery_after: 2,
            interval_step_before: 1,
            interval_step_after: 3,
            reviewed_at: '2026-12-01T12:00:00.000Z',
          },
        ],
      };

      const writtenByStore = new Map<string, number>();
      const putManySpy = vi.spyOn(adapterA, 'putMany').mockImplementation(async function (
        this: IndexedDbAdapter,
        storeName,
        values
      ) {
        writtenByStore.set(storeName, (writtenByStore.get(storeName) || 0) + values.length);
        return IndexedDbAdapter.prototype.putMany.call(this, storeName, values);
      });

      try {
        const result = await executeSmartMerge(adapterA, deltaBundle);
        expect(result.wordsUpdated).toBe(1);
        expect(result.reviewsMerged).toBe(1);

        expect(writtenByStore.get('words')).toBe(1);
        expect(writtenByStore.get('review_history')).toBe(1);
        expect(writtenByStore.get('learning_states')).toBe(1);
        expect(writtenByStore.get('folders')).toBeUndefined();
        expect(writtenByStore.get('word_folders')).toBeUndefined();
      } finally {
        putManySpy.mockRestore();
      }
    });

    it('adds only new word_folders links and deletes only stale links on folder reassignment', async () => {
      const f1 = await repoA.createFolder('Folder 1', '#3b82f6');
      const f2 = await repoA.createFolder('Folder 2', '#10b981');
      const w1 = await repoA.createWord({
        word: 'steady',
        meaning: 'stays in f1',
        level: 'A2',
        folderIds: [f1.id],
      });
      const w2 = await repoA.createWord({
        word: 'mover',
        meaning: 'moves from f1 to f2',
        level: 'B1',
        folderIds: [f1.id],
      });

      const bundle = await repoA.exportSyncBundle();
      const updatedBundle: SyncBundle = {
        ...bundle,
        words: bundle.words.map((w) =>
          w.id === w2.id ? { ...w, updated_at: w.updated_at + 10_000 } : w
        ),
        word_folders: [
          { word_id: w1.id, folder_id: f1.id },
          { word_id: w2.id, folder_id: f2.id },
        ],
      };

      const writtenWf: any[] = [];
      const deletedWf: any[] = [];
      const putManySpy = vi.spyOn(adapterA, 'putMany').mockImplementation(async function (
        this: IndexedDbAdapter,
        storeName,
        values
      ) {
        if (storeName === 'word_folders') writtenWf.push(...values);
        return IndexedDbAdapter.prototype.putMany.call(this, storeName, values);
      });
      const deleteSpy = vi.spyOn(adapterA, 'delete').mockImplementation(async function (
        this: IndexedDbAdapter,
        storeName,
        key
      ) {
        if (storeName === 'word_folders') deletedWf.push(key);
        return IndexedDbAdapter.prototype.delete.call(this, storeName, key);
      });

      try {
        await executeSmartMerge(adapterA, updatedBundle);
        expect(writtenWf).toHaveLength(1);
        expect(writtenWf[0]).toMatchObject({ word_id: w2.id, folder_id: f2.id });
        expect(deletedWf).toEqual([`${w2.id}_${f1.id}`]);
      } finally {
        putManySpy.mockRestore();
        deleteSpy.mockRestore();
      }
    });
  });
});
