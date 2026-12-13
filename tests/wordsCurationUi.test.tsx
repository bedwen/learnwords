import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { FolderGrid } from '../src/components/words/FolderGrid';
import { WordForm, hasOptionalWordDetails } from '../src/components/words/WordForm';
import { WordsTable, isSentencePracticeReady } from '../src/components/words/WordsTable';
import { Folder, WordWithState } from '../src/types';

function makeWord(overrides: Partial<WordWithState> = {}): WordWithState {
  return {
    id: 'w-1',
    word: 'reluctant',
    meaning: 'unwilling and hesitant',
    level: 'B2',
    part_of_speech: null,
    example_sentence: null,
    example_translation: null,
    notes: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: 1700000000000,
    sync_id: 'sync-w-1',
    deleted_at: null,
    folderIds: [],
    learning_state: {
      id: 'ls-1',
      word_id: 'w-1',
      mastery: 1,
      interval_step: 1,
      next_review: '2026-01-02T00:00:00.000Z',
      review_count: 1,
      correct_count: 1,
      wrong_count: 0,
      consecutive_correct: 1,
    },
    ...overrides,
  };
}

describe('FolderGrid global search and All Words card', () => {
  it('renders global search input and All Words card with exact deduplicated word count', () => {
    const folders: Folder[] = [
      {
        id: 'f-1',
        name: 'Literary & Editorial',
        color: '#244238',
        wordCount: 3,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: 1700000000000,
        sync_id: 'sync-f-1',
        deleted_at: null,
      },
    ];

    const html = renderToStaticMarkup(
      <FolderGrid
        folders={folders}
        totalWordCount={6}
        ungroupedCount={3}
        trashCount={0}
        loading={false}
        onOpenFolder={vi.fn()}
        onGlobalSearch={vi.fn()}
        onNewFolder={vi.fn()}
        onAddWord={vi.fn()}
        onEditFolder={vi.fn()}
        onDeleteFolder={vi.fn()}
      />
    );

    expect(html).toContain('id="global-word-search"');
    expect(html).toContain('Search all words, meanings, or notes...');
    expect(html).toContain('All Words');
    expect(html).toContain('6 words');
    expect(html).toContain('Literary &amp; Editorial');
  });
});

describe('WordForm collapsible optional details and pinned footer', () => {
  it('detects optional word details accurately', () => {
    expect(hasOptionalWordDetails(undefined)).toBe(false);
    expect(hasOptionalWordDetails(makeWord())).toBe(false);
    expect(hasOptionalWordDetails(makeWord({ example_sentence: '   ' }))).toBe(false);
    expect(hasOptionalWordDetails(makeWord({ part_of_speech: 'adjective' }))).toBe(true);
    expect(hasOptionalWordDetails(makeWord({ example_sentence: 'She was reluctant.' }))).toBe(true);
    expect(hasOptionalWordDetails(makeWord({ example_translation: 'O isteksizdi.' }))).toBe(true);
    expect(hasOptionalWordDetails(makeWord({ notes: 'Formal register' }))).toBe(true);
    expect(hasOptionalWordDetails(makeWord({ folderIds: ['f-1'] }))).toBe(true);
  });

  it('collapses optional fields by default when adding a new word and renders pinned footer', () => {
    const html = renderToStaticMarkup(
      <WordForm
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
        preSelectedFolderIds={['f-1']}
      />
    );

    expect(html).toContain('Word');
    expect(html).toContain('Meaning');
    expect(html).toContain('CEFR Level');
    expect(html).toContain('More details (example, notes, folders)');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('id="word-form-more-details"');
    expect(html).toContain('data-testid="word-form-footer"');
    expect(html).toContain('Cancel');
    expect(html).toContain('Save');
  });

  it('auto-expands optional fields when editing a word with example sentence or notes', () => {
    const html = renderToStaticMarkup(
      <WordForm
        initialData={makeWord({ example_sentence: 'She was reluctant to leave.', notes: 'Common in essays' })}
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('id="word-form-more-details"');
    expect(html).toContain('Part of Speech');
    expect(html).toContain('Example Sentence');
    expect(html).toContain('Example Translation');
    expect(html).toContain('Notes');
  });
});

describe('WordsTable Sentence Practice readiness and mobile checkbox hit areas', () => {
  it('evaluates Sentence Practice eligibility strictly matching study service rule', () => {
    expect(isSentencePracticeReady(makeWord())).toBe(false);
    expect(isSentencePracticeReady(makeWord({ example_sentence: 'Only sentence', example_translation: '' }))).toBe(false);
    expect(isSentencePracticeReady(makeWord({ example_sentence: '   ', example_translation: 'Only translation' }))).toBe(false);
    expect(
      isSentencePracticeReady(makeWord({ example_sentence: 'A sentence.', example_translation: 'A translation.' }))
    ).toBe(true);
  });

  it('renders Sentence ready indicator only for eligible words and wraps mobile checkboxes in 44x44px labels', () => {
    const readyWord = makeWord({
      id: 'w-ready',
      word: 'ephemeral',
      example_sentence: 'Fame is ephemeral.',
      example_translation: 'Sohret gecicidir.',
    });
    const incompleteWord = makeWord({
      id: 'w-incomplete',
      word: 'lucid',
      example_sentence: 'A lucid explanation.',
      example_translation: null,
    });

    const html = renderToStaticMarkup(
      <WordsTable
        words={[readyWord, incompleteWord]}
        loading={false}
        error={null}
        isUngrouped={false}
        selectedWordIds={new Set()}
        onToggleSelect={vi.fn()}
        onToggleSelectAll={vi.fn()}
      />
    );

    // Sentence ready should appear twice for readyWord (once desktop, once mobile), never for incompleteWord
    const readyMatches = html.match(/Sentence ready/g) || [];
    expect(readyMatches).toHaveLength(2);

    // Mobile select-all and row checkboxes are wrapped in min-w-[44px] min-h-[44px] labels
    expect(html).toContain('for="mobile-words-select-all"');
    expect(html).toContain('for="mobile-word-select-w-ready"');
    expect(html).toContain('for="mobile-word-select-w-incomplete"');
    expect(html).toContain('min-w-[44px] min-h-[44px]');
  });
});
