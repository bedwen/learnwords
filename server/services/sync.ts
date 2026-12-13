import { getDatabase } from '../db';
import {
  Word,
  Folder,
  LocalReviewHistoryRecord,
  SyncBundle,
  SyncMergeResult,
  LearningState,
} from '../../src/types';
import {
  mergeWords,
  mergeFolders,
  mergeReviews,
  mergeWordFolders,
  harmonizeWordLearningState,
  normalizeTimestamp,
  normalizeReviewMode,
  generateSyncId,
} from '../../src/storage/smartMerge';

export class SyncService {
  /**
   * Export all syncable entities from SQLite into a standard SyncBundle.
   * Includes soft-deleted words and folders so deletions propagate across peers.
   */
  static exportSyncBundle(): SyncBundle {
    const db = getDatabase();

    const wordRows = db.prepare(`
      SELECT 
        id, sync_id, word, meaning, level, part_of_speech,
        example_sentence, example_translation, notes,
        created_at, updated_at, deleted_at
      FROM words
      ORDER BY created_at ASC
    `).all() as any[];

    const words: Word[] = wordRows.map((r) => ({
      id: r.id,
      sync_id: r.sync_id || r.id,
      word: r.word,
      meaning: r.meaning,
      level: r.level,
      part_of_speech: r.part_of_speech,
      example_sentence: r.example_sentence,
      example_translation: r.example_translation,
      notes: r.notes,
      created_at: r.created_at,
      updated_at: normalizeTimestamp(r.updated_at),
      deleted_at: r.deleted_at ? normalizeTimestamp(r.deleted_at) : null,
    }));

    const folderRows = db.prepare(`
      SELECT id, sync_id, name, color, created_at, updated_at, deleted_at
      FROM folders
      ORDER BY created_at ASC
    `).all() as any[];

    const folders: Folder[] = folderRows.map((r) => ({
      id: r.id,
      sync_id: r.sync_id || r.id,
      name: r.name,
      color: r.color,
      wordCount: 0,
      created_at: r.created_at,
      updated_at: normalizeTimestamp(r.updated_at),
      deleted_at: r.deleted_at ? normalizeTimestamp(r.deleted_at) : null,
    }));

    const wfRows = db.prepare(`
      SELECT word_id, folder_id
      FROM word_folders
      ORDER BY word_id ASC, folder_id ASC
    `).all() as { word_id: string; folder_id: string }[];

    const reviewRows = db.prepare(`
      SELECT 
        id, sync_id, word_id, rating, mode, mastery_before, mastery_after,
        interval_step_before, interval_step_after, reviewed_at
      FROM review_history
      ORDER BY reviewed_at ASC
    `).all() as any[];

    const reviewHistory: LocalReviewHistoryRecord[] = reviewRows.map((r) => ({
      id: r.id,
      sync_id: r.sync_id || r.id,
      word_id: r.word_id,
      rating: r.rating,
      mode: r.mode === 'sentences' ? 'sentences' : 'words',
      mastery_before: r.mastery_before,
      mastery_after: r.mastery_after,
      interval_step_before: r.interval_step_before,
      interval_step_after: r.interval_step_after,
      reviewed_at: r.reviewed_at,
    }));

    return {
      version: 1,
      deviceId: 'server-desktop',
      exportedAt: new Date().toISOString(),
      words,
      folders,
      word_folders: wfRows,
      review_history: reviewHistory,
    };
  }

  /**
   * Merge an incoming SyncBundle into the local SQLite database.
   * Resolves conflicts via Last-Write-Wins (LWW) and harmonizes SRS states.
   * Returns merge statistics and the resulting server bundle.
   */
  static mergeSyncBundle(incomingBundle: SyncBundle): {
    result: SyncMergeResult;
    serverBundle: SyncBundle;
  } {
    if (
      !incomingBundle ||
      incomingBundle.version !== 1 ||
      !Array.isArray(incomingBundle.words) ||
      !Array.isArray(incomingBundle.folders) ||
      !Array.isArray(incomingBundle.review_history)
    ) {
      throw new Error('Invalid sync bundle: unsupported version or corrupted payload');
    }

    const db = getDatabase();

    // 1. Fetch local records
    const localBundle = this.exportSyncBundle();
    const localLearningStates = db.prepare(`
      SELECT 
        id, word_id, mastery, interval_step, next_review,
        last_reviewed, review_count, correct_count, wrong_count,
        consecutive_correct, sentence_mastery, sentence_interval_step,
        sentence_next_review, sentence_last_reviewed
      FROM learning_states
    `).all() as LearningState[];

    const localStateMap = new Map<string, LearningState>();
    for (const ls of localLearningStates) {
      localStateMap.set(ls.word_id, ls);
    }

    // 2. Build folder ID mapping & merge folders
    const folderIdMap = new Map<string, string>();
    const localFolderBySync = new Map<string, Folder>();
    const localFolderByName = new Map<string, Folder>();
    for (const f of localBundle.folders) {
      if (f.sync_id) localFolderBySync.set(f.sync_id, f);
      localFolderByName.set(f.name.toLowerCase().trim(), f);
    }
    for (const incomingF of incomingBundle.folders) {
      const match =
        (incomingF.sync_id ? localFolderBySync.get(incomingF.sync_id) : undefined) ||
        localFolderByName.get(incomingF.name.toLowerCase().trim());
      if (match) {
        folderIdMap.set(incomingF.id, match.id);
      }
    }

    const folderMerge = mergeFolders(localBundle.folders, incomingBundle.folders);

    // 3. Build word ID mapping & merge words
    const wordIdMap = new Map<string, string>();
    const localWordBySync = new Map<string, Word>();
    const localWordByText = new Map<string, Word>();
    for (const w of localBundle.words) {
      if (w.sync_id) localWordBySync.set(w.sync_id, w);
      localWordByText.set(w.word.toLowerCase().trim(), w);
    }
    for (const incomingW of incomingBundle.words) {
      const match =
        (incomingW.sync_id ? localWordBySync.get(incomingW.sync_id) : undefined) ||
        localWordByText.get(incomingW.word.toLowerCase().trim());
      if (match) {
        wordIdMap.set(incomingW.id, match.id);
      }
    }

    const wordMerge = mergeWords(localBundle.words, incomingBundle.words);

    // 4. Remap reviews to match local word IDs & merge
    const remappedIncomingReviews = incomingBundle.review_history.map((rev) => {
      const mappedWordId = wordIdMap.get(rev.word_id) || rev.word_id;
      return {
        ...rev,
        word_id: mappedWordId,
      };
    });
    const reviewMerge = mergeReviews(localBundle.review_history, remappedIncomingReviews);

    // 5. Remap and merge word_folders via per-word LWW
    const mergedWordFolders = mergeWordFolders(
      localBundle.words,
      incomingBundle.words,
      wordIdMap,
      folderIdMap,
      localBundle.word_folders,
      Array.isArray(incomingBundle.word_folders) ? incomingBundle.word_folders : []
    );

    // 6. Defensive filtering for foreign keys & soft-deleted folders
    const validWordIds = new Set<string>(wordMerge.merged.map((w) => w.id));
    const validFolderIds = new Set<string>(folderMerge.merged.map((f) => f.id));
    const deletedFolderIds = new Set<string>(
      folderMerge.merged.filter((f) => f.deleted_at != null).map((f) => f.id)
    );

    const validWordFolders = mergedWordFolders.filter(
      (wf) =>
        validWordIds.has(wf.word_id) &&
        validFolderIds.has(wf.folder_id) &&
        !deletedFolderIds.has(wf.folder_id)
    );

    const validReviews = reviewMerge.merged.filter((r) => validWordIds.has(r.word_id));
    const addedValidReviews = reviewMerge.addedRecords.filter((r) => validWordIds.has(r.word_id));

    // Compute exact word_folders additions and removals against local links
    const localWfKeys = new Set<string>(
      localBundle.word_folders.map((wf) => `${wf.word_id}\0${wf.folder_id}`)
    );
    const validWfKeys = new Set<string>(
      validWordFolders.map((wf) => `${wf.word_id}\0${wf.folder_id}`)
    );
    const wordFoldersToInsert = validWordFolders.filter(
      (wf) => !localWfKeys.has(`${wf.word_id}\0${wf.folder_id}`)
    );
    const wordFoldersToDelete = localBundle.word_folders.filter(
      (wf) => !validWfKeys.has(`${wf.word_id}\0${wf.folder_id}`)
    );

    // 7. Harmonize learning states only for dirty, missing, or count-mismatched words
    const reviewsByWord = new Map<string, LocalReviewHistoryRecord[]>();
    for (const rev of validReviews) {
      let list = reviewsByWord.get(rev.word_id);
      if (!list) {
        list = [];
        reviewsByWord.set(rev.word_id, list);
      }
      list.push(rev);
    }

    const dirtyStates: LearningState[] = [];
    for (const word of wordMerge.merged) {
      const existingState = localStateMap.get(word.id);
      const wordReviews = reviewsByWord.get(word.id) || [];
      if (
        !existingState ||
        reviewMerge.affectedWordIds.has(word.id) ||
        existingState.review_count !== wordReviews.length
      ) {
        dirtyStates.push(
          harmonizeWordLearningState(word, existingState, wordReviews)
        );
      }
    }

    // Normalize fallback fields on changed folders and words so SQLite rows and in-memory bundle match
    const fallbackNowIso = new Date().toISOString();
    for (const f of folderMerge.changed) {
      if (!f.sync_id) f.sync_id = generateSyncId();
      if (!f.color) f.color = '#94a3b8';
      if (!f.created_at) f.created_at = fallbackNowIso;
      f.updated_at = typeof f.updated_at === 'number' ? f.updated_at : normalizeTimestamp(f.updated_at);
      f.deleted_at = f.deleted_at ? normalizeTimestamp(f.deleted_at) : null;
    }

    for (const w of wordMerge.changed) {
      if (!w.sync_id) w.sync_id = generateSyncId();
      w.part_of_speech = w.part_of_speech || null;
      w.example_sentence = w.example_sentence || null;
      w.example_translation = w.example_translation || null;
      w.notes = w.notes || null;
      if (!w.created_at) w.created_at = fallbackNowIso;
      w.updated_at = typeof w.updated_at === 'number' ? w.updated_at : normalizeTimestamp(w.updated_at);
      w.deleted_at = w.deleted_at ? normalizeTimestamp(w.deleted_at) : null;
    }

    // 8. Transactional delta-only write to SQLite
    const hasDeltaWrites =
      folderMerge.changed.length > 0 ||
      wordMerge.changed.length > 0 ||
      addedValidReviews.length > 0 ||
      wordFoldersToDelete.length > 0 ||
      wordFoldersToInsert.length > 0 ||
      dirtyStates.length > 0;

    if (hasDeltaWrites) {
      const upsertFolderStmt =
        folderMerge.changed.length > 0
          ? db.prepare(`
              INSERT INTO folders (id, sync_id, name, color, created_at, updated_at, deleted_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                sync_id = excluded.sync_id,
                name = excluded.name,
                color = excluded.color,
                updated_at = excluded.updated_at,
                deleted_at = excluded.deleted_at
            `)
          : null;

      const upsertWordStmt =
        wordMerge.changed.length > 0
          ? db.prepare(`
              INSERT INTO words (id, sync_id, word, meaning, level, part_of_speech, example_sentence, example_translation, notes, created_at, updated_at, deleted_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                sync_id = excluded.sync_id,
                word = excluded.word,
                meaning = excluded.meaning,
                level = excluded.level,
                part_of_speech = excluded.part_of_speech,
                example_sentence = excluded.example_sentence,
                example_translation = excluded.example_translation,
                notes = excluded.notes,
                updated_at = excluded.updated_at,
                deleted_at = excluded.deleted_at
            `)
          : null;

      const insertReviewStmt =
        addedValidReviews.length > 0
          ? db.prepare(`
              INSERT OR IGNORE INTO review_history (id, sync_id, word_id, rating, mode, mastery_before, mastery_after, interval_step_before, interval_step_after, reviewed_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `)
          : null;

      const deleteWordFolderStmt =
        wordFoldersToDelete.length > 0
          ? db.prepare('DELETE FROM word_folders WHERE word_id = ? AND folder_id = ?')
          : null;

      const insertWordFolderStmt =
        wordFoldersToInsert.length > 0
          ? db.prepare(`
              INSERT OR IGNORE INTO word_folders (word_id, folder_id)
              VALUES (?, ?)
            `)
          : null;

      const upsertStateStmt =
        dirtyStates.length > 0
          ? db.prepare(`
              INSERT INTO learning_states (
                id, word_id, mastery, interval_step, next_review, last_reviewed,
                review_count, correct_count, wrong_count, consecutive_correct,
                sentence_mastery, sentence_interval_step, sentence_next_review, sentence_last_reviewed
              )
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(word_id) DO UPDATE SET
                mastery = excluded.mastery,
                interval_step = excluded.interval_step,
                next_review = excluded.next_review,
                last_reviewed = excluded.last_reviewed,
                review_count = excluded.review_count,
                correct_count = excluded.correct_count,
                wrong_count = excluded.wrong_count,
                consecutive_correct = excluded.consecutive_correct,
                sentence_mastery = excluded.sentence_mastery,
                sentence_interval_step = excluded.sentence_interval_step,
                sentence_next_review = excluded.sentence_next_review,
                sentence_last_reviewed = excluded.sentence_last_reviewed
            `)
          : null;

      const tx = db.transaction(() => {
        // Folders (changed only)
        if (upsertFolderStmt) {
          for (const f of folderMerge.changed) {
            upsertFolderStmt.run(
              f.id,
              f.sync_id,
              f.name,
              f.color,
              f.created_at,
              f.updated_at,
              f.deleted_at
            );
          }
        }

        // Words (changed only)
        if (upsertWordStmt) {
          for (const w of wordMerge.changed) {
            upsertWordStmt.run(
              w.id,
              w.sync_id,
              w.word,
              w.meaning,
              w.level,
              w.part_of_speech,
              w.example_sentence,
              w.example_translation,
              w.notes,
              w.created_at,
              w.updated_at,
              w.deleted_at
            );
          }
        }

        // Reviews (newly added valid reviews only)
        if (insertReviewStmt) {
          for (const r of addedValidReviews) {
            insertReviewStmt.run(
              r.id || generateSyncId(),
              r.sync_id || generateSyncId(),
              r.word_id,
              r.rating,
              r.mode === 'sentences' ? 'sentences' : 'words',
              r.mastery_before,
              r.mastery_after,
              r.interval_step_before,
              r.interval_step_after,
              r.reviewed_at
            );
          }
        }

        // Word Folders (delta deletes and inserts only)
        if (deleteWordFolderStmt) {
          for (const wf of wordFoldersToDelete) {
            deleteWordFolderStmt.run(wf.word_id, wf.folder_id);
          }
        }
        if (insertWordFolderStmt) {
          for (const wf of wordFoldersToInsert) {
            insertWordFolderStmt.run(wf.word_id, wf.folder_id);
          }
        }

        // Learning States (dirty states only)
        if (upsertStateStmt) {
          for (const s of dirtyStates) {
            upsertStateStmt.run(
              s.id || generateSyncId(),
              s.word_id,
              s.mastery,
              s.interval_step,
              s.next_review,
              s.last_reviewed || null,
              s.review_count,
              s.correct_count,
              s.wrong_count,
              s.consecutive_correct,
              s.sentence_mastery ?? 0,
              s.sentence_interval_step ?? 0,
              s.sentence_next_review || s.next_review,
              s.sentence_last_reviewed || null
            );
          }
        }
      });

      tx();
    }

    // 9. Assemble server bundle in memory matching exportSyncBundle() normalization and ordering
    const compareStrings = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

    const bundleWords: Word[] = wordMerge.merged
      .map((w) => ({
        id: w.id,
        sync_id: w.sync_id || w.id,
        word: w.word,
        meaning: w.meaning,
        level: w.level,
        part_of_speech: w.part_of_speech ?? null,
        example_sentence: w.example_sentence ?? null,
        example_translation: w.example_translation ?? null,
        notes: w.notes ?? null,
        created_at: w.created_at,
        updated_at: normalizeTimestamp(w.updated_at),
        deleted_at: w.deleted_at ? normalizeTimestamp(w.deleted_at) : null,
      }))
      .sort((a, b) => compareStrings(a.created_at, b.created_at));

    const bundleFolders: Folder[] = folderMerge.merged
      .map((f) => ({
        id: f.id,
        sync_id: f.sync_id || f.id,
        name: f.name,
        color: f.color || '#94a3b8',
        wordCount: 0,
        created_at: f.created_at,
        updated_at: normalizeTimestamp(f.updated_at),
        deleted_at: f.deleted_at ? normalizeTimestamp(f.deleted_at) : null,
      }))
      .sort((a, b) => compareStrings(a.created_at, b.created_at));

    const bundleWordFolders = validWordFolders
      .map((wf) => ({
        word_id: wf.word_id,
        folder_id: wf.folder_id,
      }))
      .sort(
        (a, b) =>
          compareStrings(a.word_id, b.word_id) ||
          compareStrings(a.folder_id, b.folder_id)
      );

    const bundleReviews: LocalReviewHistoryRecord[] = validReviews
      .map((r) => ({
        id: r.id,
        sync_id: r.sync_id || r.id,
        word_id: r.word_id,
        rating: r.rating,
        mode: normalizeReviewMode(r.mode),
        mastery_before: r.mastery_before,
        mastery_after: r.mastery_after,
        interval_step_before: r.interval_step_before,
        interval_step_after: r.interval_step_after,
        reviewed_at: r.reviewed_at,
      }))
      .sort((a, b) => compareStrings(a.reviewed_at, b.reviewed_at));

    const serverBundle: SyncBundle = {
      version: 1,
      deviceId: 'server-desktop',
      exportedAt: new Date().toISOString(),
      words: bundleWords,
      folders: bundleFolders,
      word_folders: bundleWordFolders,
      review_history: bundleReviews,
    };

    const result: SyncMergeResult = {
      success: true,
      wordsAdded: wordMerge.added,
      wordsUpdated: wordMerge.updated,
      wordsDeleted: wordMerge.deleted,
      foldersAdded: folderMerge.added,
      foldersUpdated: folderMerge.updated,
      foldersDeleted: folderMerge.deleted,
      reviewsMerged: reviewMerge.added,
    };

    return { result, serverBundle };
  }
}
