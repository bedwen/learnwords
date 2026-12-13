import Database from 'better-sqlite3';
import crypto from 'crypto';

/**
 * Initialize the database schema.
 * Creates tables, indexes, and constraints as specified in docs/database.md.
 * Safe to call multiple times (uses IF NOT EXISTS and dynamic pragma checks).
 */
export function initializeSchema(db: Database.Database): void {
  db.exec(`
    -- Words table: stores vocabulary content
    CREATE TABLE IF NOT EXISTS words (
      id                  TEXT PRIMARY KEY,
      sync_id             TEXT,
      word                TEXT NOT NULL,
      meaning             TEXT NOT NULL,
      level               TEXT NOT NULL CHECK (level IN ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
      part_of_speech      TEXT,
      example_sentence    TEXT,
      example_translation TEXT,
      notes               TEXT,
      created_at          DATETIME NOT NULL DEFAULT (datetime('now')),
      updated_at          DATETIME NOT NULL DEFAULT (datetime('now')),
      deleted_at          DATETIME
    );

    -- Learning states table: current learning state per word (1:1)
    CREATE TABLE IF NOT EXISTS learning_states (
      id                     TEXT PRIMARY KEY,
      word_id                TEXT NOT NULL UNIQUE,
      mastery                INTEGER NOT NULL DEFAULT 0,
      interval_step          INTEGER NOT NULL DEFAULT 0,
      next_review            DATETIME NOT NULL DEFAULT (datetime('now')),
      last_reviewed          DATETIME,
      review_count           INTEGER NOT NULL DEFAULT 0,
      correct_count          INTEGER NOT NULL DEFAULT 0,
      wrong_count            INTEGER NOT NULL DEFAULT 0,
      consecutive_correct    INTEGER NOT NULL DEFAULT 0,
      sentence_mastery       INTEGER NOT NULL DEFAULT 0,
      sentence_interval_step INTEGER NOT NULL DEFAULT 0,
      sentence_next_review   DATETIME NOT NULL DEFAULT (datetime('now')),
      sentence_last_reviewed DATETIME,
      FOREIGN KEY (word_id) REFERENCES words(id) ON DELETE CASCADE
    );

    -- Review history table: every completed study review (1:N)
    CREATE TABLE IF NOT EXISTS review_history (
      id                    TEXT PRIMARY KEY,
      sync_id               TEXT,
      word_id               TEXT NOT NULL,
      rating                TEXT NOT NULL CHECK (rating IN ('again', 'hard', 'good', 'easy')),
      mode                  TEXT NOT NULL DEFAULT 'words' CHECK (mode IN ('words', 'sentences')),
      mastery_before        INTEGER NOT NULL,
      mastery_after         INTEGER NOT NULL,
      interval_step_before  INTEGER NOT NULL,
      interval_step_after   INTEGER NOT NULL,
      reviewed_at           DATETIME NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (word_id) REFERENCES words(id) ON DELETE CASCADE
    );

    -- Folders table: stores named, colored word groups
    CREATE TABLE IF NOT EXISTS folders (
      id         TEXT PRIMARY KEY,
      sync_id    TEXT,
      name       TEXT NOT NULL,
      color      TEXT NOT NULL DEFAULT '#94a3b8',
      created_at DATETIME NOT NULL DEFAULT (datetime('now')),
      updated_at DATETIME NOT NULL DEFAULT (datetime('now')),
      deleted_at DATETIME
    );

    -- Word-folder junction table: many-to-many relationship
    CREATE TABLE IF NOT EXISTS word_folders (
      word_id   TEXT NOT NULL,
      folder_id TEXT NOT NULL,
      PRIMARY KEY (word_id, folder_id),
      FOREIGN KEY (word_id)   REFERENCES words(id)   ON DELETE CASCADE,
      FOREIGN KEY (folder_id) REFERENCES folders(id)  ON DELETE CASCADE
    );

    -- Indexes as specified in docs/database.md
    CREATE INDEX IF NOT EXISTS idx_words_word              ON words(word);
    CREATE INDEX IF NOT EXISTS idx_words_level             ON words(level);
    CREATE INDEX IF NOT EXISTS idx_learning_states_word_id      ON learning_states(word_id);
    CREATE INDEX IF NOT EXISTS idx_learning_states_next_review  ON learning_states(next_review);
    CREATE INDEX IF NOT EXISTS idx_learning_states_mastery      ON learning_states(mastery);
    CREATE INDEX IF NOT EXISTS idx_review_history_word_id       ON review_history(word_id);
    CREATE INDEX IF NOT EXISTS idx_review_history_reviewed_at   ON review_history(reviewed_at);

    -- Folder indexes
    CREATE INDEX IF NOT EXISTS idx_word_folders_word_id   ON word_folders(word_id);
    CREATE INDEX IF NOT EXISTS idx_word_folders_folder_id ON word_folders(folder_id);
  `);

  migrateColumns(db);
  reconcileHardRecallCounters(db);
}

const HARD_RECALL_RECONCILED_USER_VERSION = 1;

/**
 * One-time, schema-preserving counter reconciliation pass.
 * Recomputes correct_count, wrong_count, and consecutive_correct on learning_states
 * from review_history so historical Hard ratings are counted as recalled (rating !== 'again').
 */
export function reconcileHardRecallCounters(db: Database.Database): void {
  const currentVersion = db.pragma('user_version', { simple: true }) as number;
  if (currentVersion >= HARD_RECALL_RECONCILED_USER_VERSION) {
    return;
  }

  const rows = db
    .prepare(
      `SELECT word_id, rating
       FROM review_history
       ORDER BY word_id ASC, reviewed_at ASC, rowid ASC`
    )
    .all() as Array<{ word_id: string; rating: string }>;

  const updateStmt = db.prepare(`
    UPDATE learning_states
    SET correct_count = ?, wrong_count = ?, consecutive_correct = ?
    WHERE word_id = ?
      AND review_count = ?
      AND (correct_count != ? OR wrong_count != ? OR consecutive_correct != ?)
  `);

  const tx = db.transaction(() => {
    let currentWordId: string | null = null;
    let correctCount = 0;
    let wrongCount = 0;
    let consecutiveCorrect = 0;

    const flushWord = () => {
      if (currentWordId === null) return;
      const totalReviews = correctCount + wrongCount;
      updateStmt.run(
        correctCount,
        wrongCount,
        consecutiveCorrect,
        currentWordId,
        totalReviews,
        correctCount,
        wrongCount,
        consecutiveCorrect
      );
    };

    for (const row of rows) {
      if (row.word_id !== currentWordId) {
        flushWord();
        currentWordId = row.word_id;
        correctCount = 0;
        wrongCount = 0;
        consecutiveCorrect = 0;
      }

      if (row.rating !== 'again') {
        correctCount++;
        consecutiveCorrect++;
      } else {
        wrongCount++;
        consecutiveCorrect = 0;
      }
    }

    flushWord();
    db.pragma(`user_version = ${HARD_RECALL_RECONCILED_USER_VERSION}`);
  });

  tx();
}

function migrateColumns(db: Database.Database): void {
  // 1. words table
  const wordCols = (db.prepare('PRAGMA table_info(words)').all() as { name: string }[]).map((c) => c.name);
  if (!wordCols.includes('sync_id')) {
    db.exec('ALTER TABLE words ADD COLUMN sync_id TEXT;');
  }
  if (!wordCols.includes('deleted_at')) {
    db.exec('ALTER TABLE words ADD COLUMN deleted_at DATETIME;');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_words_sync_id ON words(sync_id);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_words_deleted_at ON words(deleted_at);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_words_word_nocase_active ON words(word COLLATE NOCASE) WHERE deleted_at IS NULL;');

  const wordsWithoutSync = db.prepare('SELECT id FROM words WHERE sync_id IS NULL').all() as { id: string }[];
  if (wordsWithoutSync.length > 0) {
    const updateWordSync = db.prepare('UPDATE words SET sync_id = ? WHERE id = ?');
    for (const w of wordsWithoutSync) {
      updateWordSync.run(crypto.randomUUID(), w.id);
    }
  }

  // 2. folders table
  const folderCols = (db.prepare('PRAGMA table_info(folders)').all() as { name: string }[]).map((c) => c.name);
  if (!folderCols.includes('sync_id')) {
    db.exec('ALTER TABLE folders ADD COLUMN sync_id TEXT;');
  }
  if (!folderCols.includes('deleted_at')) {
    db.exec('ALTER TABLE folders ADD COLUMN deleted_at DATETIME;');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_folders_sync_id ON folders(sync_id);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_folders_deleted_at ON folders(deleted_at);');

  const foldersWithoutSync = db.prepare('SELECT id FROM folders WHERE sync_id IS NULL').all() as { id: string }[];
  if (foldersWithoutSync.length > 0) {
    const updateFolderSync = db.prepare('UPDATE folders SET sync_id = ? WHERE id = ?');
    for (const f of foldersWithoutSync) {
      updateFolderSync.run(crypto.randomUUID(), f.id);
    }
  }

  // 3. review_history table
  const reviewCols = (db.prepare('PRAGMA table_info(review_history)').all() as { name: string }[]).map((c) => c.name);
  if (!reviewCols.includes('sync_id')) {
    db.exec('ALTER TABLE review_history ADD COLUMN sync_id TEXT;');
  }
  if (!reviewCols.includes('mode')) {
    db.exec("ALTER TABLE review_history ADD COLUMN mode TEXT NOT NULL DEFAULT 'words' CHECK (mode IN ('words', 'sentences'));");
  }
  db.exec("UPDATE review_history SET mode = 'words' WHERE mode IS NULL OR mode NOT IN ('words', 'sentences');");
  db.exec('CREATE INDEX IF NOT EXISTS idx_review_history_sync_id ON review_history(sync_id);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_review_history_word_id_mode ON review_history(word_id, mode);');

  const reviewsWithoutSync = db.prepare('SELECT id FROM review_history WHERE sync_id IS NULL').all() as { id: string }[];
  if (reviewsWithoutSync.length > 0) {
    const updateReviewSync = db.prepare('UPDATE review_history SET sync_id = ? WHERE id = ?');
    for (const r of reviewsWithoutSync) {
      updateReviewSync.run(crypto.randomUUID(), r.id);
    }
  }

  // 4. learning_states table
  const lsCols = (db.prepare('PRAGMA table_info(learning_states)').all() as { name: string }[]).map((c) => c.name);
  if (!lsCols.includes('sentence_mastery')) {
    db.exec('ALTER TABLE learning_states ADD COLUMN sentence_mastery INTEGER NOT NULL DEFAULT 0;');
  }
  if (!lsCols.includes('sentence_interval_step')) {
    db.exec('ALTER TABLE learning_states ADD COLUMN sentence_interval_step INTEGER NOT NULL DEFAULT 0;');
  }
  if (!lsCols.includes('sentence_next_review')) {
    db.exec('ALTER TABLE learning_states ADD COLUMN sentence_next_review DATETIME;');
    db.exec("UPDATE learning_states SET sentence_next_review = datetime('now') WHERE sentence_next_review IS NULL;");
  }
  if (!lsCols.includes('sentence_last_reviewed')) {
    db.exec('ALTER TABLE learning_states ADD COLUMN sentence_last_reviewed DATETIME;');
  }
}

