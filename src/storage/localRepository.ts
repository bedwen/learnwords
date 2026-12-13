import {
  Word,
  LearningState,
  WordWithState,
  CreateWordDto,
  UpdateWordDto,
  Folder,
  FolderListResponse,
  HomeSummary,
  ActivityDay,
  CEFRLevel,
  ReviewRating,
  DetailedStats,
  ExportData,
  CsvImportResult,
  SyncBundle,
  SyncMergeResult,
  StudyFocus,
  StudyMode,
} from '../types';
import Papa from 'papaparse';
import { LearningEngine } from '../learning/learningEngine';
import {
  compareDifficultWords,
  isDifficultLearningState,
} from '../learning/difficultWords';
import {
  IndexedDbAdapter,
  indexedDbAdapter,
  LocalWordFolderRecord,
  LocalReviewHistoryRecord,
  LocalSyncMetaRecord,
} from './indexedDb';
import { executeSmartMerge, normalizeTimestamp } from './smartMerge';

export const CEFR_LEVELS: CEFRLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

export class LocalFolderNotFoundError extends Error {
  constructor(message = 'Folder not found') {
    super(message);
    this.name = 'LocalFolderNotFoundError';
  }
}

/**
 * Pure TypeScript & Web API standard UUID generator.
 * Zero external packages.
 */
export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function isCardNotDue(
  mastery: number,
  nextReview: string | null | undefined,
  nowIso: string
): boolean {
  if (mastery <= 0 || !nextReview) return false;
  const nextMs = Date.parse(nextReview);
  const nowMs = Date.parse(nowIso);
  if (Number.isNaN(nextMs) || Number.isNaN(nowMs)) {
    return nextReview > nowIso;
  }
  return nextMs > nowMs;
}

function clampNonDueResult(
  currentMastery: number,
  currentIntervalStep: number,
  currentNextReview: string,
  engineResult: { mastery: number; interval_step: number; next_review: string }
): { mastery: number; interval_step: number; next_review: string } {
  const engineNextMs = Date.parse(engineResult.next_review);
  const currentNextMs = Date.parse(currentNextReview);
  const clampedNextReview =
    !Number.isNaN(engineNextMs) && !Number.isNaN(currentNextMs)
      ? engineNextMs > currentNextMs
        ? currentNextReview
        : engineResult.next_review
      : engineResult.next_review > currentNextReview
        ? currentNextReview
        : engineResult.next_review;

  return {
    mastery: Math.min(engineResult.mastery, currentMastery),
    interval_step: Math.min(engineResult.interval_step, currentIntervalStep),
    next_review: clampedNextReview,
  };
}

export const HARD_RECALL_RECONCILED_META_KEY = 'hard_recall_counters_reconciled_v1';

/**
 * Autonomous Local Repository & Study Service.
 * Implements 100% offline, standalone client-side operations on native IndexedDB.
 */
export class LocalRepository {
  private reconciliationPromise: Promise<void> | null = null;

  constructor(private adapter: IndexedDbAdapter = indexedDbAdapter) {}

  /**
   * Ensures the one-time counter reconciliation pass has completed for this repository.
   */
  private async ensureHardRecallCountersReconciled(): Promise<void> {
    if (!this.reconciliationPromise) {
      this.reconciliationPromise = this.reconcileHardRecallCounters().catch((err) => {
        this.reconciliationPromise = null;
        throw err;
      });
    }
    await this.reconciliationPromise;
  }

  /**
   * One-time, schema-preserving counter reconciliation pass.
   * Recomputes correct_count, wrong_count, and consecutive_correct on learning_states
   * from review_history so historical Hard ratings are counted as recalled (rating !== 'again').
   */
  async reconcileHardRecallCounters(force = false): Promise<void> {
    if (!force) {
      const marker = await this.adapter.get<LocalSyncMetaRecord>(
        'sync_meta',
        HARD_RECALL_RECONCILED_META_KEY
      );
      if (marker?.value === true) {
        return;
      }
    }

    const [allHistory, allStates] = await Promise.all([
      this.adapter.getAll<LocalReviewHistoryRecord>('review_history'),
      this.adapter.getAll<LearningState>('learning_states'),
    ]);

    const historyByWord = new Map<string, LocalReviewHistoryRecord[]>();
    for (const rev of allHistory) {
      let list = historyByWord.get(rev.word_id);
      if (!list) {
        list = [];
        historyByWord.set(rev.word_id, list);
      }
      list.push(rev);
    }

    const statesToUpdate: LearningState[] = [];
    for (const state of allStates) {
      const reviews = historyByWord.get(state.word_id);
      if (!reviews || reviews.length === 0 || reviews.length !== state.review_count) {
        continue;
      }

      reviews.sort((a, b) => a.reviewed_at.localeCompare(b.reviewed_at));

      let correctCount = 0;
      let wrongCount = 0;
      let consecutiveCorrect = 0;
      for (const rev of reviews) {
        if (rev.rating !== 'again') {
          correctCount++;
          consecutiveCorrect++;
        } else {
          wrongCount++;
          consecutiveCorrect = 0;
        }
      }

      if (
        state.correct_count !== correctCount ||
        state.wrong_count !== wrongCount ||
        state.consecutive_correct !== consecutiveCorrect
      ) {
        statesToUpdate.push({
          ...state,
          correct_count: correctCount,
          wrong_count: wrongCount,
          consecutive_correct: consecutiveCorrect,
        });
      }
    }

    if (statesToUpdate.length > 0) {
      await this.adapter.putMany('learning_states', statesToUpdate);
    }

    await this.adapter.put<LocalSyncMetaRecord>('sync_meta', {
      key: HARD_RECALL_RECONCILED_META_KEY,
      value: true,
      updated_at: new Date().toISOString(),
    });
  }

  /**
   * Generates the study queue according to SRS scheduling priorities:
   * 1. Due reviews (next_review <= now)
   * 2. New words (mastery === 0)
   * Prioritizes due reviews over new words, ordered by next_review ASC.
   * Supports optional folder filtering (including 'ungrouped') and sentence practice mode.
   */
  async getStudyQueue(
    limitOrFolderId: number | string = 50,
    folderIdOrLimit?: string | number,
    mode: StudyMode = 'words',
    practiceAll = false,
    focus?: StudyFocus
  ): Promise<WordWithState[]> {
    let limit = 50;
    let folderId: string | undefined = undefined;
    const actualMode: StudyMode = mode;

    if (typeof limitOrFolderId === 'number') {
      limit = limitOrFolderId;
      if (typeof folderIdOrLimit === 'string') {
        folderId = folderIdOrLimit;
      }
    } else if (typeof limitOrFolderId === 'string') {
      folderId = limitOrFolderId;
      if (typeof folderIdOrLimit === 'number') {
        limit = folderIdOrLimit;
      }
    } else {
      if (typeof folderIdOrLimit === 'number') {
        limit = folderIdOrLimit;
      } else if (typeof folderIdOrLimit === 'string') {
        folderId = folderIdOrLimit;
      }
    }

    await this.ensureHardRecallCountersReconciled();

    const nowIso = new Date().toISOString();

    const [allWords, allStates, allWordFolders] = await Promise.all([
      this.adapter.getAll<Word>('words'),
      this.adapter.getAll<LearningState>('learning_states'),
      this.adapter.getAll<LocalWordFolderRecord>('word_folders'),
    ]);

    const activeWords = allWords.filter(
      (w) => w.deleted_at === null || w.deleted_at === undefined
    );

    const stateMap = new Map<string, LearningState>();
    for (const state of allStates) {
      stateMap.set(state.word_id, state);
    }

    const folderMap = new Map<string, string[]>();
    for (const wf of allWordFolders) {
      const existing = folderMap.get(wf.word_id) || [];
      existing.push(wf.folder_id);
      folderMap.set(wf.word_id, existing);
    }

    // Join and filter candidates
    let candidates: WordWithState[] = [];

    for (const word of activeWords) {
      const state = stateMap.get(word.id) || this.createDefaultState(word.id, word.created_at);
      const folderIds = folderMap.get(word.id) || [];

      // Folder filtering
      if (folderId === 'ungrouped') {
        if (folderIds.length > 0) continue;
      } else if (folderId && folderId !== 'all') {
        if (!folderIds.includes(folderId)) continue;
      }

      let includeCandidate = true;
      if (focus === 'difficult') {
        includeCandidate = isDifficultLearningState(state);
      } else if (!practiceAll) {
        if (actualMode === 'sentences') {
          const sNext = state.sentence_next_review || nowIso;
          const sMastery = state.sentence_mastery ?? 0;
          includeCandidate = sNext <= nowIso || sMastery === 0;
        } else {
          includeCandidate = state.next_review <= nowIso || state.mastery === 0;
        }
      }

      if (includeCandidate) {
        candidates.push({
          ...word,
          learning_state: state,
          folderIds,
        });
      }
    }

    if (actualMode === 'sentences') {
      candidates = candidates.filter(
        (w) =>
          !w.deleted_at &&
          (w.example_sentence?.trim() || '').length > 0 &&
          (w.example_translation?.trim() || '').length > 0
      );
    }

    if (focus === 'difficult') {
      candidates.sort(compareDifficultWords);
    } else if (actualMode === 'sentences') {
      candidates.sort((a, b) => {
        const aIsNew = (a.learning_state.sentence_mastery ?? 0) === 0 ? 1 : 0;
        const bIsNew = (b.learning_state.sentence_mastery ?? 0) === 0 ? 1 : 0;
        if (aIsNew !== bIsNew) {
          return aIsNew - bIsNew;
        }
        const aNext = a.learning_state.sentence_next_review || a.learning_state.next_review;
        const bNext = b.learning_state.sentence_next_review || b.learning_state.next_review;
        return aNext.localeCompare(bNext);
      });
    } else {
      // Sort: Due reviews (mastery > 0) first, then new words (mastery === 0)
      // Within same priority, order by next_review ASC
      candidates.sort((a, b) => {
        const aIsNew = a.learning_state.mastery === 0 ? 1 : 0;
        const bIsNew = b.learning_state.mastery === 0 ? 1 : 0;
        if (aIsNew !== bIsNew) {
          return aIsNew - bIsNew;
        }
        return a.learning_state.next_review.localeCompare(b.learning_state.next_review);
      });
    }

    return candidates.slice(0, limit);
  }

  /**
   * Deterministically processes a review rating using Universal LearningEngine.
   * Atomically updates learning_states and appends to review_history in IndexedDB.
   */
  async processReview(
    wordId: string,
    rating: ReviewRating,
    mode: StudyMode = 'words'
  ): Promise<WordWithState> {
    await this.ensureHardRecallCountersReconciled();

    const wordWithState = await this.getWordById(wordId);
    if (!wordWithState) {
      throw new Error(`Word not found: ${wordId}`);
    }

    const currentState = wordWithState.learning_state;
    const nowIso = new Date().toISOString();

    // Fetch review history for this word filtered by active study mode
    const allHistory = await this.adapter.queryByIndex<LocalReviewHistoryRecord>(
      'review_history',
      'word_id',
      wordId
    );
    const modeHistory = allHistory
      .filter((h) => (h.mode === 'sentences' ? 'sentences' : 'words') === mode)
      .sort((a, b) => a.reviewed_at.localeCompare(b.reviewed_at));

    // Update review counters
    const isCorrect = rating !== 'again';
    const newReviewCount = currentState.review_count + 1;
    const newCorrectCount = currentState.correct_count + (isCorrect ? 1 : 0);
    const newWrongCount = currentState.wrong_count + (isCorrect ? 0 : 1);
    const newConsecutive = isCorrect ? currentState.consecutive_correct + 1 : 0;

    let updatedState: LearningState;
    let newHistoryRecord: LocalReviewHistoryRecord;

    if (mode === 'sentences') {
      const sentenceState: LearningState = {
        ...currentState,
        mastery: currentState.sentence_mastery ?? 0,
        interval_step: currentState.sentence_interval_step ?? 0,
        next_review: currentState.sentence_next_review || nowIso,
        last_reviewed: currentState.sentence_last_reviewed || null,
      };
      const rawEngineResult = LearningEngine.processReview(sentenceState, modeHistory, rating, nowIso);
      const engineResult = isCardNotDue(
        sentenceState.mastery,
        currentState.sentence_next_review,
        nowIso
      )
        ? clampNonDueResult(
            sentenceState.mastery,
            sentenceState.interval_step,
            sentenceState.next_review,
            rawEngineResult
          )
        : rawEngineResult;

      updatedState = {
        ...currentState,
        sentence_mastery: engineResult.mastery,
        sentence_interval_step: engineResult.interval_step,
        sentence_next_review: engineResult.next_review,
        sentence_last_reviewed: nowIso,
        review_count: newReviewCount,
        correct_count: newCorrectCount,
        wrong_count: newWrongCount,
        consecutive_correct: newConsecutive,
      };

      newHistoryRecord = {
        id: generateId(),
        sync_id: generateId(),
        word_id: wordId,
        rating,
        mode: 'sentences',
        mastery_before: sentenceState.mastery,
        mastery_after: engineResult.mastery,
        interval_step_before: sentenceState.interval_step,
        interval_step_after: engineResult.interval_step,
        reviewed_at: nowIso,
      };
    } else {
      // Pure deterministic calculation for word flashcards
      const rawEngineResult = LearningEngine.processReview(currentState, modeHistory, rating, nowIso);
      const engineResult = isCardNotDue(currentState.mastery, currentState.next_review, nowIso)
        ? clampNonDueResult(
            currentState.mastery,
            currentState.interval_step,
            currentState.next_review,
            rawEngineResult
          )
        : rawEngineResult;

      updatedState = {
        ...currentState,
        mastery: engineResult.mastery,
        interval_step: engineResult.interval_step,
        next_review: engineResult.next_review,
        last_reviewed: nowIso,
        review_count: newReviewCount,
        correct_count: newCorrectCount,
        wrong_count: newWrongCount,
        consecutive_correct: newConsecutive,
      };

      newHistoryRecord = {
        id: generateId(),
        sync_id: generateId(),
        word_id: wordId,
        rating,
        mode: 'words',
        mastery_before: currentState.mastery,
        mastery_after: engineResult.mastery,
        interval_step_before: currentState.interval_step,
        interval_step_after: engineResult.interval_step,
        reviewed_at: nowIso,
      };
    }

    // Save state and history
    await Promise.all([
      this.adapter.put('learning_states', updatedState),
      this.adapter.put('review_history', newHistoryRecord),
    ]);

    return {
      ...wordWithState,
      learning_state: updatedState,
    };
  }

  /**
   * Get words with optional search, level, status, folder, and sorting filters.
   */
  async getWords(options?: {
    search?: string;
    level?: string;
    status?: string; // "New", "Learning", "Familiar", "Strong", "Mastered"
    sortBy?: 'created_at' | 'word';
    order?: 'asc' | 'desc';
    folderId?: string;
  }): Promise<WordWithState[]> {
    await this.ensureHardRecallCountersReconciled();

    const [allWords, allStates, allWordFolders] = await Promise.all([
      this.adapter.getAll<Word>('words'),
      this.adapter.getAll<LearningState>('learning_states'),
      this.adapter.getAll<LocalWordFolderRecord>('word_folders'),
    ]);

    const activeWords = allWords.filter(
      (w) => w.deleted_at === null || w.deleted_at === undefined
    );

    const stateMap = new Map<string, LearningState>();
    for (const state of allStates) {
      stateMap.set(state.word_id, state);
    }

    const folderMap = new Map<string, string[]>();
    for (const wf of allWordFolders) {
      const existing = folderMap.get(wf.word_id) || [];
      existing.push(wf.folder_id);
      folderMap.set(wf.word_id, existing);
    }

    const statusMap: Record<string, number> = {
      New: 0,
      Learning: 1,
      Familiar: 2,
      Strong: 3,
      Mastered: 4,
    };

    const searchLower = options?.search ? options.search.trim().toLowerCase() : undefined;
    const targetMastery = options?.status ? statusMap[options.status] : undefined;

    let results: WordWithState[] = [];

    for (const word of activeWords) {
      const state = stateMap.get(word.id) || this.createDefaultState(word.id, word.created_at);
      const folderIds = folderMap.get(word.id) || [];

      // Folder filter
      if (options?.folderId === 'ungrouped') {
        if (folderIds.length > 0) continue;
      } else if (options?.folderId && options.folderId !== 'all') {
        if (!folderIds.includes(options.folderId)) continue;
      }

      // Search filter (word, meaning, or notes)
      if (searchLower) {
        const matchesWord = word.word.toLowerCase().includes(searchLower);
        const matchesMeaning = word.meaning.toLowerCase().includes(searchLower);
        const matchesNotes = word.notes ? word.notes.toLowerCase().includes(searchLower) : false;
        if (!matchesWord && !matchesMeaning && !matchesNotes) continue;
      }

      // Level filter
      if (options?.level && word.level !== options.level) {
        continue;
      }

      // Status filter
      if (targetMastery !== undefined && state.mastery !== targetMastery) {
        continue;
      }

      results.push({
        ...word,
        learning_state: state,
        folderIds,
      });
    }

    // Sort
    const sortBy = options?.sortBy === 'word' ? 'word' : 'created_at';
    const isAsc = options?.order === 'asc';

    results.sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'word') {
        cmp = a.word.localeCompare(b.word);
      } else {
        cmp = a.created_at.localeCompare(b.created_at);
      }
      return isAsc ? cmp : -cmp;
    });

    return results;
  }

  /**
   * Get single word by ID with full state and folder associations.
   * Returns null if word does not exist or has been soft-deleted.
   */
  async getWordById(id: string): Promise<WordWithState | null> {
    await this.ensureHardRecallCountersReconciled();

    const word = await this.adapter.get<Word>('words', id);
    if (!word || (word.deleted_at !== null && word.deleted_at !== undefined)) return null;

    const state = await this.getLearningStateByWordId(id, word.created_at);
    const folderIds = await this.getWordFolderIds(id);

    return {
      ...word,
      learning_state: state,
      folderIds,
    };
  }

  /**
   * Creates a new word, initial learning state, and folder links.
   * Automatically populates sync_id, updated_at (epoch ms), and deleted_at (null).
   */
  async createWord(data: CreateWordDto): Promise<WordWithState> {
    const wordId = generateId();
    const stateId = generateId();
    const nowIso = new Date().toISOString();
    const nowEpoch = Date.now();

    const word: Word = {
      id: wordId,
      sync_id: generateId(),
      word: data.word.trim(),
      meaning: data.meaning.trim(),
      level: data.level,
      part_of_speech: data.part_of_speech?.trim() || null,
      example_sentence: data.example_sentence?.trim() || null,
      example_translation: data.example_translation?.trim() || null,
      notes: data.notes?.trim() || null,
      created_at: nowIso,
      updated_at: nowEpoch,
      deleted_at: null,
    };

    const learningState: LearningState = {
      id: stateId,
      word_id: wordId,
      mastery: 0,
      interval_step: 0,
      next_review: nowIso,
      last_reviewed: null,
      review_count: 0,
      correct_count: 0,
      wrong_count: 0,
      consecutive_correct: 0,
      sentence_mastery: 0,
      sentence_interval_step: 0,
      sentence_next_review: nowIso,
      sentence_last_reviewed: null,
    };

    const puts: Promise<any>[] = [
      this.adapter.put('words', word),
      this.adapter.put('learning_states', learningState),
    ];

    const folderIds = data.folderIds || [];
    for (const fId of folderIds) {
      puts.push(
        this.adapter.put<LocalWordFolderRecord>('word_folders', {
          id: `${wordId}_${fId}`,
          word_id: wordId,
          folder_id: fId,
        })
      );
    }

    await Promise.all(puts);

    return {
      ...word,
      learning_state: learningState,
      folderIds,
    };
  }

  /**
   * Updates an existing word and its folder associations.
   */
  async updateWord(id: string, data: UpdateWordDto): Promise<WordWithState | null> {
    const existing = await this.adapter.get<Word>('words', id);
    if (!existing || (existing.deleted_at !== null && existing.deleted_at !== undefined)) return null;

    const updatedWord: Word = {
      ...existing,
      word: data.word !== undefined ? data.word.trim() : existing.word,
      meaning: data.meaning !== undefined ? data.meaning.trim() : existing.meaning,
      level: data.level !== undefined ? data.level : existing.level,
      part_of_speech:
        data.part_of_speech !== undefined
          ? data.part_of_speech ? data.part_of_speech.trim() : null
          : existing.part_of_speech,
      example_sentence:
        data.example_sentence !== undefined
          ? data.example_sentence ? data.example_sentence.trim() : null
          : existing.example_sentence,
      example_translation:
        data.example_translation !== undefined
          ? data.example_translation ? data.example_translation.trim() : null
          : existing.example_translation,
      notes:
        data.notes !== undefined
          ? data.notes ? data.notes.trim() : null
          : existing.notes,
      updated_at: Date.now(),
      sync_id: existing.sync_id || generateId(),
      deleted_at: existing.deleted_at ?? null,
    };

    await this.adapter.put('words', updatedWord);

    // Update folder associations if provided
    if (data.folderIds !== undefined) {
      await this.setWordFolders(id, data.folderIds);
    }

    return this.getWordById(id);
  }

  /**
   * Soft delete word:
   * Marks deleted_at = Date.now(), updated_at = Date.now().
   * Preserves word record in IndexedDB for sync propagation while hiding it from active UI queries.
   */
  async deleteWord(id: string): Promise<boolean> {
    const word = await this.adapter.get<Word>('words', id);
    if (!word || (word.deleted_at !== null && word.deleted_at !== undefined)) return false;

    word.deleted_at = Date.now();
    word.updated_at = Date.now();
    await this.adapter.put('words', word);
    return true;
  }

  /**
   * Fetch soft-deleted words (words in trash), optionally filtered and sorted by deleted_at DESC.
   * Joins with learning_states and folder associations.
   */
  async getTrashWords(filters?: { search?: string; level?: string }): Promise<WordWithState[]> {
    const [allWords, allStates, allWordFolders] = await Promise.all([
      this.adapter.getAll<Word>('words'),
      this.adapter.getAll<LearningState>('learning_states'),
      this.adapter.getAll<LocalWordFolderRecord>('word_folders'),
    ]);

    const stateMap = new Map<string, LearningState>();
    for (const state of allStates) {
      stateMap.set(state.word_id, state);
    }

    const folderMap = new Map<string, string[]>();
    for (const wf of allWordFolders) {
      const existing = folderMap.get(wf.word_id) || [];
      existing.push(wf.folder_id);
      folderMap.set(wf.word_id, existing);
    }

    let trashWords = allWords.filter(
      (w) => w.deleted_at !== null && w.deleted_at !== undefined
    );

    if (filters?.search) {
      const q = filters.search.toLowerCase();
      trashWords = trashWords.filter(
        (w) =>
          w.word.toLowerCase().includes(q) ||
          w.meaning.toLowerCase().includes(q) ||
          (w.notes ? w.notes.toLowerCase().includes(q) : false)
      );
    }

    if (filters?.level) {
      trashWords = trashWords.filter((w) => w.level === filters.level);
    }

    trashWords.sort((a, b) => {
      const timeA = normalizeTimestamp(a.deleted_at);
      const timeB = normalizeTimestamp(b.deleted_at);
      return timeB - timeA;
    });

    return trashWords.map((word) => ({
      ...word,
      learning_state: stateMap.get(word.id) || this.createDefaultState(word.id, word.created_at),
      folderIds: folderMap.get(word.id) || [],
    }));
  }

  /**
   * Count how many words are currently soft-deleted.
   */
  async getTrashCount(): Promise<number> {
    const allWords = await this.adapter.getAll<Word>('words');
    return allWords.filter(
      (w) => w.deleted_at !== null && w.deleted_at !== undefined
    ).length;
  }

  /**
   * Restore a soft-deleted word from trash.
   * Sets deleted_at = null, preserving learning state and review history intact.
   */
  async restoreWord(id: string): Promise<boolean> {
    const word = await this.adapter.get<Word>('words', id);
    if (!word || word.deleted_at === null || word.deleted_at === undefined) {
      return false;
    }

    word.deleted_at = null;
    word.updated_at = Date.now();
    await this.adapter.put('words', word);
    return true;
  }

  /**
   * Permanently delete a word and cascade across learning_states, review_history, and word_folders.
   */
  async permanentDeleteWord(id: string): Promise<boolean> {
    const word = await this.adapter.get<Word>('words', id);
    if (!word) return false;

    // Delete word
    await this.adapter.delete('words', id);

    // Cascade delete learning_states
    const states = await this.adapter.queryByIndex<LearningState>('learning_states', 'word_id', id);
    for (const state of states) {
      await this.adapter.delete('learning_states', state.id);
    }

    // Cascade delete review_history
    const reviews = await this.adapter.queryByIndex<LocalReviewHistoryRecord>('review_history', 'word_id', id);
    for (const review of reviews) {
      await this.adapter.delete('review_history', review.id);
    }

    // Cascade delete word_folders links
    const links = await this.adapter.queryByIndex<LocalWordFolderRecord>('word_folders', 'word_id', id);
    for (const link of links) {
      await this.adapter.delete('word_folders', link.id);
    }

    return true;
  }

  /**
   * Bulk restore soft-deleted words from trash.
   */
  async batchRestoreWords(wordIds: string[]): Promise<number> {
    const uniqueIds = Array.from(new Set(wordIds));
    let restoredCount = 0;

    for (const id of uniqueIds) {
      const restored = await this.restoreWord(id);
      if (restored) restoredCount++;
    }

    return restoredCount;
  }

  /**
   * Bulk permanently purge words from the database.
   */
  async batchPermanentDeleteWords(wordIds: string[]): Promise<number> {
    const uniqueIds = Array.from(new Set(wordIds));
    let purgedCount = 0;

    for (const id of uniqueIds) {
      const purged = await this.permanentDeleteWord(id);
      if (purged) purgedCount++;
    }

    return purgedCount;
  }

  /**
   * Permanently delete all soft-deleted words in trash.
   */
  async emptyTrash(): Promise<number> {
    const allWords = await this.adapter.getAll<Word>('words');
    const trashWords = allWords.filter(
      (w) => w.deleted_at !== null && w.deleted_at !== undefined
    );
    let purgedCount = 0;

    for (const word of trashWords) {
      const purged = await this.permanentDeleteWord(word.id);
      if (purged) purgedCount++;
    }

    return purgedCount;
  }

  /**
   * Batch updates the CEFR level for a list of words without altering learning states.
   */
  async batchUpdateCefr(wordIds: string[], level: CEFRLevel): Promise<number> {
    if (!CEFR_LEVELS.includes(level)) {
      throw new Error('Invalid CEFR level');
    }
    const uniqueIds = Array.from(new Set(wordIds));
    if (uniqueIds.length === 0) return 0;

    let updatedCount = 0;
    const nowEpoch = Date.now();

    for (const id of uniqueIds) {
      const word = await this.adapter.get<Word>('words', id);
      if (word && (word.deleted_at === null || word.deleted_at === undefined)) {
        word.level = level;
        word.updated_at = nowEpoch;
        await this.adapter.put('words', word);
        updatedCount++;
      }
    }

    return updatedCount;
  }

  /**
   * Batch deletes words with complete cascading cleanup.
   */
  async batchDeleteWords(wordIds: string[]): Promise<number> {
    const uniqueIds = Array.from(new Set(wordIds));
    let deletedCount = 0;

    for (const id of uniqueIds) {
      const deleted = await this.deleteWord(id);
      if (deleted) deletedCount++;
    }

    return deletedCount;
  }

  /**
   * Batch add or remove words from a folder.
   */
  async batchUpdateFolder(wordIds: string[], folderId: string, action: 'add' | 'remove'): Promise<void> {
    const folder = await this.adapter.get<Folder>('folders', folderId);
    if (!folder) {
      throw new LocalFolderNotFoundError();
    }

    const uniqueIds = Array.from(new Set(wordIds));
    if (uniqueIds.length === 0) return;

    const nowEpoch = Date.now();
    for (const wordId of uniqueIds) {
      const recordId = `${wordId}_${folderId}`;
      const existingWord = await this.adapter.get<Word>('words', wordId);
      if (action === 'add') {
        if (existingWord) {
          await this.adapter.put<LocalWordFolderRecord>('word_folders', {
            id: recordId,
            word_id: wordId,
            folder_id: folderId,
          });
          existingWord.updated_at = nowEpoch;
          await this.adapter.put('words', existingWord);
        }
      } else {
        await this.adapter.delete('word_folders', recordId);
        if (existingWord) {
          existingWord.updated_at = nowEpoch;
          await this.adapter.put('words', existingWord);
        }
      }
    }
  }

  /**
   * Lists all active folders with exact word counts, plus ungrouped count.
   * Soft-deleted folders and words are filtered out.
   */
  async getFolders(): Promise<FolderListResponse> {
    const [allFolders, allWords, allWordFolders] = await Promise.all([
      this.adapter.getAll<Folder>('folders'),
      this.adapter.getAll<Word>('words'),
      this.adapter.getAll<LocalWordFolderRecord>('word_folders'),
    ]);

    const activeFolders = allFolders.filter(
      (f) => f.deleted_at === null || f.deleted_at === undefined
    );
    const activeWords = allWords.filter(
      (w) => w.deleted_at === null || w.deleted_at === undefined
    );
    const activeWordIds = new Set(activeWords.map((w) => w.id));

    // Word counts per folder
    const folderCountMap = new Map<string, number>();
    const wordsWithFolder = new Set<string>();

    for (const wf of allWordFolders) {
      if (activeWordIds.has(wf.word_id)) {
        folderCountMap.set(wf.folder_id, (folderCountMap.get(wf.folder_id) || 0) + 1);
        wordsWithFolder.add(wf.word_id);
      }
    }

    const ungroupedCount = activeWords.filter((w) => !wordsWithFolder.has(w.id)).length;

    const folders: Folder[] = activeFolders.map((f) => ({
      ...f,
      wordCount: folderCountMap.get(f.id) || 0,
    }));

    // Order by created_at ASC matching server behavior
    folders.sort((a, b) => a.created_at.localeCompare(b.created_at));

    return {
      folders,
      ungroupedCount,
      totalWordCount: activeWords.length,
    };
  }

  /**
   * Get single folder by ID.
   * Returns null if folder does not exist or has been soft-deleted.
   */
  async getFolderById(id: string): Promise<Folder | null> {
    const folder = await this.adapter.get<Folder>('folders', id);
    if (!folder || (folder.deleted_at !== null && folder.deleted_at !== undefined)) return null;

    const allWords = await this.adapter.getAll<Word>('words');
    const activeWordIds = new Set(
      allWords.filter((w) => w.deleted_at === null || w.deleted_at === undefined).map((w) => w.id)
    );

    const allWordFolders = await this.adapter.queryByIndex<LocalWordFolderRecord>(
      'word_folders',
      'folder_id',
      id
    );

    const activeCount = allWordFolders.filter((wf) => activeWordIds.has(wf.word_id)).length;

    return {
      ...folder,
      wordCount: activeCount,
    };
  }

  /**
   * Create new folder.
   * Automatically populates sync_id, updated_at (epoch ms), and deleted_at (null).
   */
  async createFolder(name: string, color = '#94a3b8'): Promise<Folder> {
    const folderId = generateId();
    const nowIso = new Date().toISOString();
    const nowEpoch = Date.now();

    const folder: Folder = {
      id: folderId,
      sync_id: generateId(),
      name: name.trim(),
      color: color.trim() || '#94a3b8',
      wordCount: 0,
      created_at: nowIso,
      updated_at: nowEpoch,
      deleted_at: null,
    };

    await this.adapter.put('folders', folder);
    return folder;
  }

  /**
   * Update folder name or color.
   */
  async updateFolder(id: string, data: { name?: string; color?: string }): Promise<Folder | null> {
    const folder = await this.getFolderById(id);
    if (!folder) return null;

    const updated: Folder = {
      ...folder,
      name: data.name !== undefined ? data.name.trim() : folder.name,
      color: data.color !== undefined ? data.color.trim() : folder.color,
      updated_at: Date.now(),
      sync_id: folder.sync_id || generateId(),
      deleted_at: folder.deleted_at ?? null,
    };

    await this.adapter.put('folders', updated);
    return updated;
  }

  /**
   * Soft delete folder:
   * Sets deleted_at = Date.now(), updated_at = Date.now().
   * Deleting a folder ungroups words (cascade-removes word_folders links).
   */
  async deleteFolder(id: string): Promise<boolean> {
    const folder = await this.adapter.get<Folder>('folders', id);
    if (!folder || (folder.deleted_at !== null && folder.deleted_at !== undefined)) return false;

    folder.deleted_at = Date.now();
    folder.updated_at = Date.now();
    await this.adapter.put('folders', folder);

    // Delete folder links (words remain intact and become ungrouped)
    const links = await this.adapter.queryByIndex<LocalWordFolderRecord>(
      'word_folders',
      'folder_id',
      id
    );
    await Promise.all(links.map((link) => this.adapter.delete('word_folders', link.id)));

    return true;
  }

  /**
   * Computes the Home / Dashboard summary locally from IndexedDB.
   */
  async getHomeSummary(): Promise<HomeSummary> {
    const [allWords, allStates, allHistory] = await Promise.all([
      this.adapter.getAll<Word>('words'),
      this.adapter.getAll<LearningState>('learning_states'),
      this.adapter.getAll<LocalReviewHistoryRecord>('review_history'),
    ]);

    const activeWords = allWords.filter(
      (w) => w.deleted_at === null || w.deleted_at === undefined
    );

    const nowIso = new Date().toISOString();
    const totalWords = activeWords.length;

    // Due for review: next_review <= now OR mastery = 0
    // Due sentences: matching getStudyQueue sentence eligibility rules
    let dueForReview = 0;
    let dueSentences = 0;
    const stateMap = new Map<string, LearningState>();
    for (const state of allStates) {
      stateMap.set(state.word_id, state);
    }

    for (const word of activeWords) {
      const state = stateMap.get(word.id);
      if (!state || state.next_review <= nowIso || state.mastery === 0) {
        dueForReview++;
      }

      const hasSentencePair =
        (word.example_sentence?.trim() || '').length > 0 &&
        (word.example_translation?.trim() || '').length > 0;
      if (hasSentencePair) {
        if (!state) {
          dueSentences++;
        } else {
          const sNext = state.sentence_next_review || nowIso;
          const sMastery = state.sentence_mastery ?? 0;
          if (sNext <= nowIso || sMastery === 0) {
            dueSentences++;
          }
        }
      }
    }

    // CEFR distribution
    const cefrDistribution = CEFR_LEVELS.map((level) => {
      let levelTotal = 0;
      let mastered = 0;

      for (const word of activeWords) {
        if (word.level === level) {
          levelTotal++;
          const st = stateMap.get(word.id);
          if (st && st.mastery === 4) {
            mastered++;
          }
        }
      }

      return {
        level,
        totalWords: levelTotal,
        masteredWords: mastered,
      };
    });

    // 13 weeks (~90 days) activity calendar
    const reviewsMap = new Map<string, number>();
    for (const rev of allHistory) {
      const dateStr = rev.reviewed_at.split('T')[0];
      reviewsMap.set(dateStr, (reviewsMap.get(dateStr) || 0) + 1);
    }

    const wordsMap = new Map<string, number>();
    for (const w of activeWords) {
      const dateStr = w.created_at.split('T')[0];
      wordsMap.set(dateStr, (wordsMap.get(dateStr) || 0) + 1);
    }

    const today = new Date();
    const dayOfWeek = today.getUTCDay();
    const totalDays = 13 * 7 + dayOfWeek + 1;

    const activityDays: ActivityDay[] = [];
    for (let i = totalDays - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setUTCDate(d.getUTCDate() - i);
      const dateStr = d.toISOString().split('T')[0];
      const reviews = reviewsMap.get(dateStr) || 0;
      const wordsAdded = wordsMap.get(dateStr) || 0;
      const count = reviews + wordsAdded;
      activityDays.push({
        date: dateStr,
        count,
        reviews,
        wordsAdded,
      });
    }

    const last90Days = activityDays.slice(-90);
    const activeDaysLast90 = last90Days.filter((d) => d.count > 0).length;
    const totalContributionsLast90 = last90Days.reduce((acc, d) => acc + d.count, 0);

    let currentStreak = 0;
    const todayIndex = activityDays.length - 1;
    if (todayIndex >= 0) {
      let startIndex = -1;
      if (activityDays[todayIndex].count > 0) {
        startIndex = todayIndex;
      } else if (todayIndex > 0 && activityDays[todayIndex - 1].count > 0) {
        startIndex = todayIndex - 1;
      }

      if (startIndex >= 0) {
        for (let i = startIndex; i >= 0; i--) {
          if (activityDays[i].count > 0) {
            currentStreak++;
          } else {
            break;
          }
        }
      }
    }

    return {
      totalWords,
      dueForReview,
      dueSentences,
      cefrDistribution,
      activityDays,
      activeDaysLast90,
      totalContributionsLast90,
      activeDaysLastYear: activeDaysLast90,
      totalContributionsLastYear: totalContributionsLast90,
      reviewActivity: activityDays,
      activeDaysLast60: activeDaysLast90,
      totalReviewsLast60: totalContributionsLast90,
      currentStreak,
    };
  }

  /**
   * Computes comprehensive learning analytics matching server/services/home.ts.
   */
  async getDetailedStats(): Promise<DetailedStats> {
    await this.ensureHardRecallCountersReconciled();

    const [allWords, allStates, allHistory, allWordFolders] = await Promise.all([
      this.adapter.getAll<Word>('words'),
      this.adapter.getAll<LearningState>('learning_states'),
      this.adapter.getAll<LocalReviewHistoryRecord>('review_history'),
      this.adapter.getAll<LocalWordFolderRecord>('word_folders'),
    ]);

    const activeWords = allWords.filter(
      (w) => w.deleted_at === null || w.deleted_at === undefined
    );
    const activeWordIds = new Set(activeWords.map((w) => w.id));

    // 1. Total words
    const totalWords = activeWords.length;

    // 2. CEFR Distribution
    const cefrMap = new Map<CEFRLevel, number>();
    for (const word of activeWords) {
      cefrMap.set(word.level, (cefrMap.get(word.level) || 0) + 1);
    }
    const cefrDistribution = Array.from(cefrMap.entries()).map(([level, count]) => ({
      level,
      count,
    }));

    // 3. Mastery Distribution
    const masteryMap = new Map<number, number>();
    for (const state of allStates) {
      if (activeWordIds.has(state.word_id)) {
        masteryMap.set(state.mastery, (masteryMap.get(state.mastery) || 0) + 1);
      }
    }
    const masteryDistribution = Array.from(masteryMap.entries()).map(([mastery, count]) => ({
      mastery,
      count,
    }));

    // 4. Accuracy and totals
    let totalReviews = 0;
    let totalCorrect = 0;
    let totalWrong = 0;
    for (const state of allStates) {
      if (activeWordIds.has(state.word_id)) {
        totalReviews += state.review_count || 0;
        totalCorrect += state.correct_count || 0;
        totalWrong += state.wrong_count || 0;
      }
    }
    const accuracy = totalReviews > 0 ? (totalCorrect / totalReviews) * 100 : 0;

    // 5. Difficult Words
    const stateMap = new Map<string, LearningState>();
    for (const s of allStates) {
      stateMap.set(s.word_id, s);
    }

    const folderMap = new Map<string, string[]>();
    for (const wf of allWordFolders) {
      const existing = folderMap.get(wf.word_id) || [];
      existing.push(wf.folder_id);
      folderMap.set(wf.word_id, existing);
    }

    const difficultCandidates: WordWithState[] = [];
    for (const word of activeWords) {
      const state = stateMap.get(word.id);
      if (state && isDifficultLearningState(state)) {
        difficultCandidates.push({
          ...word,
          learning_state: state,
          folderIds: folderMap.get(word.id) || [],
        });
      }
    }
    difficultCandidates.sort(compareDifficultWords);
    const difficultWords = difficultCandidates.slice(0, 10);

    // 6. Recent Reviews
    const wordMap = new Map<string, Word>();
    for (const word of activeWords) {
      wordMap.set(word.id, word);
    }

    const sortedHistory = [...allHistory].sort((a, b) =>
      b.reviewed_at.localeCompare(a.reviewed_at)
    );

    const recentReviews: {
      word: string;
      level: CEFRLevel;
      rating: ReviewRating;
      reviewed_at: string;
    }[] = [];

    for (const rh of sortedHistory) {
      const w = wordMap.get(rh.word_id);
      if (w) {
        recentReviews.push({
          word: w.word,
          level: w.level,
          rating: rh.rating,
          reviewed_at: rh.reviewed_at,
        });
        if (recentReviews.length >= 10) break;
      }
    }

    return {
      totalWords,
      cefrDistribution,
      masteryDistribution,
      totalReviews,
      totalCorrect,
      totalWrong,
      accuracy: Math.round(accuracy),
      difficultWords,
      recentReviews,
    };
  }

  /**
   * Remove a word from a folder.
   */
  async removeWordFromFolder(wordId: string, folderId: string): Promise<void> {
    const recordId = `${wordId}_${folderId}`;
    await this.adapter.delete('word_folders', recordId);
    const word = await this.adapter.get<Word>('words', wordId);
    if (word) {
      word.updated_at = Date.now();
      await this.adapter.put('words', word);
    }
  }

  /**
   * Complete local database export structure.
   */
  async exportData(): Promise<ExportData> {
    await this.ensureHardRecallCountersReconciled();

    const [words, learning_states, review_history, folders, word_folders] = await Promise.all([
      this.adapter.getAll<Word>('words'),
      this.adapter.getAll<LearningState>('learning_states'),
      this.adapter.getAll<LocalReviewHistoryRecord>('review_history'),
      this.adapter.getAll<Folder>('folders'),
      this.adapter.getAll<LocalWordFolderRecord>('word_folders'),
    ]);

    return {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      wordCount: words.length,
      data: {
        words,
        learning_states,
        review_history,
        folders,
        word_folders,
      },
    };
  }

  /**
   * Restore local database from an ExportData backup payload.
   */
  async restoreData(data: ExportData): Promise<void> {
    if (data.schemaVersion !== 1) {
      throw new Error('Unsupported schema version');
    }
    if (!data.data || typeof data.data !== 'object') {
      throw new Error('Invalid data payload');
    }
    const { words, learning_states, review_history, folders, word_folders } = data.data;
    if (
      !Array.isArray(words) ||
      !Array.isArray(learning_states) ||
      !Array.isArray(review_history) ||
      !Array.isArray(folders) ||
      !Array.isArray(word_folders)
    ) {
      throw new Error('Missing or invalid tables in data payload');
    }

    // Clear stores
    await Promise.all([
      this.adapter.clear('word_folders'),
      this.adapter.clear('review_history'),
      this.adapter.clear('learning_states'),
      this.adapter.clear('folders'),
      this.adapter.clear('words'),
    ]);

    const normalizedWords: Word[] = words.map((w: any) => ({
      ...w,
      sync_id: w.sync_id || generateId(),
      part_of_speech: w.part_of_speech ?? null,
      example_sentence: w.example_sentence ?? null,
      example_translation: w.example_translation ?? null,
      notes: w.notes ?? null,
      updated_at:
        typeof w.updated_at === 'number'
          ? w.updated_at
          : normalizeTimestamp(w.updated_at) || Date.now(),
      deleted_at: w.deleted_at
        ? typeof w.deleted_at === 'number'
          ? w.deleted_at
          : normalizeTimestamp(w.deleted_at) || null
        : null,
    }));

    const normalizedLearningStates: LearningState[] = learning_states.map((ls: any) => ({
      ...ls,
      last_reviewed: ls.last_reviewed ?? null,
      sentence_mastery: ls.sentence_mastery ?? 0,
      sentence_interval_step: ls.sentence_interval_step ?? 0,
      sentence_next_review: ls.sentence_next_review ?? ls.next_review,
      sentence_last_reviewed: ls.sentence_last_reviewed ?? null,
    }));

    const normalizedReviewHistory: LocalReviewHistoryRecord[] = review_history.map((rh: any) => ({
      ...rh,
      sync_id: rh.sync_id || generateId(),
      mode: rh.mode === 'sentences' ? 'sentences' : 'words',
    }));

    const normalizedFolders: Folder[] = folders.map((f: any) => ({
      ...f,
      sync_id: f.sync_id || generateId(),
      color: f.color ?? '#94a3b8',
      updated_at:
        typeof f.updated_at === 'number'
          ? f.updated_at
          : normalizeTimestamp(f.updated_at) || Date.now(),
      deleted_at: f.deleted_at
        ? typeof f.deleted_at === 'number'
          ? f.deleted_at
          : normalizeTimestamp(f.deleted_at) || null
        : null,
    }));

    const normalizedWordFolders: LocalWordFolderRecord[] = word_folders
      .filter((wf: any) => wf && typeof wf.word_id === 'string' && typeof wf.folder_id === 'string')
      .map((wf: any) => ({
        ...wf,
        id: wf.id || `${wf.word_id}_${wf.folder_id}`,
        word_id: wf.word_id,
        folder_id: wf.folder_id,
      }));

    // Insert restored data
    await Promise.all([
      this.adapter.putMany('words', normalizedWords),
      this.adapter.putMany('learning_states', normalizedLearningStates),
      this.adapter.putMany('review_history', normalizedReviewHistory),
      this.adapter.putMany('folders', normalizedFolders),
      this.adapter.putMany('word_folders', normalizedWordFolders),
    ]);

    this.reconciliationPromise = this.reconcileHardRecallCounters(true);
    await this.reconciliationPromise;
  }

  /**
   * Exports words from IndexedDB formatted as CSV.
   * Only active (non-deleted) words are exported.
   */
  async exportWordsCsv(folderId?: string): Promise<string> {
    const [allWords, allWordFolders] = await Promise.all([
      this.adapter.getAll<Word>('words'),
      this.adapter.getAll<LocalWordFolderRecord>('word_folders'),
    ]);

    const activeWords = allWords.filter(
      (w) => w.deleted_at === null || w.deleted_at === undefined
    );

    const folderMap = new Map<string, Set<string>>();
    for (const wf of allWordFolders) {
      if (!folderMap.has(wf.folder_id)) {
        folderMap.set(wf.folder_id, new Set());
      }
      folderMap.get(wf.folder_id)!.add(wf.word_id);
    }

    const wordsWithFolder = new Set<string>();
    for (const wf of allWordFolders) {
      wordsWithFolder.add(wf.word_id);
    }

    let filteredWords: Word[] = [];
    if (folderId === 'ungrouped') {
      filteredWords = activeWords.filter((w) => !wordsWithFolder.has(w.id));
    } else if (folderId && folderId !== 'all') {
      const wordIdsInFolder = folderMap.get(folderId) || new Set();
      filteredWords = activeWords.filter((w) => wordIdsInFolder.has(w.id));
    } else {
      filteredWords = [...activeWords];
    }

    filteredWords.sort((a, b) => a.word.localeCompare(b.word));

    if (filteredWords.length === 0) {
      return '';
    }

    const cleanedRows = filteredWords.map((w) => ({
      word: w.word ?? '',
      meaning: w.meaning ?? '',
      level: w.level ?? '',
      part_of_speech: w.part_of_speech ?? '',
      example_sentence: w.example_sentence ?? '',
      example_translation: w.example_translation ?? '',
      notes: w.notes ?? '',
    }));

    return Papa.unparse(cleanedRows);
  }

  /**
   * Parses CSV rows and batch inserts new words into IndexedDB.
   */
  async importWordsCsv(csvContent: string): Promise<CsvImportResult> {
    const result: CsvImportResult = {
      success: true,
      imported: 0,
      skipped: 0,
      errors: [],
    };

    const parsed = Papa.parse(csvContent, {
      header: true,
      skipEmptyLines: true,
    });

    if (parsed.errors.length > 0) {
      result.success = false;
      result.errors.push(`CSV Parse Error: ${parsed.errors[0].message}`);
      return result;
    }

    const rows = parsed.data as any[];

    if (rows.length === 0) {
      result.success = false;
      result.errors.push('The CSV file is empty.');
      return result;
    }

    if (rows.length > 5000) {
      result.success = false;
      result.errors.push('Maximum limit of 5000 words exceeded.');
      return result;
    }

    const allowedColumns = [
      'word',
      'meaning',
      'level',
      'part_of_speech',
      'example_sentence',
      'example_translation',
      'notes',
    ];
    const actualColumns = parsed.meta.fields || [];

    for (const col of actualColumns) {
      if (!allowedColumns.includes(col)) {
        result.success = false;
        result.errors.push(
          `Invalid column found: '${col}'. Allowed columns are: ${allowedColumns.join(', ')}`
        );
        return result;
      }
    }

    const validRows: any[] = [];
    const allowedLevels = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
    const allowedPos = [
      'noun',
      'verb',
      'adjective',
      'adverb',
      'preposition',
      'conjunction',
      'pronoun',
      'interjection',
      'determiner',
      'phrase',
    ];

    const stripControlChars = (str: any) => {
      if (typeof str !== 'string') return null;
      return str.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').trim();
    };

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rowNum = i + 2;

      const word = stripControlChars(row.word);
      if (!word || word.length === 0) {
        result.errors.push(`Row ${rowNum}: 'word' is required.`);
        continue;
      }
      if (word.length > 200) {
        result.errors.push(`Row ${rowNum}: 'word' exceeds 200 characters.`);
        continue;
      }

      const meaning = stripControlChars(row.meaning);
      if (!meaning || meaning.length === 0) {
        result.errors.push(`Row ${rowNum}: 'meaning' is required.`);
        continue;
      }
      if (meaning.length > 500) {
        result.errors.push(`Row ${rowNum}: 'meaning' exceeds 500 characters.`);
        continue;
      }

      const level = stripControlChars(row.level)?.toUpperCase();
      if (!level || !allowedLevels.includes(level)) {
        result.errors.push(`Row ${rowNum}: 'level' must be one of ${allowedLevels.join(', ')}.`);
        continue;
      }

      let pos: string | null = stripControlChars(row.part_of_speech)?.toLowerCase() || null;
      if (pos && !allowedPos.includes(pos)) {
        result.errors.push(
          `Row ${rowNum}: 'part_of_speech' must be one of ${allowedPos.join(', ')} or empty.`
        );
        continue;
      }

      const exSen = stripControlChars(row.example_sentence);
      if (exSen && exSen.length > 1000) {
        result.errors.push(`Row ${rowNum}: 'example_sentence' exceeds 1000 characters.`);
        continue;
      }

      const exTrans = stripControlChars(row.example_translation);
      if (exTrans && exTrans.length > 1000) {
        result.errors.push(`Row ${rowNum}: 'example_translation' exceeds 1000 characters.`);
        continue;
      }

      const notes = stripControlChars(row.notes);
      if (notes && notes.length > 2000) {
        result.errors.push(`Row ${rowNum}: 'notes' exceeds 2000 characters.`);
        continue;
      }

      validRows.push({
        word,
        meaning,
        level,
        pos,
        exSen: exSen || null,
        exTrans: exTrans || null,
        notes: notes || null,
      });
    }

    if (result.errors.length > 0) {
      result.success = false;
      return result;
    }

    const allWords = await this.adapter.getAll<Word>('words');
    const existingWords = allWords.filter(
      (w) => w.deleted_at === null || w.deleted_at === undefined
    );
    const existingWordsLower = new Set(existingWords.map((w) => w.word.toLowerCase()));

    const now = new Date().toISOString();
    const nowEpoch = Date.now();
    const wordsToPut: Word[] = [];
    const statesToPut: LearningState[] = [];

    for (const r of validRows) {
      if (existingWordsLower.has(r.word.toLowerCase())) {
        result.skipped++;
        continue;
      }

      existingWordsLower.add(r.word.toLowerCase());

      const wordId = generateId();
      const stateId = generateId();

      wordsToPut.push({
        id: wordId,
        sync_id: generateId(),
        word: r.word,
        meaning: r.meaning,
        level: r.level as CEFRLevel,
        part_of_speech: r.pos,
        example_sentence: r.exSen,
        example_translation: r.exTrans,
        notes: r.notes,
        created_at: now,
        updated_at: nowEpoch,
        deleted_at: null,
      });

      statesToPut.push({
        id: stateId,
        word_id: wordId,
        mastery: 0,
        interval_step: 0,
        next_review: now,
        last_reviewed: null,
        review_count: 0,
        correct_count: 0,
        wrong_count: 0,
        consecutive_correct: 0,
        sentence_mastery: 0,
        sentence_interval_step: 0,
        sentence_next_review: now,
        sentence_last_reviewed: null,
      });

      result.imported++;
    }

    if (wordsToPut.length > 0) {
      await Promise.all([
        this.adapter.putMany('words', wordsToPut),
        this.adapter.putMany('learning_states', statesToPut),
      ]);
    }

    return result;
  }

  /**
   * Exports full portable SyncBundle containing node metadata, timestamp, words,
   * folders, word_folders junctions, and review history (including soft-deleted records for sync).
   */
  async exportSyncBundle(): Promise<SyncBundle> {
    const [words, folders, wordFolders, reviewHistory] = await Promise.all([
      this.adapter.getAll<Word>('words'),
      this.adapter.getAll<Folder>('folders'),
      this.adapter.getAll<LocalWordFolderRecord>('word_folders'),
      this.adapter.getAll<LocalReviewHistoryRecord>('review_history'),
    ]);

    let deviceId = 'local-device';
    if (typeof localStorage !== 'undefined') {
      let storedId = localStorage.getItem('learnwords-device-id');
      if (!storedId) {
        storedId = generateId();
        localStorage.setItem('learnwords-device-id', storedId);
      }
      deviceId = storedId;
    } else {
      deviceId = generateId();
    }

    return {
      version: 1,
      deviceId,
      exportedAt: new Date().toISOString(),
      words,
      folders,
      word_folders: wordFolders.map((wf) => ({
        word_id: wf.word_id,
        folder_id: wf.folder_id,
      })),
      review_history: reviewHistory.map((r) => ({
        ...r,
        mode: r.mode === 'sentences' ? 'sentences' : 'words',
      })),
    };
  }

  /**
   * Executes pure TypeScript Smart Merge with an incoming SyncBundle.
   */
  async mergeSyncBundle(bundle: SyncBundle): Promise<SyncMergeResult> {
    return executeSmartMerge(this.adapter, bundle);
  }

  // --- Internal Helpers ---

  private async getLearningStateByWordId(wordId: string, wordCreatedAt: string): Promise<LearningState> {
    const states = await this.adapter.queryByIndex<LearningState>(
      'learning_states',
      'word_id',
      wordId
    );
    if (states.length > 0) return states[0];
    return this.createDefaultState(wordId, wordCreatedAt);
  }

  private async getWordFolderIds(wordId: string): Promise<string[]> {
    const links = await this.adapter.queryByIndex<LocalWordFolderRecord>(
      'word_folders',
      'word_id',
      wordId
    );
    return links.map((l) => l.folder_id);
  }

  private async setWordFolders(wordId: string, folderIds: string[]): Promise<void> {
    // Delete existing
    const existing = await this.adapter.queryByIndex<LocalWordFolderRecord>(
      'word_folders',
      'word_id',
      wordId
    );
    await Promise.all(existing.map((l) => this.adapter.delete('word_folders', l.id)));

    // Insert new
    const puts = folderIds.map((fId) =>
      this.adapter.put<LocalWordFolderRecord>('word_folders', {
        id: `${wordId}_${fId}`,
        word_id: wordId,
        folder_id: fId,
      })
    );
    await Promise.all(puts);
  }

  private createDefaultState(wordId: string, createdAt: string): LearningState {
    return {
      id: generateId(),
      word_id: wordId,
      mastery: 0,
      interval_step: 0,
      next_review: createdAt,
      last_reviewed: null,
      review_count: 0,
      correct_count: 0,
      wrong_count: 0,
      consecutive_correct: 0,
      sentence_mastery: 0,
      sentence_interval_step: 0,
      sentence_next_review: createdAt,
      sentence_last_reviewed: null,
    };
  }
}

// Global default repository instance
export const localRepository = new LocalRepository();

export const getLocalStudyQueue = (
  limitOrFolderId?: number | string,
  folderIdOrLimit?: string | number,
  mode: StudyMode = 'words',
  practiceAll = false,
  focus?: StudyFocus
) => localRepository.getStudyQueue(limitOrFolderId, folderIdOrLimit, mode, practiceAll, focus);
export const processLocalReview = (wordId: string, rating: ReviewRating, mode: StudyMode = 'words') =>
  localRepository.processReview(wordId, rating, mode);
export const getLocalWords = (params?: Parameters<LocalRepository['getWords']>[0]) =>
  localRepository.getWords(params);
export const getLocalWordById = (id: string) => localRepository.getWordById(id);
export const createLocalWord = (dto: CreateWordDto) => localRepository.createWord(dto);
export const updateLocalWord = (id: string, dto: UpdateWordDto) =>
  localRepository.updateWord(id, dto);
export const deleteLocalWord = (id: string) => localRepository.deleteWord(id);
export const getLocalFolders = () => localRepository.getFolders();
export const getLocalFolderById = (id: string) => localRepository.getFolderById(id);
export const createLocalFolder = (name: string, color?: string) =>
  localRepository.createFolder(name, color);
export const updateLocalFolder = (id: string, data: { name?: string; color?: string }) =>
  localRepository.updateFolder(id, data);
export const deleteLocalFolder = (id: string) => localRepository.deleteFolder(id);
export const batchUpdateLocalCefr = (wordIds: string[], level: CEFRLevel) =>
  localRepository.batchUpdateCefr(wordIds, level);
export const batchDeleteLocalWords = (wordIds: string[]) =>
  localRepository.batchDeleteWords(wordIds);
export const batchUpdateLocalFolder = (
  wordIds: string[],
  folderId: string,
  action: 'add' | 'remove'
) => localRepository.batchUpdateFolder(wordIds, folderId, action);
export const getLocalHomeSummary = () => localRepository.getHomeSummary();
export const getLocalDetailedStats = () => localRepository.getDetailedStats();
export const removeLocalWordFromFolder = (wordId: string, folderId: string) =>
  localRepository.removeWordFromFolder(wordId, folderId);
export const exportLocalData = () => localRepository.exportData();
export const restoreLocalData = (data: ExportData) => localRepository.restoreData(data);
export const exportLocalWordsCsv = (folderId?: string) => localRepository.exportWordsCsv(folderId);
export const importLocalWordsCsv = (csvText: string) => localRepository.importWordsCsv(csvText);
export const exportLocalSyncBundle = () => localRepository.exportSyncBundle();
export const mergeLocalSyncBundle = (bundle: SyncBundle) => localRepository.mergeSyncBundle(bundle);
export const getLocalTrashWords = (filters?: { search?: string; level?: string }) =>
  localRepository.getTrashWords(filters);
export const getLocalTrashCount = () => localRepository.getTrashCount();
export const restoreLocalWord = (id: string) => localRepository.restoreWord(id);
export const permanentDeleteLocalWord = (id: string) => localRepository.permanentDeleteWord(id);
export const batchRestoreLocalWords = (wordIds: string[]) =>
  localRepository.batchRestoreWords(wordIds);
export const batchPermanentDeleteLocalWords = (wordIds: string[]) =>
  localRepository.batchPermanentDeleteWords(wordIds);
export const emptyLocalTrash = () => localRepository.emptyTrash();

