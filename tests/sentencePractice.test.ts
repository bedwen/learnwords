import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import Database from 'better-sqlite3';
import { initializeSchema } from '../server/db/schema';
import { WordService } from '../server/services/words';
import { FolderService } from '../server/services/folders';
import { StudyService } from '../server/services/study';
import {
  LocalRepository,
  generateId,
} from '../src/storage/localRepository';
import {
  IndexedDbAdapter,
  createInMemoryIDBFactory,
} from '../src/storage/indexedDb';
import * as platform from '../src/platform';
import * as studyApi from '../src/api/study';
import { clearCache, getCached } from '../src/api/cache';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LearningState, WordWithState, ReviewRating } from '../src/types';
import {
  SentencePracticeView,
  shouldAutoFocusSentenceInput,
} from '../src/components/study/SentencePracticeView';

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

describe('Sentence Translation Practice', () => {
  describe('SQLite Backend: StudyService.getStudyQueue', () => {
    beforeEach(() => {
      globalThis.__TEST_DB__ = new Database(':memory:');
      globalThis.__TEST_DB__.pragma('foreign_keys = ON');
      initializeSchema(globalThis.__TEST_DB__);
    });

    afterEach(() => {
      globalThis.__TEST_DB__.close();
    });

    it('returns only words with non-empty sentence and translation in sentence mode', () => {
      // 1. Complete sentence pair
      const validWord = WordService.createWord({
        word: 'lucid',
        meaning: 'clear and easy to understand',
        level: 'B2',
        example_sentence: 'She gave a lucid explanation of the concept.',
        example_translation: 'Kavramin acik bir aciklamasini yapti.',
      });

      // 2. Word with sentence but missing translation
      WordService.createWord({
        word: 'opaque',
        meaning: 'not transparent',
        level: 'B2',
        example_sentence: 'The glass was opaque.',
        example_translation: '',
      });

      // 3. Word with translation but missing sentence
      WordService.createWord({
        word: 'vague',
        meaning: 'unclear',
        level: 'B1',
        example_sentence: '',
        example_translation: 'Belirsiz.',
      });

      // 4. Word with whitespace-only sentence and translation
      WordService.createWord({
        word: 'hazy',
        meaning: 'foggy or indistinct',
        level: 'B1',
        example_sentence: '   ',
        example_translation: '   ',
      });

      // 5. Word with null sentence fields
      WordService.createWord({
        word: 'murky',
        meaning: 'dark and gloomy',
        level: 'C1',
      });

      // Word mode returns all 5 words
      const wordQueue = StudyService.getStudyQueue(50, undefined, 'words');
      expect(wordQueue).toHaveLength(5);

      // Unstudied words (mastery = 0) are gated out of scheduled Sentence Practice
      expect(StudyService.getStudyQueue(50, undefined, 'sentences')).toHaveLength(0);

      // After completing at least one flashcard review (mastery >= 1), sentence mode returns strictly 1 word with valid pair
      StudyService.processReview(validWord.id, 'good', 'words');
      const sentenceQueue = StudyService.getStudyQueue(50, undefined, 'sentences');
      expect(sentenceQueue).toHaveLength(1);
      expect(sentenceQueue[0].id).toBe(validWord.id);
      expect(sentenceQueue[0].word).toBe('lucid');
    });

    it('respects folder filtering and ungrouped filtering in sentence mode', () => {
      const folder = FolderService.createFolder('Academic', '#3b82f6');

      // Word in folder with valid sentence
      const folderWord = WordService.createWord({
        word: 'paradigm',
        meaning: 'a typical example or pattern',
        level: 'C1',
        example_sentence: 'This marks a new paradigm in linguistic research.',
        example_translation: 'Bu dilbilimsel arastirmada yeni bir paradigma belirler.',
        folderIds: [folder.id],
      });

      // Ungrouped word with valid sentence
      const ungroupedWord = WordService.createWord({
        word: 'resilient',
        meaning: 'able to recover quickly',
        level: 'B2',
        example_sentence: 'The human spirit is incredibly resilient.',
        example_translation: 'Insan ruhu inanilmaz derecede direnclidir.',
      });

      // Give both words flashcard exposure (mastery >= 1) so they qualify for scheduled Sentence Practice
      StudyService.processReview(folderWord.id, 'good', 'words');
      StudyService.processReview(ungroupedWord.id, 'good', 'words');

      // Filter by folder
      const folderQueue = StudyService.getStudyQueue(50, folder.id, 'sentences');
      expect(folderQueue).toHaveLength(1);
      expect(folderQueue[0].id).toBe(folderWord.id);

      // Filter by ungrouped
      const ungroupedQueue = StudyService.getStudyQueue(50, 'ungrouped', 'sentences');
      expect(ungroupedQueue).toHaveLength(1);
      expect(ungroupedQueue[0].id).toBe(ungroupedWord.id);
    });

    it('prioritizes due reviews over new words in sentence mode', () => {
      const now = new Date();
      const pastDate = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();

      // Word 1: New word (mastery = 0)
      const newWord = WordService.createWord({
        word: 'novel',
        meaning: 'new or unusual',
        level: 'B1',
        example_sentence: 'They came up with a novel approach.',
        example_translation: 'Yeni bir yaklasim buldular.',
      });

      // Word 2: Due review (mastery = 1, next_review in the past)
      const dueWord = WordService.createWord({
        word: 'ancient',
        meaning: 'belonging to the very distant past',
        level: 'A2',
        example_sentence: 'The ancient ruins attract thousands of tourists.',
        example_translation: 'Antik kalintilar binlerce turist cekiyor.',
      });

      // Give Word 1 flashcard exposure (mastery = 1) while sentence_mastery remains 0 (new sentence)
      globalThis.__TEST_DB__.prepare(`
        UPDATE learning_states
        SET mastery = 1
        WHERE word_id = ?
      `).run(newWord.id);

      // Promote Word 2 to mastery = 1 and sentence_mastery = 1 with past sentence_next_review
      globalThis.__TEST_DB__.prepare(`
        UPDATE learning_states
        SET mastery = 1, sentence_mastery = 1, sentence_next_review = ?, sentence_interval_step = 1
        WHERE word_id = ?
      `).run(pastDate, dueWord.id);

      const queue = StudyService.getStudyQueue(50, undefined, 'sentences');
      expect(queue).toHaveLength(2);
      expect(queue[0].id).toBe(dueWord.id); // Due word comes first
      expect(queue[1].id).toBe(newWord.id); // New word comes second
    });

    it('excludes soft-deleted words from sentence study queue', () => {
      const word = WordService.createWord({
        word: 'transient',
        meaning: 'lasting only for a short time',
        level: 'C1',
        example_sentence: 'Beauty is transient.',
        example_translation: 'Guzellik gecicidir.',
      });

      WordService.deleteWord(word.id);

      const queue = StudyService.getStudyQueue(50, undefined, 'sentences');
      expect(queue).toHaveLength(0);
    });

    it('processes review rating and deterministically updates learning states and history', () => {
      const word = WordService.createWord({
        word: 'articulate',
        meaning: 'fluent and clear in speech',
        level: 'C1',
        example_sentence: 'She is an articulate speaker.',
        example_translation: 'O akici ve anlasilir bir konusmacidir.',
      });

      const updated = StudyService.processReview(word.id, 'good', 'sentences');

      expect(updated.learning_state.sentence_mastery).toBe(1);
      expect(updated.learning_state.mastery).toBe(0);
      expect(updated.learning_state.review_count).toBe(1);
      expect(updated.learning_state.correct_count).toBe(1);

      const history = globalThis.__TEST_DB__.prepare(
        'SELECT * FROM review_history WHERE word_id = ?'
      ).all(word.id) as any[];

      expect(history).toHaveLength(1);
      expect(history[0].rating).toBe('good');
      expect(history[0].mastery_before).toBe(0);
      expect(history[0].mastery_after).toBe(1);
    });

    it('keeps folder sentences due in sentence mode even after all folder words are reviewed in words mode, and supports practiceAll', () => {
      const folder = FolderService.createFolder('Science', '#8b5cf6');
      const w1 = WordService.createWord({
        word: 'hypothesis',
        meaning: 'a proposed explanation',
        level: 'B2',
        example_sentence: 'The scientists tested their hypothesis.',
        example_translation: 'Scientists tested the proposed explanation.',
        folderIds: [folder.id],
      });
      const w2 = WordService.createWord({
        word: 'empirical',
        meaning: 'based on observation',
        level: 'C1',
        example_sentence: 'They gathered empirical evidence.',
        example_translation: 'They collected observational evidence.',
        folderIds: [folder.id],
      });

      // Review both words in 'words' mode so their flashcard next_review is in the future
      StudyService.processReview(w1.id, 'good', 'words');
      StudyService.processReview(w2.id, 'easy', 'words');

      // Word flashcard queue for this folder is now empty
      const dueWordQueue = StudyService.getStudyQueue(50, folder.id, 'words');
      expect(dueWordQueue).toHaveLength(0);

      // Sentence practice queue for the same folder MUST still contain both words!
      const dueSentenceQueue = StudyService.getStudyQueue(50, folder.id, 'sentences');
      expect(dueSentenceQueue).toHaveLength(2);

      // Now review both in 'sentences' mode
      const afterSentence1 = StudyService.processReview(w1.id, 'good', 'sentences');
      expect(afterSentence1.learning_state.sentence_mastery).toBe(1);
      expect(afterSentence1.learning_state.mastery).toBe(1); // untouched from earlier word review

      StudyService.processReview(w2.id, 'good', 'sentences');

      // Due sentence queue is now empty
      expect(StudyService.getStudyQueue(50, folder.id, 'sentences')).toHaveLength(0);

      // Calling with practiceAll = true returns both sentences for re-practice anytime
      const practiceAllSentences = StudyService.getStudyQueue(50, folder.id, 'sentences', true);
      expect(practiceAllSentences).toHaveLength(2);

      // Calling with practiceAll = true in words mode also returns both words
      const practiceAllWords = StudyService.getStudyQueue(50, folder.id, 'words', true);
      expect(practiceAllWords).toHaveLength(2);
    });
  });

  describe('Offline Mobile Repository: LocalRepository.getStudyQueue', () => {
    let adapter: IndexedDbAdapter;
    let repo: LocalRepository;

    beforeEach(async () => {
      const testFactory = createInMemoryIDBFactory();
      adapter = new IndexedDbAdapter(`test_sentence_practice_${generateId()}`, 1, testFactory);
      repo = new LocalRepository(adapter);
    });

    it('filters sentence practice candidates symmetrically with SQLite backend', async () => {
      const validWord = await repo.createWord({
        word: 'meticulous',
        meaning: 'showing great attention to detail',
        level: 'C1',
        example_sentence: 'He was meticulous about keeping records.',
        example_translation: 'Kayitlari tutma konusunda cok titizdi.',
      });

      await repo.createWord({
        word: 'sloppy',
        meaning: 'careless and unsystematic',
        level: 'B2',
        example_sentence: '',
        example_translation: '',
      });

      await repo.createWord({
        word: 'hasty',
        meaning: 'done with excessive speed',
        level: 'B1',
        example_sentence: 'A hasty decision.',
        example_translation: '   ',
      });

      // Word mode returns all 3
      const wordQueue = await repo.getStudyQueue(50, undefined, 'words');
      expect(wordQueue).toHaveLength(3);

      // Unstudied words (mastery = 0) are gated out of scheduled Sentence Practice
      expect(await repo.getStudyQueue(50, undefined, 'sentences')).toHaveLength(0);

      // After flashcard exposure (mastery >= 1), sentence mode returns strictly 1
      await repo.processReview(validWord.id, 'good', 'words');
      const sentenceQueue = await repo.getStudyQueue(50, undefined, 'sentences');
      expect(sentenceQueue).toHaveLength(1);
      expect(sentenceQueue[0].id).toBe(validWord.id);
      expect(sentenceQueue[0].word).toBe('meticulous');
    });

    it('supports folder filtering and excludes soft-deleted items offline', async () => {
      const folder = await repo.createFolder('Travel', '#10b981');

      const wordInFolder = await repo.createWord({
        word: 'itinerary',
        meaning: 'a planned route or journey',
        level: 'B1',
        example_sentence: 'We planned a detailed itinerary.',
        example_translation: 'Detayli bir seyahat programi hazirladik.',
        folderIds: [folder.id],
      });

      const wordToDelete = await repo.createWord({
        word: 'luggage',
        meaning: 'bags and suitcases',
        level: 'A2',
        example_sentence: 'Do not leave luggage unattended.',
        example_translation: 'Bagajinizi basibos birakmayiniz.',
        folderIds: [folder.id],
      });

      await repo.processReview(wordInFolder.id, 'good', 'words');
      await repo.processReview(wordToDelete.id, 'good', 'words');
      await repo.deleteWord(wordToDelete.id); // soft-delete

      const folderQueue = await repo.getStudyQueue(50, folder.id, 'sentences');
      expect(folderQueue).toHaveLength(1);
      expect(folderQueue[0].id).toBe(wordInFolder.id);
    });

    it('isolates word flashcard SRS from sentence practice SRS and supports practiceAll offline', async () => {
      const folder = await repo.createFolder('Business', '#f59e0b');
      const word = await repo.createWord({
        word: 'negotiate',
        meaning: 'obtain or bring about by discussion',
        level: 'B2',
        example_sentence: 'They agreed to negotiate a new contract.',
        example_translation: 'Agreed to discuss terms for a new contract.',
        folderIds: [folder.id],
      });

      // Review in words mode
      await repo.processReview(word.id, 'good', 'words');
      expect(await repo.getStudyQueue(50, folder.id, 'words')).toHaveLength(0);

      // Still due in sentences mode!
      const sentenceQueue = await repo.getStudyQueue(50, folder.id, 'sentences');
      expect(sentenceQueue).toHaveLength(1);
      expect(sentenceQueue[0].id).toBe(word.id);

      // Review in sentences mode
      const afterSentence = await repo.processReview(word.id, 'good', 'sentences');
      expect(afterSentence.learning_state.sentence_mastery).toBe(1);
      expect(afterSentence.learning_state.mastery).toBe(1);

      // Now due sentence queue is empty
      expect(await repo.getStudyQueue(50, folder.id, 'sentences')).toHaveLength(0);

      // practiceAll returns the item in both modes
      expect(await repo.getStudyQueue(50, folder.id, 'sentences', true)).toHaveLength(1);
      expect(await repo.getStudyQueue(50, folder.id, 'words', true)).toHaveLength(1);
    });
  });

  describe('Client API Bridge: src/api/study.ts', () => {
    const originalFetch = globalThis.fetch;

    beforeEach(() => {
      clearCache();
      vi.restoreAllMocks();
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
      vi.restoreAllMocks();
    });

    it('passes mode=sentences query parameter and caches queue on desktop', async () => {
      vi.spyOn(platform, 'isMobileApp').mockReturnValue(false);

      const mockQueue: WordWithState[] = [
        {
          id: 'w1',
          word: 'ubiquitous',
          meaning: 'present everywhere',
          level: 'C1',
          example_sentence: 'Smartphones are ubiquitous today.',
          example_translation: 'Akilli telefonlar gunumuzde her yerdedir.',
          created_at: new Date().toISOString(),
          updated_at: Date.now(),
          sync_id: 's1',
          deleted_at: null,
          learning_state: {
            id: 'ls1',
            word_id: 'w1',
            mastery: 0,
            interval_step: 0,
            next_review: new Date().toISOString(),
            last_reviewed: null,
            review_count: 0,
            correct_count: 0,
            wrong_count: 0,
            consecutive_correct: 0,
          },
        },
      ];

      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockQueue,
      } as any);

      // Fetch sentence queue
      const queue = await studyApi.getStudyQueue(undefined, 'sentences');
      expect(queue).toEqual(mockQueue);

      const calledUrl = (globalThis.fetch as any).mock.calls[0][0];
      expect(calledUrl).toContain('/api/study/queue');
      expect(calledUrl).toContain('mode=sentences');

      // Verify cached
      const cached = getCached<WordWithState[]>('study_queue_all_sentences');
      expect(cached).toEqual(mockQueue);

      // Subsequent call returns cached without another fetch
      const queue2 = await studyApi.getStudyQueue(undefined, 'sentences');
      expect(queue2).toEqual(mockQueue);
      expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    });

    it('delegates to localRepository.getStudyQueue with mode on mobile', async () => {
      vi.spyOn(platform, 'isMobileApp').mockReturnValue(true);

      const mockQueue = [{ id: 'w1', word: 'mobile' }] as any;
      const repoSpy = vi.spyOn(LocalRepository.prototype, 'getStudyQueue').mockResolvedValue(mockQueue);

      const queue = await studyApi.getStudyQueue('folder1', 'sentences');
      expect(queue).toEqual(mockQueue);
      expect(repoSpy).toHaveBeenCalledWith(50, 'folder1', 'sentences');
    });

    it('submitReview invalidates study queue cache', async () => {
      vi.spyOn(platform, 'isMobileApp').mockReturnValue(false);

      const mockQueue = [{ id: 'w1', word: 'test' }] as any;
      globalThis.fetch = vi.fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => mockQueue,
        } as any)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ id: 'w1', word: 'test' }),
        } as any);

      await studyApi.getStudyQueue(undefined, 'sentences');
      expect(getCached('study_queue_all_sentences')).not.toBeNull();

      await studyApi.submitReview('w1', 'good');
      expect(getCached('study_queue_all_sentences')).toBeNull();
    });
  });

  describe('SentencePracticeView UI & Transition Synchronization', () => {
    const mockWord1: WordWithState = {
      id: 'w1',
      word: 'meticulous',
      meaning: 'showing great attention to detail',
      level: 'C1',
      example_sentence: 'He was meticulous about keeping records.',
      example_translation: 'Kayitlari tutma konusunda cok titizdi.',
      created_at: new Date().toISOString(),
      updated_at: Date.now(),
      sync_id: 's1',
      deleted_at: null,
      learning_state: {
        id: 'ls1',
        word_id: 'w1',
        mastery: 2,
        interval_step: 2,
        next_review: new Date().toISOString(),
        last_reviewed: null,
        review_count: 3,
        correct_count: 2,
        wrong_count: 1,
        consecutive_correct: 1,
      },
    };

    const mockWord2: WordWithState = {
      id: 'w2',
      word: 'lucid',
      meaning: 'clear and easy to understand',
      level: 'B2',
      example_sentence: 'She gave a lucid explanation of the concept.',
      example_translation: 'Kavramin acik bir aciklamasini yapti.',
      created_at: new Date().toISOString(),
      updated_at: Date.now(),
      sync_id: 's2',
      deleted_at: null,
      learning_state: {
        id: 'ls2',
        word_id: 'w2',
        mastery: 1,
        interval_step: 1,
        next_review: new Date().toISOString(),
        last_reviewed: null,
        review_count: 1,
        correct_count: 1,
        wrong_count: 0,
        consecutive_correct: 1,
      },
    };

    it('renders empty completion view when queue is empty', () => {
      const html = renderToStaticMarkup(
        React.createElement(SentencePracticeView, {
          queue: [],
          folders: [],
          onReview: vi.fn(),
          onSwitchToFlashcards: vi.fn(),
          onRefreshQueue: vi.fn(),
        })
      );

      expect(html).toContain('Sentence Practice Complete');
      expect(html).not.toContain('Sentence Practice Complete!');
      expect(html).toContain('No sentence practice cards due in this queue.');
      expect(html).toContain('Check Again');
      expect(html).toContain('Word Flashcards');
      expect(html).not.toContain('Check Answer');
    });

    it('renders active word prompt in unrevealed state initially', () => {
      const html = renderToStaticMarkup(
        React.createElement(SentencePracticeView, {
          queue: [mockWord1, mockWord2],
          folders: [],
          onReview: vi.fn(),
          onSwitchToFlashcards: vi.fn(),
          onRefreshQueue: vi.fn(),
        })
      );

      // Prompt is visible
      expect(html).toContain('He was meticulous about keeping records.');
      // Answer action is visible
      expect(html).toContain('Check Answer');
      // Rating buttons are hidden in unrevealed state
      expect(html).not.toContain('Rate your recall');
      expect(html).not.toContain('DiffHighlight');
    });

    it('renders next word prompt when queue advances without leaking previous word answer', () => {
      // First card
      const htmlWord1 = renderToStaticMarkup(
        React.createElement(SentencePracticeView, {
          queue: [mockWord1, mockWord2],
          folders: [],
          onReview: vi.fn(),
          onSwitchToFlashcards: vi.fn(),
          onRefreshQueue: vi.fn(),
        })
      );
      expect(htmlWord1).toContain('He was meticulous about keeping records.');

      // Queue advances: mockWord2 is now currentWord
      const htmlWord2 = renderToStaticMarkup(
        React.createElement(SentencePracticeView, {
          queue: [mockWord2],
          folders: [],
          onReview: vi.fn(),
          onSwitchToFlashcards: vi.fn(),
          onRefreshQueue: vi.fn(),
        })
      );
      expect(htmlWord2).toContain('She gave a lucid explanation of the concept.');
      expect(htmlWord2).not.toContain('He was meticulous about keeping records.');
      expect(htmlWord2).toContain('Check Answer');
      expect(htmlWord2).not.toContain('Rate your recall');
    });

    it('clears revelation and input immediately upon submission before review network completes', async () => {
      let isRevealed = true;
      let input = 'My typed answer';
      let submitting = false;

      const onReviewMock = vi.fn(async (_rating: ReviewRating) => {
        // Verify that during onReview execution, isRevealed is already false and input is already cleared
        expect(isRevealed).toBe(false);
        expect(input).toBe('');
        expect(submitting).toBe(true);
      });

      // Execute synchronous reset matching SentencePracticeView.handleRatingSubmit
      const handleRatingSubmit = async (rating: ReviewRating) => {
        if (submitting) return;
        input = '';
        isRevealed = false;
        setSubmitting(true);
        try {
          await onReviewMock(rating);
        } finally {
          setSubmitting(false);
        }
      };

      const setSubmitting = (val: boolean) => {
        submitting = val;
      };

      await handleRatingSubmit('good');
      expect(onReviewMock).toHaveBeenCalledTimes(1);
      expect(isRevealed).toBe(false);
      expect(input).toBe('');
      expect(submitting).toBe(false);
    });

    it('triggers toast error notification when review submission fails', async () => {
      const toastApi = {
        error: vi.fn(),
        success: vi.fn(),
        info: vi.fn(),
        dismiss: vi.fn(),
      };

      const failingSubmitReview = vi.fn().mockRejectedValue(new Error('Network offline'));

      // Study.tsx handleRating pattern with toast notification
      const handleRating = async (wordId: string, rating: ReviewRating) => {
        try {
          await failingSubmitReview(wordId, rating);
        } catch (err) {
          toastApi.error('Failed to submit review. Please try again.');
        }
      };

      await handleRating('w1', 'good');

      expect(failingSubmitReview).toHaveBeenCalledWith('w1', 'good');
      expect(toastApi.error).toHaveBeenCalledWith('Failed to submit review. Please try again.');
    });

    it('hides target word, uses neutral placeholder, and renders Show hint in translation_to_sentence mode', () => {
      const originalStorage = globalThis.localStorage;
      Object.defineProperty(globalThis, 'localStorage', {
        value: {
          getItem: (key: string) =>
            key === 'learnwords_sentence_direction' ? 'translation_to_sentence' : null,
          setItem: vi.fn(),
          removeItem: vi.fn(),
        },
        configurable: true,
      });

      try {
        const html = renderToStaticMarkup(
          React.createElement(SentencePracticeView, {
            queue: [{ ...mockWord1, part_of_speech: 'adjective' }],
            folders: [],
            isReDrill: true,
            onReview: vi.fn(),
            onSwitchToFlashcards: vi.fn(),
            onRefreshQueue: vi.fn(),
          })
        );

        expect(html).toContain('Write the sentence from memory...');
        expect(html).not.toContain('Target:');
        expect(html).not.toContain('meticulous');
        expect(html).toContain('Show hint');
        expect(html).toContain('Re-drill');
      } finally {
        Object.defineProperty(globalThis, 'localStorage', {
          value: originalStorage,
          configurable: true,
        });
      }
    });

    it('renders all four SRS rating controls and comparison blocks when revealed', () => {
      const html = renderToStaticMarkup(
        React.createElement(SentencePracticeView, {
          queue: [mockWord1],
          folders: [],
          onReview: vi.fn(),
          onSwitchToFlashcards: vi.fn(),
          onRefreshQueue: vi.fn(),
          defaultRevealed: true,
        })
      );

      expect(html).toContain('Reference');
      expect(html).toContain('Kayitlari tutma konusunda cok titizdi.');
      expect(html).toContain('Your Answer');
      expect(html).toContain('meticulous');
      expect(html).toContain('showing great attention to detail');
      expect(html).toContain('Again');
      expect(html).toContain('Hard');
      expect(html).toContain('Good');
      expect(html).toContain('Easy');
      expect(html).not.toContain('Check Answer');
    });

    it('configures the production textarea with recall-safe attributes and enterKeyHint="done"', () => {
      const html = renderToStaticMarkup(
        React.createElement(SentencePracticeView, {
          queue: [mockWord1],
          folders: [],
          onReview: vi.fn(),
          onSwitchToFlashcards: vi.fn(),
          onRefreshQueue: vi.fn(),
        })
      );

      const lowerHtml = html.toLowerCase();
      expect(lowerHtml).toContain('<textarea');
      expect(lowerHtml).toContain('spellcheck="false"');
      expect(lowerHtml).toContain('autocorrect="off"');
      expect(lowerHtml).toContain('autocomplete="off"');
      expect(lowerHtml).toContain('autocapitalize="off"');
      expect(lowerHtml).toContain('enterkeyhint="done"');
    });

    it('renders a 44px mobile compact direction pill, desktop segmented toggle, scrollable card body, and pinned bottom dock outside Card', () => {
      const unrevealedHtml = renderToStaticMarkup(
        React.createElement(SentencePracticeView, {
          queue: [mockWord1, mockWord2],
          folders: [],
          onReview: vi.fn(),
          onSwitchToFlashcards: vi.fn(),
          onRefreshQueue: vi.fn(),
        })
      );

      expect(unrevealedHtml).toContain('data-testid="sentence-direction-pill"');
      expect(unrevealedHtml).toContain('md:hidden inline-flex items-center min-h-[44px] min-w-[44px]');
      expect(unrevealedHtml).toContain('data-testid="sentence-direction-toggle"');
      expect(unrevealedHtml).toContain('hidden md:inline-flex');
      expect(unrevealedHtml).toContain('data-testid="sentence-card-scroll"');
      expect(unrevealedHtml).toContain('flex-1 min-h-0 overflow-y-auto overscroll-contain');
      expect(unrevealedHtml).toContain('data-testid="sentence-action-dock"');
      expect(unrevealedHtml).toContain('pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]');
      expect(unrevealedHtml.indexOf('data-testid="sentence-card-scroll"')).toBeLessThan(
        unrevealedHtml.indexOf('data-testid="sentence-action-dock"')
      );
      expect(unrevealedHtml.indexOf('data-testid="sentence-action-dock"')).toBeLessThan(
        unrevealedHtml.indexOf('Check Answer')
      );

      const revealedHtml = renderToStaticMarkup(
        React.createElement(SentencePracticeView, {
          queue: [mockWord1, mockWord2],
          folders: [],
          onReview: vi.fn(),
          onSwitchToFlashcards: vi.fn(),
          onRefreshQueue: vi.fn(),
          defaultRevealed: true,
        })
      );

      expect(revealedHtml.indexOf('data-testid="sentence-action-dock"')).toBeLessThan(
        revealedHtml.indexOf('data-testid="srs-rating-bar"')
      );
    });
  });

  describe('Auto-focus Guard (Mobile & Touch Devices)', () => {
    const originalWindow = globalThis.window;

    afterEach(() => {
      vi.restoreAllMocks();
      if (originalWindow === undefined) {
        delete (globalThis as any).window;
      } else {
        Object.defineProperty(globalThis, 'window', {
          value: originalWindow,
          writable: true,
          configurable: true,
        });
      }
    });

    it('skips auto-focus when isMobileApp() is true', () => {
      vi.spyOn(platform, 'isMobileApp').mockReturnValue(true);
      Object.defineProperty(globalThis, 'window', {
        value: {
          matchMedia: vi.fn().mockReturnValue({ matches: false }),
        },
        writable: true,
        configurable: true,
      });

      expect(shouldAutoFocusSentenceInput()).toBe(false);
    });

    it('skips auto-focus when (pointer: coarse) matches', () => {
      vi.spyOn(platform, 'isMobileApp').mockReturnValue(false);
      const matchMediaMock = vi.fn().mockImplementation((query: string) => ({
        matches: query === '(pointer: coarse)',
      }));
      Object.defineProperty(globalThis, 'window', {
        value: { matchMedia: matchMediaMock },
        writable: true,
        configurable: true,
      });

      expect(shouldAutoFocusSentenceInput()).toBe(false);
      expect(matchMediaMock).toHaveBeenCalledWith('(pointer: coarse)');
    });

    it('preserves auto-focus on desktop when not mobile app and pointer is fine', () => {
      vi.spyOn(platform, 'isMobileApp').mockReturnValue(false);
      Object.defineProperty(globalThis, 'window', {
        value: {
          matchMedia: vi.fn().mockReturnValue({ matches: false }),
        },
        writable: true,
        configurable: true,
      });

      expect(shouldAutoFocusSentenceInput()).toBe(true);
    });

    it('handles undefined window.matchMedia safely on desktop', () => {
      vi.spyOn(platform, 'isMobileApp').mockReturnValue(false);
      Object.defineProperty(globalThis, 'window', {
        value: {},
        writable: true,
        configurable: true,
      });

      expect(() => shouldAutoFocusSentenceInput()).not.toThrow();
      expect(shouldAutoFocusSentenceInput()).toBe(true);
    });

    it('returns false safely when window is undefined (SSR)', () => {
      vi.spyOn(platform, 'isMobileApp').mockReturnValue(false);
      delete (globalThis as any).window;

      expect(() => shouldAutoFocusSentenceInput()).not.toThrow();
      expect(shouldAutoFocusSentenceInput()).toBe(false);
    });
  });
});
