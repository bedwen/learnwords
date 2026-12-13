import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { initializeSchema } from '../server/db/schema';
import { createTestDatabase } from '../server/db/connection';
import { nanoid } from 'nanoid';

/** Helper: current ISO datetime string for test inserts */
function now(): string {
  return new Date().toISOString();
}

/** Helper: insert a learning state with default new-word values */
function insertLearningState(db: Database.Database, wordId: string): string {
  const id = nanoid();
  db.prepare(
    `INSERT INTO learning_states
      (id, word_id, mastery, interval_step, next_review, review_count, correct_count, wrong_count, consecutive_correct)
      VALUES (?, ?, 0, 0, ?, 0, 0, 0, 0)`,
  ).run(id, wordId, now());
  return id;
}

describe('Database Schema', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = createTestDatabase();
    initializeSchema(db);
  });

  afterEach(() => {
    db.close();
  });

  describe('Table creation', () => {
    it('should create words table', () => {
      const tables = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='words'")
        .all();
      expect(tables).toHaveLength(1);
    });

    it('should create learning_states table', () => {
      const tables = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='learning_states'")
        .all();
      expect(tables).toHaveLength(1);
    });

    it('should create review_history table', () => {
      const tables = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='review_history'")
        .all();
      expect(tables).toHaveLength(1);
    });

    it('should be idempotent (safe to call multiple times)', () => {
      expect(() => initializeSchema(db)).not.toThrow();
    });

    it('should safely migrate legacy tables missing sync_id or deleted_at without throwing', () => {
      const legacyDb = createTestDatabase();
      try {
        legacyDb.exec(`
          CREATE TABLE words (
            id TEXT PRIMARY KEY,
            word TEXT NOT NULL,
            meaning TEXT NOT NULL,
            level TEXT NOT NULL,
            created_at DATETIME DEFAULT (datetime('now')),
            updated_at DATETIME DEFAULT (datetime('now'))
          );
          CREATE TABLE folders (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            color TEXT NOT NULL DEFAULT '#94a3b8',
            created_at DATETIME DEFAULT (datetime('now')),
            updated_at DATETIME DEFAULT (datetime('now'))
          );
          CREATE TABLE review_history (
            id TEXT PRIMARY KEY,
            word_id TEXT NOT NULL,
            rating TEXT NOT NULL,
            mastery_before INTEGER NOT NULL,
            mastery_after INTEGER NOT NULL,
            interval_step_before INTEGER NOT NULL,
            interval_step_after INTEGER NOT NULL,
            reviewed_at DATETIME DEFAULT (datetime('now'))
          );
        `);

        legacyDb.exec(`
          INSERT INTO words (id, word, meaning, level) VALUES ('legacy-w1', 'tenacious', 'persistent', 'C1');
          INSERT INTO review_history (id, word_id, rating, mastery_before, mastery_after, interval_step_before, interval_step_after)
          VALUES ('legacy-r1', 'legacy-w1', 'good', 0, 1, 0, 1);
        `);

        expect(() => initializeSchema(legacyDb)).not.toThrow();

        const wordCols = (legacyDb.prepare('PRAGMA table_info(words)').all() as { name: string }[]).map((c) => c.name);
        expect(wordCols).toContain('sync_id');
        expect(wordCols).toContain('deleted_at');

        const folderCols = (legacyDb.prepare('PRAGMA table_info(folders)').all() as { name: string }[]).map((c) => c.name);
        expect(folderCols).toContain('sync_id');
        expect(folderCols).toContain('deleted_at');

        const reviewCols = (legacyDb.prepare('PRAGMA table_info(review_history)').all() as { name: string }[]).map((c) => c.name);
        expect(reviewCols).toContain('sync_id');
        expect(reviewCols).toContain('mode');

        const legacyRow = legacyDb.prepare('SELECT mode FROM review_history WHERE id = ?').get('legacy-r1') as { mode: string };
        expect(legacyRow.mode).toBe('words');

        const legacyIndexes = (
          legacyDb.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_%'").all() as Array<{ name: string }>
        ).map((i) => i.name);
        expect(legacyIndexes).toContain('idx_words_word_nocase_active');
        expect(legacyIndexes).toContain('idx_review_history_word_id_mode');
      } finally {
        legacyDb.close();
      }
    });
  });

  describe('Words table', () => {
    it('should have all required columns', () => {
      const columns = db.prepare('PRAGMA table_info(words)').all() as Array<{
        name: string;
        type: string;
        notnull: number;
      }>;
      const columnNames = columns.map((c) => c.name);

      expect(columnNames).toContain('id');
      expect(columnNames).toContain('word');
      expect(columnNames).toContain('meaning');
      expect(columnNames).toContain('level');
      expect(columnNames).toContain('part_of_speech');
      expect(columnNames).toContain('example_sentence');
      expect(columnNames).toContain('example_translation');
      expect(columnNames).toContain('notes');
      expect(columnNames).toContain('created_at');
      expect(columnNames).toContain('updated_at');
    });

    it('should enforce NOT NULL on required fields', () => {
      expect(() => {
        db.prepare('INSERT INTO words (id, word, meaning, level) VALUES (?, ?, ?, ?)')
          .run(nanoid(), 'test', 'test meaning', 'B1');
      }).not.toThrow();

      expect(() => {
        db.prepare('INSERT INTO words (id, word, meaning) VALUES (?, ?, ?)')
          .run(nanoid(), 'test', 'test meaning');
      }).toThrow();
    });

    it('should enforce valid CEFR levels', () => {
      const validLevels = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

      for (const level of validLevels) {
        expect(() => {
          db.prepare('INSERT INTO words (id, word, meaning, level) VALUES (?, ?, ?, ?)')
            .run(nanoid(), `word_${level}`, 'meaning', level);
        }).not.toThrow();
      }

      expect(() => {
        db.prepare('INSERT INTO words (id, word, meaning, level) VALUES (?, ?, ?, ?)')
          .run(nanoid(), 'invalid', 'meaning', 'A3');
      }).toThrow();

      expect(() => {
        db.prepare('INSERT INTO words (id, word, meaning, level) VALUES (?, ?, ?, ?)')
          .run(nanoid(), 'invalid', 'meaning', 'INVALID');
      }).toThrow();
    });

    it('should allow NULL for optional fields', () => {
      expect(() => {
        db.prepare(
          'INSERT INTO words (id, word, meaning, level) VALUES (?, ?, ?, ?)',
        ).run(nanoid(), 'test', 'meaning', 'B1');
      }).not.toThrow();
    });
  });

  describe('Learning states table', () => {
    let wordId: string;

    beforeEach(() => {
      wordId = nanoid();
      db.prepare('INSERT INTO words (id, word, meaning, level) VALUES (?, ?, ?, ?)')
        .run(wordId, 'test', 'test meaning', 'B1');
    });

    it('should have all required columns', () => {
      const columns = db.prepare('PRAGMA table_info(learning_states)').all() as Array<{
        name: string;
      }>;
      const columnNames = columns.map((c) => c.name);

      expect(columnNames).toContain('id');
      expect(columnNames).toContain('word_id');
      expect(columnNames).toContain('mastery');
      expect(columnNames).toContain('interval_step');
      expect(columnNames).toContain('next_review');
      expect(columnNames).toContain('last_reviewed');
      expect(columnNames).toContain('review_count');
      expect(columnNames).toContain('correct_count');
      expect(columnNames).toContain('wrong_count');
      expect(columnNames).toContain('consecutive_correct');
    });

    it('should enforce UNIQUE on word_id (1:1 relationship)', () => {
      insertLearningState(db, wordId);

      expect(() => {
        insertLearningState(db, wordId);
      }).toThrow();
    });

    it('should enforce foreign key on word_id', () => {
      expect(() => {
        insertLearningState(db, 'nonexistent_word_id');
      }).toThrow();
    });

    it('should accept valid default values for new word', () => {
      const id = insertLearningState(db, wordId);

      const state = db.prepare('SELECT * FROM learning_states WHERE id = ?').get(id) as Record<string, unknown>;
      expect(state.mastery).toBe(0);
      expect(state.interval_step).toBe(0);
      expect(state.review_count).toBe(0);
      expect(state.correct_count).toBe(0);
      expect(state.wrong_count).toBe(0);
      expect(state.consecutive_correct).toBe(0);
    });
  });

  describe('Review history table', () => {
    let wordId: string;

    beforeEach(() => {
      wordId = nanoid();
      db.prepare('INSERT INTO words (id, word, meaning, level) VALUES (?, ?, ?, ?)')
        .run(wordId, 'test', 'test meaning', 'B1');
    });

    it('should have all required columns', () => {
      const columns = db.prepare('PRAGMA table_info(review_history)').all() as Array<{
        name: string;
      }>;
      const columnNames = columns.map((c) => c.name);

      expect(columnNames).toContain('id');
      expect(columnNames).toContain('word_id');
      expect(columnNames).toContain('rating');
      expect(columnNames).toContain('mastery_before');
      expect(columnNames).toContain('mastery_after');
      expect(columnNames).toContain('interval_step_before');
      expect(columnNames).toContain('interval_step_after');
      expect(columnNames).toContain('reviewed_at');
    });

    it('should enforce valid rating values', () => {
      const validRatings = ['again', 'hard', 'good', 'easy'];
      for (const rating of validRatings) {
        expect(() => {
          db.prepare(
            'INSERT INTO review_history (id, word_id, rating, mastery_before, mastery_after, interval_step_before, interval_step_after) VALUES (?, ?, ?, 0, 1, 0, 1)',
          ).run(nanoid(), wordId, rating);
        }).not.toThrow();
      }

      expect(() => {
        db.prepare(
          'INSERT INTO review_history (id, word_id, rating, mastery_before, mastery_after, interval_step_before, interval_step_after) VALUES (?, ?, ?, 0, 1, 0, 1)',
        ).run(nanoid(), wordId, 'INVALID');
      }).toThrow();
    });

    it('should enforce foreign key on word_id', () => {
      expect(() => {
        db.prepare(
          'INSERT INTO review_history (id, word_id, rating, mastery_before, mastery_after, interval_step_before, interval_step_after) VALUES (?, ?, ?, 0, 1, 0, 1)',
        ).run(nanoid(), 'nonexistent_word_id', 'good');
      }).toThrow();
    });

    it('should allow multiple reviews per word (1:N)', () => {
      db.prepare(
        'INSERT INTO review_history (id, word_id, rating, mastery_before, mastery_after, interval_step_before, interval_step_after) VALUES (?, ?, ?, 0, 1, 0, 1)',
      ).run(nanoid(), wordId, 'good');

      db.prepare(
        'INSERT INTO review_history (id, word_id, rating, mastery_before, mastery_after, interval_step_before, interval_step_after) VALUES (?, ?, ?, 1, 2, 1, 2)',
      ).run(nanoid(), wordId, 'easy');

      const reviews = db.prepare('SELECT * FROM review_history WHERE word_id = ?').all(wordId);
      expect(reviews).toHaveLength(2);
    });
  });

  describe('CASCADE deletion', () => {
    it('should delete learning_state when word is deleted', () => {
      const wordId = nanoid();
      db.prepare('INSERT INTO words (id, word, meaning, level) VALUES (?, ?, ?, ?)')
        .run(wordId, 'test', 'meaning', 'B1');
      insertLearningState(db, wordId);

      const before = db.prepare('SELECT * FROM learning_states WHERE word_id = ?').all(wordId);
      expect(before).toHaveLength(1);

      db.prepare('DELETE FROM words WHERE id = ?').run(wordId);

      const after = db.prepare('SELECT * FROM learning_states WHERE word_id = ?').all(wordId);
      expect(after).toHaveLength(0);
    });

    it('should delete review_history when word is deleted', () => {
      const wordId = nanoid();
      db.prepare('INSERT INTO words (id, word, meaning, level) VALUES (?, ?, ?, ?)')
        .run(wordId, 'test', 'meaning', 'B1');
      db.prepare(
        'INSERT INTO review_history (id, word_id, rating, mastery_before, mastery_after, interval_step_before, interval_step_after) VALUES (?, ?, ?, 0, 1, 0, 1)',
      ).run(nanoid(), wordId, 'good');
      db.prepare(
        'INSERT INTO review_history (id, word_id, rating, mastery_before, mastery_after, interval_step_before, interval_step_after) VALUES (?, ?, ?, 1, 2, 1, 2)',
      ).run(nanoid(), wordId, 'easy');

      const before = db.prepare('SELECT * FROM review_history WHERE word_id = ?').all(wordId);
      expect(before).toHaveLength(2);

      db.prepare('DELETE FROM words WHERE id = ?').run(wordId);

      const after = db.prepare('SELECT * FROM review_history WHERE word_id = ?').all(wordId);
      expect(after).toHaveLength(0);
    });
  });

  describe('Indexes', () => {
    it('should create all required indexes', () => {
      const indexes = db
        .prepare("SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_%'")
        .all() as Array<{ name: string }>;
      const indexNames = indexes.map((i) => i.name);

      expect(indexNames).toContain('idx_words_word');
      expect(indexNames).toContain('idx_words_word_nocase_active');
      expect(indexNames).toContain('idx_words_level');
      expect(indexNames).toContain('idx_learning_states_word_id');
      expect(indexNames).toContain('idx_learning_states_next_review');
      expect(indexNames).toContain('idx_learning_states_mastery');
      expect(indexNames).toContain('idx_review_history_word_id');
      expect(indexNames).toContain('idx_review_history_reviewed_at');
    });
  });

  describe('Foreign keys enabled', () => {
    it('should have foreign keys enabled', () => {
      const result = db.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number };
      expect(result.foreign_keys).toBe(1);
    });
  });

  describe('One-time Hard recall counter reconciliation', () => {
    it('reconciles historical Hard ratings from review_history without schema changes and runs once', () => {
      const legacyDb = createTestDatabase();
      try {
        // Initialize schema, then reset user_version to 0 to simulate pre-upgrade DB
        initializeSchema(legacyDb);
        legacyDb.pragma('user_version = 0');

        const w1 = nanoid();
        const w2 = nanoid();
        legacyDb
          .prepare('INSERT INTO words (id, word, meaning, level) VALUES (?, ?, ?, ?)')
          .run(w1, 'ephemeral', 'short-lived', 'C1');
        legacyDb
          .prepare('INSERT INTO words (id, word, meaning, level) VALUES (?, ?, ?, ?)')
          .run(w2, 'tenacious', 'persistent', 'C1');

        // Legacy counters where Hard was counted as wrong and reset consecutive_correct
        legacyDb
          .prepare(
            `INSERT INTO learning_states
              (id, word_id, mastery, interval_step, next_review, review_count, correct_count, wrong_count, consecutive_correct)
              VALUES (?, ?, 1, 0, ?, 3, 0, 3, 0)`
          )
          .run(nanoid(), w1, now());
        legacyDb
          .prepare(
            `INSERT INTO learning_states
              (id, word_id, mastery, interval_step, next_review, review_count, correct_count, wrong_count, consecutive_correct)
              VALUES (?, ?, 2, 1, ?, 4, 2, 2, 0)`
          )
          .run(nanoid(), w2, now());

        const insertRev = legacyDb.prepare(
          `INSERT INTO review_history
            (id, word_id, rating, mode, mastery_before, mastery_after, interval_step_before, interval_step_after, reviewed_at)
            VALUES (?, ?, ?, 'words', 0, 1, 0, 0, ?)`
        );
        // w1: 3x hard
        insertRev.run(nanoid(), w1, 'hard', '2025-01-01T10:00:00.000Z');
        insertRev.run(nanoid(), w1, 'hard', '2025-01-02T10:00:00.000Z');
        insertRev.run(nanoid(), w1, 'hard', '2025-01-03T10:00:00.000Z');

        // w2: again, good, good, hard -> 3 recalled, 1 wrong, consecutive 3
        insertRev.run(nanoid(), w2, 'again', '2025-01-01T10:00:00.000Z');
        insertRev.run(nanoid(), w2, 'good', '2025-01-02T10:00:00.000Z');
        insertRev.run(nanoid(), w2, 'good', '2025-01-03T10:00:00.000Z');
        insertRev.run(nanoid(), w2, 'hard', '2025-01-04T10:00:00.000Z');

        initializeSchema(legacyDb);

        const s1 = legacyDb
          .prepare('SELECT correct_count, wrong_count, consecutive_correct FROM learning_states WHERE word_id = ?')
          .get(w1) as { correct_count: number; wrong_count: number; consecutive_correct: number };
        expect(s1).toEqual({ correct_count: 3, wrong_count: 0, consecutive_correct: 3 });

        const s2 = legacyDb
          .prepare('SELECT correct_count, wrong_count, consecutive_correct FROM learning_states WHERE word_id = ?')
          .get(w2) as { correct_count: number; wrong_count: number; consecutive_correct: number };
        expect(s2).toEqual({ correct_count: 3, wrong_count: 1, consecutive_correct: 3 });

        expect(legacyDb.pragma('user_version', { simple: true })).toBe(1);
      } finally {
        legacyDb.close();
      }
    });
  });
});
