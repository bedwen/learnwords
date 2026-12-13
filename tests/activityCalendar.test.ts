import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import http from 'http';
import Database from 'better-sqlite3';
import { initializeSchema } from '../server/db/schema';
import { HomeService } from '../server/services/home';
import { createApp } from '../server/app';
import {
  buildActivityCalendar,
  DEFAULT_TIME_ZONE,
  normalizeTimeZone,
} from '../src/learning/activityCalendar';
import { LocalRepository, generateId } from '../src/storage/localRepository';
import {
  IndexedDbAdapter,
  createInMemoryIDBFactory,
  LocalReviewHistoryRecord,
} from '../src/storage/indexedDb';
import { LearningState, Word } from '../src/types';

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

describe('activityCalendar pure module', () => {
  it('validates IANA timezones and falls back strictly to UTC on invalid or missing input', () => {
    expect(normalizeTimeZone('America/Los_Angeles')).toBe('America/Los_Angeles');
    expect(normalizeTimeZone('  Asia/Tokyo  ')).toBe('Asia/Tokyo');
    expect(normalizeTimeZone('Pacific/Kiritimati')).toBe('Pacific/Kiritimati');
    expect(normalizeTimeZone('Etc/GMT+12')).toBe('Etc/GMT+12');
    expect(normalizeTimeZone('UTC')).toBe('UTC');

    expect(normalizeTimeZone(undefined)).toBe(DEFAULT_TIME_ZONE);
    expect(normalizeTimeZone(null)).toBe(DEFAULT_TIME_ZONE);
    expect(normalizeTimeZone('')).toBe(DEFAULT_TIME_ZONE);
    expect(normalizeTimeZone('   ')).toBe(DEFAULT_TIME_ZONE);
    expect(normalizeTimeZone('Not/A_Real_TimeZone')).toBe(DEFAULT_TIME_ZONE);
    expect(normalizeTimeZone('Mars/Olympus_Mons')).toBe(DEFAULT_TIME_ZONE);
    expect(normalizeTimeZone(12345 as unknown as string)).toBe(DEFAULT_TIME_ZONE);
    expect(normalizeTimeZone('A'.repeat(150))).toBe(DEFAULT_TIME_ZONE);
  });

  it('preserves consecutive local streak in UTC-8 PST when evening study crosses UTC midnight', () => {
    // Saturday 2026-01-10 09:00 PST -> 2026-01-10T17:00:00Z
    // Sunday   2026-01-11 19:00 PST -> 2026-01-12T03:00:00Z (Monday in UTC!)
    // Checked  2026-01-11 20:00 PST -> 2026-01-12T04:00:00Z
    const reviews = ['2026-01-10T17:00:00.000Z', '2026-01-12T03:00:00.000Z'];
    const now = new Date('2026-01-12T04:00:00.000Z');

    const pst = buildActivityCalendar({
      reviewTimestamps: reviews,
      wordCreatedTimestamps: [],
      now,
      timeZone: 'America/Los_Angeles',
    });

    expect(pst.timeZone).toBe('America/Los_Angeles');
    expect(pst.currentStreak).toBe(2);
    expect(pst.activeDaysLast90).toBe(2);
    expect(pst.totalContributionsLast90).toBe(2);

    const lastDay = pst.activityDays[pst.activityDays.length - 1];
    const prevDay = pst.activityDays[pst.activityDays.length - 2];
    expect(lastDay).toMatchObject({ date: '2026-01-11', reviews: 1, wordsAdded: 0, count: 1 });
    expect(prevDay).toMatchObject({ date: '2026-01-10', reviews: 1, wordsAdded: 0, count: 1 });

    // Confirm UTC bucketing would have broken this streak (gap on 2026-01-11)
    const utc = buildActivityCalendar({
      reviewTimestamps: reviews,
      wordCreatedTimestamps: [],
      now,
      timeZone: 'UTC',
    });
    expect(utc.currentStreak).toBe(1);
  });

  it('preserves consecutive local streak in UTC+9 JST when early-morning study falls on prior UTC day', () => {
    // Saturday 2026-01-10 07:00 JST -> 2026-01-09T22:00:00Z (Friday in UTC!)
    // Sunday   2026-01-11 21:00 JST -> 2026-01-11T12:00:00Z
    // Checked  2026-01-11 22:00 JST -> 2026-01-11T13:00:00Z
    const reviews = ['2026-01-09T22:00:00.000Z', '2026-01-11T12:00:00.000Z'];
    const now = new Date('2026-01-11T13:00:00.000Z');

    const jst = buildActivityCalendar({
      reviewTimestamps: reviews,
      wordCreatedTimestamps: [],
      now,
      timeZone: 'Asia/Tokyo',
    });

    expect(jst.timeZone).toBe('Asia/Tokyo');
    expect(jst.currentStreak).toBe(2);
    expect(jst.activeDaysLast90).toBe(2);
    expect(jst.totalContributionsLast90).toBe(2);

    const lastDay = jst.activityDays[jst.activityDays.length - 1];
    const prevDay = jst.activityDays[jst.activityDays.length - 2];
    expect(lastDay).toMatchObject({ date: '2026-01-11', reviews: 1, count: 1 });
    expect(prevDay).toMatchObject({ date: '2026-01-10', reviews: 1, count: 1 });

    // Confirm UTC bucketing would have broken this streak (gap on 2026-01-10)
    const utc = buildActivityCalendar({
      reviewTimestamps: reviews,
      wordCreatedTimestamps: [],
      now,
      timeZone: 'UTC',
    });
    expect(utc.currentStreak).toBe(1);
  });

  it('handles extreme boundary offsets UTC+14 (Pacific/Kiritimati) and UTC-12 (Etc/GMT+12)', () => {
    // UTC+14: 2026-05-10T10:30:00Z is 2026-05-11 00:30 in Pacific/Kiritimati
    const kiritimati = buildActivityCalendar({
      reviewTimestamps: ['2026-05-09T10:30:00.000Z', '2026-05-10T10:30:00.000Z'],
      wordCreatedTimestamps: [],
      now: new Date('2026-05-10T11:00:00.000Z'),
      timeZone: 'Pacific/Kiritimati',
    });
    expect(kiritimati.activityDays[kiritimati.activityDays.length - 1]).toMatchObject({
      date: '2026-05-11',
      reviews: 1,
    });
    expect(kiritimati.activityDays[kiritimati.activityDays.length - 2]).toMatchObject({
      date: '2026-05-10',
      reviews: 1,
    });
    expect(kiritimati.currentStreak).toBe(2);

    // UTC-12: 2026-05-11T11:30:00Z is 2026-05-10 23:30 in Etc/GMT+12
    const gmtMinus12 = buildActivityCalendar({
      reviewTimestamps: ['2026-05-10T11:30:00.000Z', '2026-05-11T11:30:00.000Z'],
      wordCreatedTimestamps: [],
      now: new Date('2026-05-11T11:45:00.000Z'),
      timeZone: 'Etc/GMT+12',
    });
    expect(gmtMinus12.activityDays[gmtMinus12.activityDays.length - 1]).toMatchObject({
      date: '2026-05-10',
      reviews: 1,
    });
    expect(gmtMinus12.activityDays[gmtMinus12.activityDays.length - 2]).toMatchObject({
      date: '2026-05-09',
      reviews: 1,
    });
    expect(gmtMinus12.currentStreak).toBe(2);
  });

  it('maps Spring-forward DST transitions in America/Los_Angeles without 1-hour shift or duplicate/skipped dates', () => {
    // 2026-03-08 is Spring-forward in America/Los_Angeles (02:00 PST -> 03:00 PDT)
    // 2026-03-07 23:30 PST = 2026-03-08T07:30:00Z
    // 2026-03-08 00:30 PST = 2026-03-08T08:30:00Z
    // 2026-03-08 23:30 PDT = 2026-03-09T06:30:00Z
    // 2026-03-09 00:30 PDT = 2026-03-09T07:30:00Z
    const result = buildActivityCalendar({
      reviewTimestamps: [
        '2026-03-08 07:30:00', // SQLite format -> 2026-03-07 local
        '2026-03-08T08:30:00.000Z', // 2026-03-08 local
        '2026-03-09T06:30:00.000Z', // 2026-03-08 local (PDT, -7h)
        '2026-03-09T07:30:00.000Z', // 2026-03-09 local (PDT, -7h)
      ],
      wordCreatedTimestamps: [],
      // Check at 2026-03-09 00:45 PDT (inside the first hour after midnight)
      now: new Date('2026-03-09T07:45:00.000Z'),
      timeZone: 'America/Los_Angeles',
    });

    const uniqueDates = new Set(result.activityDays.map((d) => d.date));
    expect(uniqueDates.size).toBe(result.activityDays.length);
    expect(result.currentStreak).toBe(3);

    const day7 = result.activityDays.find((d) => d.date === '2026-03-07');
    const day8 = result.activityDays.find((d) => d.date === '2026-03-08');
    const day9 = result.activityDays.find((d) => d.date === '2026-03-09');
    expect(day7?.reviews).toBe(1);
    expect(day8?.reviews).toBe(2);
    expect(day9?.reviews).toBe(1);
  });

  it('maps Fall-back DST transitions in America/Los_Angeles without 1-hour shift or phantom gaps', () => {
    // 2026-11-01 is Fall-back in America/Los_Angeles (02:00 PDT -> 01:00 PST)
    // 2026-10-31 23:30 PDT = 2026-11-01T06:30:00Z
    // 2026-11-01 00:30 PDT = 2026-11-01T07:30:00Z
    // 2026-11-01 23:30 PST = 2026-11-02T07:30:00Z
    // 2026-11-02 00:30 PST = 2026-11-02T08:30:00Z
    const result = buildActivityCalendar({
      reviewTimestamps: [
        '2026-11-01 06:30:00', // SQLite format -> 2026-10-31 local
        '2026-11-01T07:30:00.000Z', // 2026-11-01 local (PDT, -7h)
        '2026-11-02T07:30:00.000Z', // 2026-11-01 local (PST, -8h)
        '2026-11-02T08:30:00.000Z', // 2026-11-02 local (PST, -8h)
      ],
      wordCreatedTimestamps: [],
      // Check at 2026-11-02 00:45 PST
      now: new Date('2026-11-02T08:45:00.000Z'),
      timeZone: 'America/Los_Angeles',
    });

    const uniqueDates = new Set(result.activityDays.map((d) => d.date));
    expect(uniqueDates.size).toBe(result.activityDays.length);
    expect(result.currentStreak).toBe(3);

    const oct31 = result.activityDays.find((d) => d.date === '2026-10-31');
    const nov01 = result.activityDays.find((d) => d.date === '2026-11-01');
    const nov02 = result.activityDays.find((d) => d.date === '2026-11-02');
    expect(oct31?.reviews).toBe(1);
    expect(nov01?.reviews).toBe(2);
    expect(nov02?.reviews).toBe(1);
  });

  it('normalizes both SQLite UTC datetime strings and ISO 8601 strings identically', () => {
    const now = new Date('2026-01-12T04:00:00.000Z');
    const isoResult = buildActivityCalendar({
      reviewTimestamps: ['2026-01-10T17:00:00.000Z', '2026-01-12T03:00:00.000Z'],
      wordCreatedTimestamps: ['2026-01-10T16:00:00.000Z'],
      now,
      timeZone: 'America/Los_Angeles',
    });
    const sqliteResult = buildActivityCalendar({
      reviewTimestamps: ['2026-01-10 17:00:00', '2026-01-12 03:00:00'],
      wordCreatedTimestamps: ['2026-01-10 16:00:00'],
      now,
      timeZone: 'America/Los_Angeles',
    });

    expect(sqliteResult).toEqual(isoResult);
  });

  it('falls back to UTC when buildActivityCalendar receives an invalid timezone', () => {
    const now = new Date('2026-01-12T04:00:00.000Z');
    const invalidResult = buildActivityCalendar({
      reviewTimestamps: ['2026-01-12T03:00:00.000Z'],
      wordCreatedTimestamps: [],
      now,
      timeZone: 'Invalid/Timezone',
    });
    const utcResult = buildActivityCalendar({
      reviewTimestamps: ['2026-01-12T03:00:00.000Z'],
      wordCreatedTimestamps: [],
      now,
      timeZone: 'UTC',
    });

    expect(invalidResult).toEqual(utcResult);
    expect(invalidResult.timeZone).toBe('UTC');
  });
});

describe('Desktop SQLite vs Android IndexedDB parity and /api/home/summary HTTP route', () => {
  let adapter: IndexedDbAdapter;
  let repo: LocalRepository;

  beforeEach(() => {
    globalThis.__TEST_DB__ = new Database(':memory:');
    globalThis.__TEST_DB__.pragma('foreign_keys = ON');
    initializeSchema(globalThis.__TEST_DB__);

    const testFactory = createInMemoryIDBFactory();
    adapter = new IndexedDbAdapter(`test_tz_parity_${generateId()}`, 1, testFactory);
    repo = new LocalRepository(adapter);
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.__TEST_DB__.close();
  });

  async function seedParityDataset(
    wordCreatedAt: string,
    reviewTimestamps: string[]
  ): Promise<void> {
    const db = globalThis.__TEST_DB__;
    const wordId = 'word-parity-1';
    const syncId = 'sync-parity-1';
    const updatedAt = Date.parse(wordCreatedAt) || Date.now();

    db.prepare(`
      INSERT INTO words (id, sync_id, word, meaning, level, created_at, updated_at, deleted_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
    `).run(wordId, syncId, 'serene', 'calm and peaceful', 'B2', wordCreatedAt, updatedAt);

    db.prepare(`
      INSERT INTO learning_states (id, word_id, mastery, interval_step, next_review, review_count, correct_count, wrong_count, consecutive_correct)
      VALUES (?, ?, 1, 1, ?, ?, ?, 0, 1)
    `).run('ls-parity-1', wordId, '2027-01-01T00:00:00.000Z', reviewTimestamps.length, reviewTimestamps.length);

    const insertReview = db.prepare(`
      INSERT INTO review_history (id, word_id, rating, mastery_before, mastery_after, interval_step_before, interval_step_after, reviewed_at)
      VALUES (?, ?, 'good', 1, 1, 1, 1, ?)
    `);

    const idbWord: Word = {
      id: wordId,
      sync_id: syncId,
      word: 'serene',
      meaning: 'calm and peaceful',
      level: 'B2',
      created_at: wordCreatedAt,
      updated_at: updatedAt,
      deleted_at: null,
    };
    await adapter.put<Word>('words', idbWord);

    const idbState: LearningState = {
      id: 'ls-parity-1',
      word_id: wordId,
      mastery: 1,
      interval_step: 1,
      next_review: '2027-01-01T00:00:00.000Z',
      review_count: reviewTimestamps.length,
      correct_count: reviewTimestamps.length,
      wrong_count: 0,
      consecutive_correct: 1,
    };
    await adapter.put<LearningState>('learning_states', idbState);

    for (let i = 0; i < reviewTimestamps.length; i++) {
      const revId = `rev-parity-${i}`;
      insertReview.run(revId, wordId, reviewTimestamps[i]);
      const idbRev: LocalReviewHistoryRecord = {
        id: revId,
        word_id: wordId,
        rating: 'good',
        mastery_before: 1,
        mastery_after: 1,
        interval_step_before: 1,
        interval_step_after: 1,
        reviewed_at: reviewTimestamps[i],
      };
      await adapter.put<LocalReviewHistoryRecord>('review_history', idbRev);
    }
  }

  it('returns identical activityDays, activeDaysLast90, totalContributionsLast90, and currentStreak across Desktop SQLite and Android IndexedDB for PST and JST', async () => {
    // PST scenario: Saturday 09:00 PST + Sunday 19:00 PST, word created 10 days earlier
    await seedParityDataset('2026-01-01T18:00:00.000Z', [
      '2026-01-10T17:00:00.000Z',
      '2026-01-12T03:00:00.000Z',
    ]);

    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-12T04:00:00.000Z'));

    const desktopPst = HomeService.getHomeSummary(10, 'America/Los_Angeles');
    const androidPst = await repo.getHomeSummary(10, 'America/Los_Angeles');

    expect(desktopPst.currentStreak).toBe(2);
    expect(androidPst.currentStreak).toBe(2);
    expect(androidPst.activityDays).toEqual(desktopPst.activityDays);
    expect(androidPst.activeDaysLast90).toBe(desktopPst.activeDaysLast90);
    expect(androidPst.totalContributionsLast90).toBe(desktopPst.totalContributionsLast90);

    // Check JST on the same dataset at Sunday 22:00 JST
    vi.setSystemTime(new Date('2026-01-11T13:00:00.000Z'));
    const desktopJst = HomeService.getHomeSummary(10, 'Asia/Tokyo');
    const androidJst = await repo.getHomeSummary(10, 'Asia/Tokyo');
    expect(androidJst.activityDays).toEqual(desktopJst.activityDays);
    expect(androidJst.activeDaysLast90).toBe(desktopJst.activeDaysLast90);
    expect(androidJst.totalContributionsLast90).toBe(desktopJst.totalContributionsLast90);
    expect(androidJst.currentStreak).toBe(desktopJst.currentStreak);
  });

  it('handles /api/home/summary with valid tz, missing tz, and invalid tz over HTTP', async () => {
    await seedParityDataset('2026-01-01T18:00:00.000Z', [
      '2026-01-10T17:00:00.000Z',
      '2026-01-12T03:00:00.000Z',
    ]);

    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-12T04:00:00.000Z'));

    const app = createApp({ allowLan: false, lanMode: false });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

    try {
      const address = server.address();
      if (!address || typeof address === 'string') {
        throw new Error('Failed to bind ephemeral port');
      }
      const baseUrl = `http://127.0.0.1:${address.port}`;

      // 1. Valid tz=America/Los_Angeles -> currentStreak = 2, local YYYY-MM-DD keys
      const pstRes = await fetch(`${baseUrl}/api/home/summary?tz=America/Los_Angeles`);
      expect(pstRes.status).toBe(200);
      const pstBody = await pstRes.json();
      expect(pstBody.currentStreak).toBe(2);
      expect(pstBody.activityDays[pstBody.activityDays.length - 1].date).toBe('2026-01-11');
      expect(pstBody.activityDays[pstBody.activityDays.length - 2].date).toBe('2026-01-10');

      // 2. Missing tz -> HTTP 200 with valid UTC-bucketed HomeSummary
      const missingRes = await fetch(`${baseUrl}/api/home/summary`);
      expect(missingRes.status).toBe(200);
      const missingBody = await missingRes.json();
      expect(missingBody.currentStreak).toBe(1);
      expect(missingBody.activityDays[missingBody.activityDays.length - 1].date).toBe('2026-01-12');

      // 3. Invalid tz -> HTTP 200 with safe fallback to UTC
      const invalidRes = await fetch(`${baseUrl}/api/home/summary?tz=Invalid/Zone_Name`);
      expect(invalidRes.status).toBe(200);
      const invalidBody = await invalidRes.json();
      expect(invalidBody.activityDays).toEqual(missingBody.activityDays);
      expect(invalidBody.currentStreak).toBe(missingBody.currentStreak);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
    }
  });
});
