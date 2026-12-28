import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import Database from 'better-sqlite3';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { initializeSchema } from '../server/db/schema';
import { SyncService } from '../server/services/sync';
import { WordService } from '../server/services/words';
import { FolderService } from '../server/services/folders';
import { StudyService } from '../server/services/study';
import { LearningEngine } from '../src/learning/learningEngine';
import { createApp, getLanIpAddress } from '../server/app';
import {
  LocalRepository,
  generateId,
} from '../src/storage/localRepository';
import {
  IndexedDbAdapter,
  createInMemoryIDBFactory,
} from '../src/storage/indexedDb';
import { SyncBundle } from '../src/types';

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

describe('LAN Peer Sync & Smart Merge', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    initializeSchema(db);
    globalThis.__TEST_DB__ = db;
  });

  afterEach(() => {
    db.close();
  });

  describe('SyncService (SQLite In-Memory)', () => {
    it('exports a complete SyncBundle matching schema version 1', () => {
      const folder = FolderService.createFolder('Travel', '#3b82f6');
      const word = WordService.createWord({
        word: 'itinerary',
        meaning: 'planned route or journey',
        level: 'B2',
        folderIds: [folder.id],
      });
      StudyService.processReview(word.id, 'good');

      const bundle = SyncService.exportSyncBundle();

      expect(bundle.version).toBe(1);
      expect(bundle.deviceId).toBeDefined();
      expect(bundle.exportedAt).toBeDefined();
      expect(bundle.words).toHaveLength(1);
      expect(bundle.words[0].word).toBe('itinerary');
      expect(bundle.words[0].sync_id).toBeDefined();
      expect(bundle.folders).toHaveLength(1);
      expect(bundle.folders[0].name).toBe('Travel');
      expect(bundle.word_folders).toHaveLength(1);
      expect(bundle.review_history).toHaveLength(1);
      expect(bundle.review_history[0].rating).toBe('good');
    });

    it('includes soft-deleted words and folders in export for sync propagation', () => {
      const folder = FolderService.createFolder('Old Folder', '#64748b');
      const word = WordService.createWord({
        word: 'obsolete',
        meaning: 'no longer produced or used',
        level: 'C1',
      });

      WordService.deleteWord(word.id);
      FolderService.deleteFolder(folder.id);

      // Verify hidden from active queries
      expect(WordService.getWordById(word.id)).toBeNull();
      expect(FolderService.getFolderById(folder.id)).toBeNull();

      // Export must include them with deleted_at timestamp
      const bundle = SyncService.exportSyncBundle();
      expect(bundle.words).toHaveLength(1);
      expect(bundle.words[0].deleted_at).not.toBeNull();
      expect(bundle.folders).toHaveLength(1);
      expect(bundle.folders[0].deleted_at).not.toBeNull();
    });

    it('merges an incoming SyncBundle using Last-Write-Wins and harmonizes learning states', () => {
      const w1 = WordService.createWord({
        word: 'serendipity',
        meaning: 'fortunate chance',
        level: 'C2',
      });

      const incomingBundle: SyncBundle = {
        version: 1,
        deviceId: 'remote-mobile',
        exportedAt: new Date().toISOString(),
        words: [
          // Update w1 with newer timestamp
          {
            id: w1.id,
            sync_id: w1.sync_id,
            word: 'serendipity',
            meaning: 'valuable discovery by accident',
            level: 'C2',
            created_at: w1.created_at,
            updated_at: Date.now() + 10000,
            deleted_at: null,
          },
          // New word from mobile
          {
            id: 'remote-w2',
            sync_id: 'remote-sync-w2',
            word: 'ubiquitous',
            meaning: 'present everywhere',
            level: 'C1',
            created_at: new Date().toISOString(),
            updated_at: Date.now(),
            deleted_at: null,
          },
        ],
        folders: [
          {
            id: 'remote-f1',
            sync_id: 'remote-sync-f1',
            name: 'Advanced',
            color: '#8b5cf6',
            wordCount: 0,
            created_at: new Date().toISOString(),
            updated_at: Date.now(),
            deleted_at: null,
          },
        ],
        word_folders: [
          { word_id: 'remote-w2', folder_id: 'remote-f1' },
        ],
        review_history: [
          {
            id: 'rev-remote-1',
            sync_id: 'sync-rev-1',
            word_id: 'remote-w2',
            rating: 'good',
            mastery_before: 0,
            mastery_after: 1,
            interval_step_before: 0,
            interval_step_after: 1,
            reviewed_at: new Date().toISOString(),
          },
        ],
      };

      const { result, serverBundle } = SyncService.mergeSyncBundle(incomingBundle);

      expect(result.success).toBe(true);
      expect(result.wordsAdded).toBe(1);
      expect(result.wordsUpdated).toBe(1);
      expect(result.foldersAdded).toBe(1);
      expect(result.reviewsMerged).toBe(1);

      // Verify updated meaning in SQLite
      const updatedW1 = WordService.getWordById(w1.id);
      expect(updatedW1?.meaning).toBe('valuable discovery by accident');

      // Verify new word in SQLite
      const words = WordService.getWords();
      expect(words).toHaveLength(2);
      const remoteWord = words.find((w) => w.word === 'ubiquitous');
      expect(remoteWord).toBeDefined();
      expect(remoteWord?.learning_state.review_count).toBe(1);

      // Server bundle has both words
      expect(serverBundle.words).toHaveLength(2);
    });

    it('propagates soft-deletes from incoming bundle', () => {
      const word = WordService.createWord({
        word: 'discardable',
        meaning: 'can be discarded',
        level: 'A2',
      });

      const incomingBundle: SyncBundle = {
        version: 1,
        deviceId: 'remote-mobile',
        exportedAt: new Date().toISOString(),
        words: [
          {
            id: word.id,
            sync_id: word.sync_id,
            word: 'discardable',
            meaning: 'can be discarded',
            level: 'A2',
            created_at: word.created_at,
            updated_at: Date.now() + 5000,
            deleted_at: Date.now() + 5000,
          },
        ],
        folders: [],
        word_folders: [],
        review_history: [],
      };

      const { result } = SyncService.mergeSyncBundle(incomingBundle);
      expect(result.wordsDeleted).toBe(1);

      // Word should now be soft-deleted in SQLite
      expect(WordService.getWordById(word.id)).toBeNull();
      const rawRow = db.prepare('SELECT deleted_at FROM words WHERE id = ?').get(word.id) as any;
      expect(rawRow.deleted_at).not.toBeNull();
    });

    it('merges an incoming bundle with orphaned word_folders without FOREIGN KEY crash and omits orphaned junctions', () => {
      const folder = FolderService.createFolder('Science', '#10b981');
      const word = WordService.createWord({
        word: 'hypothesis',
        meaning: 'proposed explanation',
        level: 'B2',
      });

      const incomingBundle: SyncBundle = {
        version: 1,
        deviceId: 'remote-mobile',
        exportedAt: new Date().toISOString(),
        words: [],
        folders: [],
        word_folders: [
          // 1. Valid link
          { word_id: word.id, folder_id: folder.id },
          // 2. Orphaned word_id (non-existent word)
          { word_id: 'non-existent-word-id', folder_id: folder.id },
          // 3. Orphaned folder_id (non-existent folder)
          { word_id: word.id, folder_id: 'non-existent-folder-id' },
          // 4. Both non-existent
          { word_id: 'ghost-word', folder_id: 'ghost-folder' },
        ],
        review_history: [],
      };

      const { result, serverBundle } = SyncService.mergeSyncBundle(incomingBundle);
      expect(result.success).toBe(true);

      // Check word_folders in SQLite
      const junctions = db.prepare('SELECT word_id, folder_id FROM word_folders').all() as any[];
      expect(junctions).toHaveLength(1);
      expect(junctions[0].word_id).toBe(word.id);
      expect(junctions[0].folder_id).toBe(folder.id);

      // Check serverBundle export
      expect(serverBundle.word_folders).toHaveLength(1);
      expect(serverBundle.word_folders[0]).toEqual({
        word_id: word.id,
        folder_id: folder.id,
      });
    });

    it('merges an incoming bundle with orphaned review_history without FOREIGN KEY crash and omits orphaned reviews', () => {
      const word = WordService.createWord({
        word: 'experiment',
        meaning: 'scientific procedure',
        level: 'B1',
      });

      const incomingBundle: SyncBundle = {
        version: 1,
        deviceId: 'remote-mobile',
        exportedAt: new Date().toISOString(),
        words: [],
        folders: [],
        word_folders: [],
        review_history: [
          // Valid review
          {
            id: 'rev-valid',
            sync_id: 'sync-rev-valid',
            word_id: word.id,
            rating: 'good',
            mastery_before: 0,
            mastery_after: 1,
            interval_step_before: 0,
            interval_step_after: 1,
            reviewed_at: new Date().toISOString(),
          },
          // Orphaned review (word_id does not exist)
          {
            id: 'rev-orphan',
            sync_id: 'sync-rev-orphan',
            word_id: 'ghost-word-id-12345',
            rating: 'easy',
            mastery_before: 0,
            mastery_after: 2,
            interval_step_before: 0,
            interval_step_after: 2,
            reviewed_at: new Date().toISOString(),
          },
        ],
      };

      const { result, serverBundle } = SyncService.mergeSyncBundle(incomingBundle);
      expect(result.success).toBe(true);

      // Check reviews in SQLite
      const reviews = db.prepare('SELECT id, word_id FROM review_history').all() as any[];
      expect(reviews).toHaveLength(1);
      expect(reviews[0].word_id).toBe(word.id);

      // Check serverBundle export
      expect(serverBundle.review_history).toHaveLength(1);
      expect(serverBundle.review_history[0].word_id).toBe(word.id);
    });

    it('does not re-link words to a deleted folder and cleans up existing associations', () => {
      const folder = FolderService.createFolder('Temporary Folder', '#ef4444');
      const word = WordService.createWord({
        word: 'transient',
        meaning: 'lasting only for a short time',
        level: 'C1',
        folderIds: [folder.id],
      });

      // Folder is deleted on server
      FolderService.deleteFolder(folder.id);

      // Incoming bundle has the word_folders link from before the folder was deleted
      const incomingBundle: SyncBundle = {
        version: 1,
        deviceId: 'remote-mobile',
        exportedAt: new Date().toISOString(),
        words: [],
        folders: [],
        word_folders: [
          { word_id: word.id, folder_id: folder.id },
        ],
        review_history: [],
      };

      const { result, serverBundle } = SyncService.mergeSyncBundle(incomingBundle);
      expect(result.success).toBe(true);

      // SQLite must NOT have the word_folders link
      const junctions = db.prepare('SELECT * FROM word_folders WHERE folder_id = ?').all(folder.id);
      expect(junctions).toHaveLength(0);

      // Server bundle export must NOT contain junction pointing to deleted folder
      expect(serverBundle.word_folders.some((wf) => wf.folder_id === folder.id)).toBe(false);
    });

    it('cleans up word_folders when a folder is soft-deleted via incoming bundle', () => {
      const folder = FolderService.createFolder('Archive', '#6b7280');
      const word = WordService.createWord({
        word: 'relic',
        meaning: 'an object surviving from an earlier time',
        level: 'B2',
        folderIds: [folder.id],
      });

      // Verify junction exists before sync
      const initialJunctions = db.prepare('SELECT * FROM word_folders WHERE folder_id = ?').all(folder.id);
      expect(initialJunctions).toHaveLength(1);

      // Incoming bundle marks the folder as deleted
      const incomingBundle: SyncBundle = {
        version: 1,
        deviceId: 'remote-mobile',
        exportedAt: new Date().toISOString(),
        words: [],
        folders: [
          {
            id: folder.id,
            sync_id: folder.sync_id,
            name: folder.name,
            color: folder.color,
            wordCount: 0,
            created_at: folder.created_at,
            updated_at: Date.now() + 5000,
            deleted_at: Date.now() + 5000,
          },
        ],
        word_folders: [
          { word_id: word.id, folder_id: folder.id },
        ],
        review_history: [],
      };

      const { result, serverBundle } = SyncService.mergeSyncBundle(incomingBundle);
      expect(result.success).toBe(true);
      expect(result.foldersDeleted).toBe(1);

      // Verify junction was deleted from SQLite
      const afterJunctions = db.prepare('SELECT * FROM word_folders WHERE folder_id = ?').all(folder.id);
      expect(afterJunctions).toHaveLength(0);
      expect(serverBundle.word_folders).toHaveLength(0);
    });

    it('skips replay for unchanged words while replaying dirty, missing-state, and count-mismatched words', () => {
      const cleanWord = WordService.createWord({
        word: 'clean_word',
        meaning: 'no new reviews',
        level: 'B1',
      });
      const dirtyWord = WordService.createWord({
        word: 'dirty_word',
        meaning: 'receives a new review',
        level: 'B2',
      });
      const missingStateWord = WordService.createWord({
        word: 'missing_state_word',
        meaning: 'learning_states row deleted',
        level: 'C1',
      });
      const mismatchedWord = WordService.createWord({
        word: 'mismatched_word',
        meaning: 'stale review_count',
        level: 'C2',
      });

      StudyService.processReview(cleanWord.id, 'good');
      StudyService.processReview(dirtyWord.id, 'good');
      StudyService.processReview(missingStateWord.id, 'good');
      StudyService.processReview(mismatchedWord.id, 'good');

      // Set sentence_* columns on cleanWord to verify they remain intact
      db.prepare(`
        UPDATE learning_states
        SET sentence_mastery = 3,
            sentence_interval_step = 4,
            sentence_next_review = '2026-09-01T00:00:00.000Z',
            sentence_last_reviewed = '2026-08-01T00:00:00.000Z'
        WHERE word_id = ?
      `).run(cleanWord.id);

      // Remove learning_states row for missingStateWord
      db.prepare('DELETE FROM learning_states WHERE word_id = ?').run(missingStateWord.id);

      // Set stale review_count on mismatchedWord
      db.prepare('UPDATE learning_states SET review_count = 42 WHERE word_id = ?').run(mismatchedWord.id);

      const incomingBundle: SyncBundle = {
        version: 1,
        deviceId: 'remote-mobile',
        exportedAt: new Date().toISOString(),
        words: [],
        folders: [],
        word_folders: [],
        review_history: [
          {
            id: 'rev-dirty-new',
            sync_id: 'sync-rev-dirty-new',
            word_id: dirtyWord.id,
            rating: 'easy',
            mastery_before: 1,
            mastery_after: 2,
            interval_step_before: 1,
            interval_step_after: 3,
            reviewed_at: '2026-08-15T10:00:00.000Z',
          },
        ],
      };

      const replaySpy = vi.spyOn(LearningEngine, 'replayHistory');
      try {
        const { result } = SyncService.mergeSyncBundle(incomingBundle);
        expect(result.success).toBe(true);
        expect(result.reviewsMerged).toBe(1);
        // Only dirtyWord, missingStateWord, and mismatchedWord should be replayed; cleanWord skipped
        expect(replaySpy).toHaveBeenCalledTimes(3);
      } finally {
        replaySpy.mockRestore();
      }

      const cleanRow = db.prepare('SELECT * FROM learning_states WHERE word_id = ?').get(cleanWord.id) as any;
      expect(cleanRow.review_count).toBe(1);
      expect(cleanRow.sentence_mastery).toBe(3);
      expect(cleanRow.sentence_interval_step).toBe(4);
      expect(cleanRow.sentence_next_review).toBe('2026-09-01T00:00:00.000Z');
      expect(cleanRow.sentence_last_reviewed).toBe('2026-08-01T00:00:00.000Z');

      const dirtyRow = db.prepare('SELECT * FROM learning_states WHERE word_id = ?').get(dirtyWord.id) as any;
      expect(dirtyRow.review_count).toBe(2);

      const missingRow = db.prepare('SELECT * FROM learning_states WHERE word_id = ?').get(missingStateWord.id) as any;
      expect(missingRow).toBeDefined();
      expect(missingRow.review_count).toBe(1);

      const mismatchedRow = db.prepare('SELECT * FROM learning_states WHERE word_id = ?').get(mismatchedWord.id) as any;
      expect(mismatchedRow.review_count).toBe(1);
    });

    it('assembles serverBundle in memory without a second exportSyncBundle call and matches exportSyncBundle exactly', () => {
      const f1 = FolderService.createFolder('Alpha', '#3b82f6');
      const f2 = FolderService.createFolder('Beta', '#10b981');
      const w1 = WordService.createWord({
        word: 'alpha_word',
        meaning: 'first word',
        level: 'A2',
        part_of_speech: 'noun',
        folderIds: [f1.id],
      });
      const w2 = WordService.createWord({
        word: 'beta_word',
        meaning: 'second word',
        level: 'B1',
        folderIds: [f1.id, f2.id],
      });
      StudyService.processReview(w1.id, 'good');

      const incomingBundle: SyncBundle = {
        version: 1,
        deviceId: 'remote-mobile',
        exportedAt: new Date().toISOString(),
        words: [
          {
            id: w1.id,
            sync_id: w1.sync_id,
            word: 'alpha_word',
            meaning: 'first word updated',
            level: 'B2',
            part_of_speech: '',
            example_sentence: 'An alpha example.',
            created_at: w1.created_at,
            updated_at: Date.now() + 10_000,
            deleted_at: null,
          },
          {
            id: 'remote-w3',
            sync_id: 'sync-remote-w3',
            word: 'gamma_word',
            meaning: 'third word',
            level: 'C1',
            created_at: '2025-01-01T00:00:00.000Z',
            updated_at: Date.now() + 5_000,
            deleted_at: null,
          },
        ],
        folders: [
          {
            id: f2.id,
            sync_id: f2.sync_id,
            name: f2.name,
            color: f2.color,
            wordCount: 99, // Must be normalized to 0 in serverBundle
            created_at: f2.created_at,
            updated_at: Date.now() + 10_000,
            deleted_at: Date.now() + 10_000,
          },
          {
            id: 'remote-f3',
            sync_id: 'sync-remote-f3',
            name: 'Gamma Folder',
            color: '',
            wordCount: 5,
            created_at: '2025-01-01T00:00:00.000Z',
            updated_at: Date.now() + 5_000,
            deleted_at: null,
          },
        ],
        word_folders: [
          { word_id: w1.id, folder_id: 'remote-f3' },
          { word_id: 'remote-w3', folder_id: 'remote-f3' },
          { word_id: w2.id, folder_id: f2.id }, // Deleted folder -> filtered out
        ],
        review_history: [
          {
            id: 'rev-early',
            sync_id: 'sync-rev-early',
            word_id: 'remote-w3',
            rating: 'good',
            mastery_before: 0,
            mastery_after: 1,
            interval_step_before: 0,
            interval_step_after: 1,
            reviewed_at: '2025-02-01T10:00:00.000Z',
          },
          {
            id: 'rev-sent',
            sync_id: 'sync-rev-sent',
            word_id: w1.id,
            rating: 'easy',
            mode: 'sentences',
            mastery_before: 0,
            mastery_after: 2,
            interval_step_before: 0,
            interval_step_after: 2,
            reviewed_at: '2026-11-01T10:00:00.000Z',
          },
        ],
      };

      const exportSpy = vi.spyOn(SyncService, 'exportSyncBundle');
      let serverBundle: SyncBundle;
      try {
        ({ serverBundle } = SyncService.mergeSyncBundle(incomingBundle));
        // Must only be called once (initial local read), never a second time after commit
        expect(exportSpy).toHaveBeenCalledTimes(1);
      } finally {
        exportSpy.mockRestore();
      }

      const freshExport = SyncService.exportSyncBundle();
      expect({ ...serverBundle, exportedAt: '' }).toEqual({
        ...freshExport,
        exportedAt: '',
      });
    });

    it('executes 0 SQLite write statements on a 0-change sync and only delta writes on incremental sync', () => {
      const f1 = FolderService.createFolder('Core', '#3b82f6');
      const f2 = FolderService.createFolder('Extra', '#10b981');
      const words = [];
      for (let i = 0; i < 30; i++) {
        const w = WordService.createWord({
          word: `word_${i}`,
          meaning: `meaning_${i}`,
          level: 'B1',
          folderIds: [f1.id],
        });
        StudyService.processReview(w.id, 'good');
        words.push(w);
      }

      // Set custom sentence_* fields on an untouched word
      const untouchedWord = words[1];
      db.prepare(`
        UPDATE learning_states
        SET sentence_mastery = 4,
            sentence_interval_step = 5,
            sentence_next_review = '2027-01-01T00:00:00.000Z',
            sentence_last_reviewed = '2026-06-01T00:00:00.000Z'
        WHERE word_id = ?
      `).run(untouchedWord.id);

      const countWriteRuns = (fn: () => void): number => {
        let writeCount = 0;
        const origPrepare = db.prepare.bind(db);
        const spy = vi.spyOn(db, 'prepare').mockImplementation(((sql: string) => {
          const stmt = origPrepare(sql);
          const trimmed = sql.trim().toUpperCase();
          if (
            trimmed.startsWith('INSERT') ||
            trimmed.startsWith('UPDATE') ||
            trimmed.startsWith('DELETE')
          ) {
            const origRun = stmt.run.bind(stmt);
            stmt.run = ((...args: any[]) => {
              writeCount++;
              return origRun(...args);
            }) as typeof stmt.run;
          }
          return stmt;
        }) as typeof db.prepare);

        try {
          fn();
        } finally {
          spy.mockRestore();
        }
        return writeCount;
      };

      // 1. 0-change sync must execute 0 SQLite writes
      const identicalBundle = SyncService.exportSyncBundle();
      const zeroChangeWrites = countWriteRuns(() => {
        const { result } = SyncService.mergeSyncBundle(identicalBundle);
        expect(result.wordsAdded).toBe(0);
        expect(result.wordsUpdated).toBe(0);
        expect(result.reviewsMerged).toBe(0);
      });
      expect(zeroChangeWrites).toBe(0);

      // 2. Incremental sync: 1 updated word, 1 new review, 1 folder reassignment (f1 -> f2)
      const targetWord = words[0];
      const deltaBundle: SyncBundle = {
        ...identicalBundle,
        words: identicalBundle.words.map((w) =>
          w.id === targetWord.id
            ? { ...w, meaning: 'updated_meaning', updated_at: w.updated_at + 10_000 }
            : w
        ),
        word_folders: identicalBundle.word_folders.map((wf) =>
          wf.word_id === targetWord.id ? { word_id: targetWord.id, folder_id: f2.id } : wf
        ),
        review_history: [
          ...identicalBundle.review_history,
          {
            id: 'rev-delta-1',
            sync_id: 'sync-rev-delta-1',
            word_id: targetWord.id,
            rating: 'easy',
            mode: 'words',
            mastery_before: 1,
            mastery_after: 2,
            interval_step_before: 1,
            interval_step_after: 3,
            reviewed_at: '2026-12-01T10:00:00.000Z',
          },
        ],
      };

      const incrementalWrites = countWriteRuns(() => {
        const { result } = SyncService.mergeSyncBundle(deltaBundle);
        expect(result.wordsUpdated).toBe(1);
        expect(result.reviewsMerged).toBe(1);
      });

      // Exact delta: 1 word upsert + 1 review insert + 1 wf delete + 1 wf insert + 1 learning_state upsert = 5
      expect(incrementalWrites).toBe(5);

      // Untouched word's sentence_* columns must remain intact
      const untouchedState = db
        .prepare('SELECT * FROM learning_states WHERE word_id = ?')
        .get(untouchedWord.id) as any;
      expect(untouchedState.sentence_mastery).toBe(4);
      expect(untouchedState.sentence_interval_step).toBe(5);
      expect(untouchedState.sentence_next_review).toBe('2027-01-01T00:00:00.000Z');
      expect(untouchedState.sentence_last_reviewed).toBe('2026-06-01T00:00:00.000Z');
    });
  });

  describe('HTTP Sync Routes (/api/sync)', () => {
    let server: Server;
    let baseUrl: string;

    beforeEach(async () => {
      const app = createApp();
      await new Promise<void>((resolve) => {
        server = app.listen(0, '127.0.0.1', () => {
          const port = (server.address() as AddressInfo).port;
          baseUrl = `http://127.0.0.1:${port}`;
          resolve();
        });
      });
    });

    afterEach(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    it('POST /api/sync accepts bundle and returns merged results', async () => {
      WordService.createWord({ word: 'server_word', meaning: 'meaning1', level: 'B1' });

      const incomingBundle: SyncBundle = {
        version: 1,
        deviceId: 'client-node',
        exportedAt: new Date().toISOString(),
        words: [
          {
            id: 'client-w1',
            sync_id: 'sync-cw1',
            word: 'client_word',
            meaning: 'meaning2',
            level: 'A1',
            created_at: new Date().toISOString(),
            updated_at: Date.now(),
            deleted_at: null,
          },
        ],
        folders: [],
        word_folders: [],
        review_history: [],
      };

      const res = await fetch(`${baseUrl}/api/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bundle: incomingBundle }),
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.result.wordsAdded).toBe(1);
      expect(json.serverBundle.words).toHaveLength(2);
    });

    it('POST /api/sync rejects invalid or corrupted bundles with 400', async () => {
      const res = await fetch(`${baseUrl}/api/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bundle: { version: 99 } }),
      });

      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error).toBeDefined();
    });

    it('GET /api/sync/bundle returns current server sync bundle', async () => {
      WordService.createWord({ word: 'export_me', meaning: 'to be exported', level: 'A2' });

      const res = await fetch(`${baseUrl}/api/sync/bundle`);
      expect(res.status).toBe(200);
      const bundle = await res.json();
      expect(bundle.version).toBe(1);
      expect(bundle.words.some((w: any) => w.word === 'export_me')).toBe(true);
    });

    it('rejects CORS requests from RFC 1918 and .local origins in default localhost mode', async () => {
      const blockedOrigins = [
        'http://192.168.1.150:5173',
        'http://192.168.1.99:8080',
        'http://my-pc.local:3001',
        'http://untrusted-peer.local:9000',
      ];

      for (const origin of blockedOrigins) {
        const exportRes = await fetch(`${baseUrl}/api/data/export`, {
          headers: { Origin: origin },
        });
        expect(exportRes.status).toBe(403);
        expect(exportRes.headers.get('access-control-allow-origin')).toBeNull();

        const preflightRes = await fetch(`${baseUrl}/api/data/import`, {
          method: 'OPTIONS',
          headers: {
            Origin: origin,
            'Access-Control-Request-Method': 'POST',
            'Access-Control-Request-Headers': 'content-type,x-confirm-replace',
          },
        });
        expect(preflightRes.status).toBe(403);
        expect(preflightRes.headers.get('access-control-allow-origin')).toBeNull();
        expect(preflightRes.headers.get('access-control-allow-headers')).toBeNull();

        const postWordRes = await fetch(`${baseUrl}/api/words`, {
          method: 'POST',
          headers: {
            Origin: origin,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ word: 'blocked', meaning: 'should fail', level: 'A1' }),
        });
        expect(postWordRes.status).toBe(403);
        expect(postWordRes.headers.get('access-control-allow-origin')).toBeNull();
      }
    });

    it('allows X-Confirm-Replace in CORS preflight for localhost origins in ALLOWED_ORIGINS', async () => {
      const preflightRes = await fetch(`${baseUrl}/api/data/import`, {
        method: 'OPTIONS',
        headers: {
          Origin: 'http://localhost:5173',
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'content-type,x-confirm-replace',
        },
      });
      expect(preflightRes.status).toBe(204);
      expect(preflightRes.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
      const allowedHeaders = preflightRes.headers.get('access-control-allow-headers') || '';
      expect(allowedHeaders.toLowerCase()).toContain('content-type');
      expect(allowedHeaders.toLowerCase()).toContain('x-confirm-replace');
    });

    it('rejects CORS requests from untrusted public origins', async () => {
      const res = await fetch(`${baseUrl}/api/sync/bundle`, {
        headers: { Origin: 'http://malicious-website.com' },
      });
      expect(res.status).toBe(403);
    });

    it('allows CORS requests from Capacitor Android/iOS origins (https://localhost, capacitor://localhost) and returns LAN info on /api/sync/info', async () => {
      for (const origin of ['https://localhost', 'http://localhost', 'capacitor://localhost', 'ionic://localhost']) {
        const healthRes = await fetch(`${baseUrl}/api/health`, {
          headers: { Origin: origin },
        });
        expect(healthRes.status).toBe(200);
        expect(healthRes.headers.get('access-control-allow-origin')).toBe(origin);
        expect(await healthRes.json()).toEqual({ status: 'ok' });

        const infoRes = await fetch(`${baseUrl}/api/sync/info`, {
          headers: { Origin: origin },
        });
        expect(infoRes.status).toBe(200);
        const body = await infoRes.json();
        expect(body.status).toBe('ok');
        expect(body.port).toBe(3001);
        expect('lanIp' in body).toBe(true);
        expect('peerUrl' in body).toBe(true);
      }
    });
  });

  describe('HTTP Sync Routes in LAN mode (createApp({ lanMode: true }))', () => {
    let server: Server;
    let baseUrl: string;

    beforeEach(async () => {
      const app = createApp({ lanMode: true });
      await new Promise<void>((resolve) => {
        server = app.listen(0, '127.0.0.1', () => {
          const port = (server.address() as AddressInfo).port;
          baseUrl = `http://127.0.0.1:${port}`;
          resolve();
        });
      });
    });

    afterEach(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    it('rejects arbitrary RFC 1918 and .local origins and only allows the host LAN IP on expected app ports', async () => {
      const hostLanIp = getLanIpAddress();
      const untrustedRfc1918 = hostLanIp === '192.168.1.150' ? '192.168.1.151' : '192.168.1.150';
      const rejectedLanOrigins = [
        `http://${untrustedRfc1918}:5173`,
        'http://10.254.254.5:3001',
        'http://172.16.254.10:4173',
        'http://my-pc.local:3001',
      ];

      for (const origin of rejectedLanOrigins) {
        const res = await fetch(`${baseUrl}/api/health`, {
          headers: { Origin: origin },
        });
        expect(res.status).toBe(403);
        expect(res.headers.get('access-control-allow-origin')).toBeNull();
      }

      if (hostLanIp) {
        for (const port of ['3001', '4173', '5173']) {
          const hostOrigin = `http://${hostLanIp}:${port}`;
          const res = await fetch(`${baseUrl}/api/health`, {
            headers: { Origin: hostOrigin },
          });
          expect(res.status).toBe(200);
          expect(res.headers.get('access-control-allow-origin')).toBe(hostOrigin);
        }
      }
    });

    it('rejects invalid IPv4 octets, unexpected ports, and public origins even in LAN mode', async () => {
      const rejectedOrigins = [
        'http://192.168.1.999:5173',
        'http://192.168.256.1:3001',
        'http://192.168.1.99:8080',
        'http://untrusted-peer.local:9000',
        'http://192.168.1.150',
        'http://malicious-website.com:5173',
      ];

      for (const origin of rejectedOrigins) {
        const res = await fetch(`${baseUrl}/api/sync/bundle`, {
          headers: { Origin: origin },
        });
        expect(res.status).toBe(403);
        expect(res.headers.get('access-control-allow-origin')).toBeNull();
      }
    });

    it('excludes X-Confirm-Replace from LAN cross-origin preflight while allowing it for localhost', async () => {
      const allowedLanOrigin = 'http://192.168.1.150:5173';
      const customApp = createApp({
        lanMode: true,
        allowedLanOrigins: [allowedLanOrigin],
      });
      let customServer!: Server;
      let customBaseUrl = '';
      await new Promise<void>((resolve) => {
        customServer = customApp.listen(0, '127.0.0.1', () => {
          const port = (customServer.address() as AddressInfo).port;
          customBaseUrl = `http://127.0.0.1:${port}`;
          resolve();
        });
      });

      try {
        const lanPreflight = await fetch(`${customBaseUrl}/api/data/import`, {
          method: 'OPTIONS',
          headers: {
            Origin: allowedLanOrigin,
            'Access-Control-Request-Method': 'POST',
            'Access-Control-Request-Headers': 'content-type,x-confirm-replace',
          },
        });
        expect(lanPreflight.status).toBe(204);
        expect(lanPreflight.headers.get('access-control-allow-origin')).toBe(allowedLanOrigin);
        const lanAllowedHeaders = (lanPreflight.headers.get('access-control-allow-headers') || '').toLowerCase();
        expect(lanAllowedHeaders).toContain('content-type');
        expect(lanAllowedHeaders).not.toContain('x-confirm-replace');

        const localPreflight = await fetch(`${customBaseUrl}/api/data/import`, {
          method: 'OPTIONS',
          headers: {
            Origin: 'http://localhost:5173',
            'Access-Control-Request-Method': 'POST',
            'Access-Control-Request-Headers': 'content-type,x-confirm-replace',
          },
        });
        expect(localPreflight.status).toBe(204);
        const localAllowedHeaders = (localPreflight.headers.get('access-control-allow-headers') || '').toLowerCase();
        expect(localAllowedHeaders).toContain('x-confirm-replace');
      } finally {
        await new Promise<void>((resolve) => customServer.close(() => resolve()));
      }
    });

    it('supports explicit allowedLanOrigins allowlist when configured', async () => {
      const customApp = createApp({
        lanMode: true,
        allowedLanOrigins: ['http://192.168.1.50:5173'],
      });
      let customServer: Server;
      let customBaseUrl = '';
      await new Promise<void>((resolve) => {
        customServer = customApp.listen(0, '127.0.0.1', () => {
          const port = (customServer.address() as AddressInfo).port;
          customBaseUrl = `http://127.0.0.1:${port}`;
          resolve();
        });
      });

      try {
        const allowedRes = await fetch(`${customBaseUrl}/api/health`, {
          headers: { Origin: 'http://192.168.1.50:5173' },
        });
        expect(allowedRes.status).toBe(200);
        expect(allowedRes.headers.get('access-control-allow-origin')).toBe('http://192.168.1.50:5173');

        const blockedRes = await fetch(`${customBaseUrl}/api/health`, {
          headers: { Origin: 'http://192.168.1.51:5173' },
        });
        expect(blockedRes.status).toBe(403);
        expect(blockedRes.headers.get('access-control-allow-origin')).toBeNull();
      } finally {
        await new Promise<void>((resolve) => customServer.close(() => resolve()));
      }
    });
  });

  describe('Bidirectional Exchange (IndexedDB <-> SQLite)', () => {
    it('synchronizes data bi-directionally between mobile IndexedDB and desktop SQLite', async () => {
      // 1. Setup isolated in-memory IndexedDB client repository
      const testFactory = createInMemoryIDBFactory();
      const adapter = new IndexedDbAdapter(`test_sync_${generateId()}`, 1, testFactory);
      const clientRepo = new LocalRepository(adapter);

      // 2. Client creates a word and processes a review
      const clientWord = await clientRepo.createWord({
        word: 'client_vocab',
        meaning: 'learned on mobile',
        level: 'B1',
      });
      await clientRepo.processReview(clientWord.id, 'good');

      // 3. Server creates a word in SQLite
      const serverWord = WordService.createWord({
        word: 'server_vocab',
        meaning: 'created on desktop',
        level: 'C1',
      });

      // 4. Client exports sync bundle
      const clientBundle = await clientRepo.exportSyncBundle();
      expect(clientBundle.words).toHaveLength(1);
      expect(clientBundle.review_history).toHaveLength(1);

      // 5. Server receives client bundle and merges it
      const { result: serverMergeResult, serverBundle } = SyncService.mergeSyncBundle(clientBundle);
      expect(serverMergeResult.wordsAdded).toBe(1);
      expect(serverMergeResult.reviewsMerged).toBe(1);

      // 6. Client receives serverBundle and merges it into IndexedDB
      const clientMergeResult = await clientRepo.mergeSyncBundle(serverBundle);
      expect(clientMergeResult.wordsAdded).toBe(1); // Added server_vocab

      // 7. Verify both nodes are in full sync
      const finalClientWords = await clientRepo.getWords();
      const finalServerWords = WordService.getWords();

      expect(finalClientWords).toHaveLength(2);
      expect(finalServerWords).toHaveLength(2);

      const clientWordNames = finalClientWords.map((w) => w.word).sort();
      const serverWordNames = finalServerWords.map((w) => w.word).sort();
      expect(clientWordNames).toEqual(['client_vocab', 'server_vocab']);
      expect(serverWordNames).toEqual(['client_vocab', 'server_vocab']);
    });

    it('propagates folder membership removals (word_folders) via LWW without resurrecting removed links', async () => {
      const testFactory = createInMemoryIDBFactory();
      const adapter = new IndexedDbAdapter(`test_wf_lww_${generateId()}`, 1, testFactory);
      const clientRepo = new LocalRepository(adapter);

      // 1. Desktop creates a folder and a word inside that folder
      const folder = FolderService.createFolder('IELTS', '#f59e0b');
      const word = WordService.createWord({
        word: 'coherent',
        meaning: 'logical and consistent',
        level: 'C1',
        folderIds: [folder.id],
      });

      // 2. Initial sync to Mobile
      const initialServerBundle = SyncService.exportSyncBundle();
      await clientRepo.mergeSyncBundle(initialServerBundle);

      let mobileWords = await clientRepo.getWords({ folderId: folder.id });
      expect(mobileWords).toHaveLength(1);

      // 3. On Mobile, remove the word from the folder (slightly later timestamp)
      await new Promise((r) => setTimeout(r, 15));
      const mobileWord = (await clientRepo.getWords())[0];
      await clientRepo.removeWordFromFolder(mobileWord.id, folder.id);

      // Verify removed on Mobile
      mobileWords = await clientRepo.getWords({ folderId: folder.id });
      expect(mobileWords).toHaveLength(0);

      // 4. Sync Mobile -> Desktop -> Mobile
      const mobileBundle = await clientRepo.exportSyncBundle();
      const { serverBundle } = SyncService.mergeSyncBundle(mobileBundle);
      await clientRepo.mergeSyncBundle(serverBundle);

      // 5. Neither Desktop nor Mobile should resurrect the removed word_folders link
      const desktopWordsInFolder = WordService.getWords({ folderId: folder.id });
      expect(desktopWordsInFolder).toHaveLength(0);

      const mobileWordsInFolderAfterSync = await clientRepo.getWords({ folderId: folder.id });
      expect(mobileWordsInFolderAfterSync).toHaveLength(0);
    });

    it('filters orphaned word_folders and reviews on client IndexedDB smart merge', async () => {
      const testFactory = createInMemoryIDBFactory();
      const adapter = new IndexedDbAdapter(`test_orphan_${generateId()}`, 1, testFactory);
      const clientRepo = new LocalRepository(adapter);

      const word = await clientRepo.createWord({
        word: 'catalyst',
        meaning: 'substance that increases rate of reaction',
        level: 'C1',
      });
      const folder = await clientRepo.createFolder('Chemistry', '#06b6d4');

      const incomingBundle: SyncBundle = {
        version: 1,
        deviceId: 'server-desktop',
        exportedAt: new Date().toISOString(),
        words: [],
        folders: [],
        word_folders: [
          { word_id: word.id, folder_id: folder.id },
          { word_id: 'unknown-word', folder_id: folder.id },
          { word_id: word.id, folder_id: 'unknown-folder' },
        ],
        review_history: [
          {
            id: 'rev-client-valid',
            sync_id: 'sync-rev-c-valid',
            word_id: word.id,
            rating: 'good',
            mastery_before: 0,
            mastery_after: 1,
            interval_step_before: 0,
            interval_step_after: 1,
            reviewed_at: new Date().toISOString(),
          },
          {
            id: 'rev-client-orphan',
            sync_id: 'sync-rev-c-orphan',
            word_id: 'unknown-word',
            rating: 'again',
            mastery_before: 0,
            mastery_after: 0,
            interval_step_before: 0,
            interval_step_after: 0,
            reviewed_at: new Date().toISOString(),
          },
        ],
      };

      const mergeResult = await clientRepo.mergeSyncBundle(incomingBundle);
      expect(mergeResult.success).toBe(true);

      const savedWordFolders = await adapter.getAll('word_folders');
      expect(savedWordFolders).toHaveLength(1);

      const savedReviews = await adapter.getAll('review_history');
      expect(savedReviews).toHaveLength(1);
    });

    it('preserves separate word and sentence mastery states across SyncService.mergeSyncBundle and handles legacy mode-less records', () => {
      const word = WordService.createWord({
        word: 'resilient',
        meaning: 'able to recover quickly',
        level: 'C1',
        example_sentence: 'She remained resilient under pressure.',
        example_translation: 'She recovered quickly under pressure.',
      });

      const incomingBundle: SyncBundle = {
        version: 1,
        deviceId: 'remote-mobile',
        exportedAt: '2026-03-05T00:00:00.000Z',
        words: [word],
        folders: [],
        word_folders: [],
        review_history: [
          // Legacy mode-less record (defaults to 'words')
          {
            id: 'sync-r1',
            sync_id: 'sync-r1',
            word_id: word.id,
            rating: 'good',
            mastery_before: 0,
            mastery_after: 1,
            interval_step_before: 0,
            interval_step_after: 1,
            reviewed_at: '2026-01-01T10:00:00.000Z',
          },
          {
            id: 'sync-r2',
            sync_id: 'sync-r2',
            word_id: word.id,
            rating: 'good',
            mode: 'words',
            mastery_before: 1,
            mastery_after: 2,
            interval_step_before: 1,
            interval_step_after: 2,
            reviewed_at: '2026-01-05T10:00:00.000Z',
          },
          {
            id: 'sync-r3',
            sync_id: 'sync-r3',
            word_id: word.id,
            rating: 'good',
            mode: 'words',
            mastery_before: 2,
            mastery_after: 3,
            interval_step_before: 2,
            interval_step_after: 3,
            reviewed_at: '2026-01-12T10:00:00.000Z',
          },
          {
            id: 'sync-r4',
            sync_id: 'sync-r4',
            word_id: word.id,
            rating: 'good',
            mode: 'words',
            mastery_before: 3,
            mastery_after: 3,
            interval_step_before: 3,
            interval_step_after: 4,
            reviewed_at: '2026-01-27T10:00:00.000Z',
          },
          {
            id: 'sync-r5-sent',
            sync_id: 'sync-r5-sent',
            word_id: word.id,
            rating: 'again',
            mode: 'sentences',
            mastery_before: 0,
            mastery_after: 1,
            interval_step_before: 0,
            interval_step_after: 0,
            reviewed_at: '2026-02-02T10:00:00.000Z',
          },
          {
            id: 'sync-r6',
            sync_id: 'sync-r6',
            word_id: word.id,
            rating: 'good',
            mode: 'words',
            mastery_before: 3,
            mastery_after: 4,
            interval_step_before: 4,
            interval_step_after: 5,
            reviewed_at: '2026-03-01T10:00:00.000Z',
          },
        ],
      };

      const { result, serverBundle } = SyncService.mergeSyncBundle(incomingBundle);
      expect(result.success).toBe(true);
      expect(result.reviewsMerged).toBe(6);

      const updated = WordService.getWordById(word.id)!;
      expect(updated.learning_state.mastery).toBe(4);
      expect(updated.learning_state.interval_step).toBe(5);
      expect(updated.learning_state.sentence_mastery).toBe(1);
      expect(updated.learning_state.sentence_interval_step).toBe(0);
      expect(updated.learning_state.sentence_last_reviewed).toBe('2026-02-02T10:00:00.000Z');

      // Re-exported bundle carries normalized mode on all review_history rows
      const exportedSent = serverBundle.review_history.find((r) => r.sync_id === 'sync-r5-sent');
      const exportedLegacy = serverBundle.review_history.find((r) => r.sync_id === 'sync-r1');
      expect(exportedSent?.mode).toBe('sentences');
      expect(exportedLegacy?.mode).toBe('words');
    });
  });
});
