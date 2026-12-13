import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { FolderGrid } from '../src/components/words/FolderGrid';
import { WordsFilterBar } from '../src/components/words/WordsFilterBar';
import { WordForm, hasOptionalWordDetails } from '../src/components/words/WordForm';
import { WordsTable, isSentencePracticeReady } from '../src/components/words/WordsTable';
import { BatchActionBar } from '../src/components/words/BatchActionBar';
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

describe('FolderGrid and persistent WordsFilterBar global search', () => {
  it('renders All Words card with exact deduplicated word count without duplicating global search input', () => {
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
        onEditFolder={vi.fn()}
        onDeleteFolder={vi.fn()}
      />
    );

    expect(html).not.toContain('id="global-word-search"');
    expect(html).toContain('All Words');
    expect(html).toContain('6 words');
    expect(html).toContain('Literary &amp; Editorial');
  });

  it('renders persistent #global-word-search in WordsFilterBar with optional filter controls', () => {
    const folderGridBarHtml = renderToStaticMarkup(
      <WordsFilterBar
        search=""
        onSearchChange={vi.fn()}
        level=""
        onLevelChange={vi.fn()}
        status=""
        onStatusChange={vi.fn()}
        showFilters={false}
      />
    );

    expect(folderGridBarHtml).toContain('id="global-word-search"');
    expect(folderGridBarHtml).toContain('Search all words, meanings, or notes...');
    expect(folderGridBarHtml).not.toContain('All Levels');
    expect(folderGridBarHtml).not.toContain('aria-label="Clear search"');

    const activeSearchBarHtml = renderToStaticMarkup(
      <WordsFilterBar
        search="reluctant"
        onSearchChange={vi.fn()}
        level=""
        onLevelChange={vi.fn()}
        status=""
        onStatusChange={vi.fn()}
        showFilters={true}
      />
    );

    expect(activeSearchBarHtml).toContain('id="global-word-search"');
    expect(activeSearchBarHtml).toContain('aria-label="Clear search"');
    expect(activeSearchBarHtml).toContain('All Levels');
    expect(activeSearchBarHtml).toContain('All Statuses');
    expect(activeSearchBarHtml).toContain('Reset');
  });
});

describe('WordForm collapsible optional details, textareas, and Sentence Practice cue', () => {
  it('detects optional word details for existing words while keeping new words collapsed even with pre-selected folders', () => {
    expect(hasOptionalWordDetails(undefined)).toBe(false);
    expect(hasOptionalWordDetails(undefined, [])).toBe(false);
    expect(hasOptionalWordDetails(undefined, ['f-1'])).toBe(false);
    expect(hasOptionalWordDetails(makeWord())).toBe(false);
    expect(hasOptionalWordDetails(makeWord({ example_sentence: '   ' }))).toBe(false);
    expect(hasOptionalWordDetails(makeWord({ part_of_speech: 'adjective' }))).toBe(true);
    expect(hasOptionalWordDetails(makeWord({ example_sentence: 'She was reluctant.' }))).toBe(true);
    expect(hasOptionalWordDetails(makeWord({ example_translation: 'O isteksizdi.' }))).toBe(true);
    expect(hasOptionalWordDetails(makeWord({ notes: 'Formal register' }))).toBe(true);
    expect(hasOptionalWordDetails(makeWord({ folderIds: ['f-1'] }))).toBe(true);
  });

  it('collapses optional fields by default when adding a new word without pre-selected folders and includes Save & Add Another', () => {
    const html = renderToStaticMarkup(
      <WordForm
        folders={[]}
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
        preSelectedFolderIds={[]}
      />
    );

    expect(html).toContain('Word');
    expect(html).toContain('Meaning');
    expect(html).toContain('e.g. unwilling or hesitant to do something');
    expect(html).not.toContain('placeholder="reluctant / unwilling"');
    expect(html).toContain('CEFR Level');
    expect(html).toContain('More details (example, notes, folders)');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('id="word-form-more-details"');
    expect(html).not.toContain('data-testid="word-form-folder-context"');
    expect(html).toContain('data-testid="word-form-footer"');
    expect(html).toContain('Cancel');
    expect(html).toContain('Save &amp; Add Another');
    expect(html).toContain('Save');
  });

  it('keeps optional details collapsed when preSelectedFolderIds is non-empty and renders an inline folder context line', () => {
    const folders: Folder[] = [
      {
        id: 'f-1',
        name: 'Editorial Craft',
        color: '#244238',
        wordCount: 3,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: 1700000000000,
        sync_id: 'sync-f-1',
        deleted_at: null,
      },
    ];

    const html = renderToStaticMarkup(
      <WordForm
        folders={folders}
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
        preSelectedFolderIds={['f-1']}
      />
    );

    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('id="word-form-more-details"');
    expect(html).toContain('data-testid="word-form-folder-context"');
    expect(html).toContain('Adding to:');
    expect(html).toContain('Editorial Craft');
    expect(html).toContain('Save &amp; Add Another');
  });

  it('shows Sentence Practice ready cue when editing a word with example sentence and translation and omits Save & Add Another', () => {
    const html = renderToStaticMarkup(
      <WordForm
        initialData={makeWord({
          example_sentence: 'She was reluctant to leave.',
          example_translation: 'Ayrilmak konusunda isteksizdi.',
          notes: 'Common in essays',
        })}
        folders={[]}
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('id="word-form-more-details"');
    expect(html).toContain('<textarea');
    expect(html).toContain('id="word-form-example-sentence"');
    expect(html).toContain('id="word-form-example-translation"');
    expect(html).toContain('id="word-form-notes"');
    expect(html).toContain('data-testid="sentence-practice-cue"');
    expect(html).toContain('Sentence Practice ready');
    expect(html).toContain('This word will be included in Sentence Practice.');
    expect(html).not.toContain('Save &amp; Add Another');
  });
});

describe('WordsTable Sentence Practice readiness, two-line meaning clamp, disclosure, and mobile checkbox hit areas', () => {
  it('evaluates Sentence Practice eligibility strictly matching study service rule', () => {
    expect(isSentencePracticeReady(makeWord())).toBe(false);
    expect(isSentencePracticeReady(makeWord({ example_sentence: 'Only sentence', example_translation: '' }))).toBe(false);
    expect(isSentencePracticeReady(makeWord({ example_sentence: '   ', example_translation: 'Only translation' }))).toBe(false);
    expect(
      isSentencePracticeReady(makeWord({ example_sentence: 'A sentence.', example_translation: 'A translation.' }))
    ).toBe(true);
  });

  it('renders Sentence ready indicator, two-line meaning clamp with title, Details disclosure, and 44x44px mobile checkboxes', () => {
    const readyWord = makeWord({
      id: 'w-ready',
      word: 'ephemeral',
      meaning: 'Lasting for a very short time; transitory and fleeting in nature.',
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

    // Desktop meaning uses two-line wrapping with native title tooltip instead of single-line truncate
    expect(html).toContain('line-clamp-2 break-words');
    expect(html).toContain('title="Lasting for a very short time; transitory and fleeting in nature."');
    expect(html).not.toContain('max-w-xs truncate');

    // Desktop row disclosure controls
    expect(html).toContain('id="word-details-toggle-w-ready"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls="word-details-w-ready"');

    // Mobile card disclosure controls and two-line meaning clamp
    expect(html).toContain('id="mobile-word-details-toggle-w-ready"');
    expect(html).toContain('aria-controls="mobile-word-details-w-ready"');
    expect(html).toContain('id="mobile-word-details-toggle-w-incomplete"');
    expect(html).toContain('aria-controls="mobile-word-details-w-incomplete"');
    expect(html).not.toContain('id="mobile-word-details-w-ready"');

    // Collapsed non-trash cards hide permanent Edit, Remove, and Delete buttons
    expect(html).not.toContain('>Edit<');
    expect(html).not.toContain('>Remove<');
    expect(html).not.toContain('>Delete<');

    // Mobile select-all and row checkboxes are wrapped in min-w-[44px] min-h-[44px] labels
    expect(html).toContain('for="mobile-words-select-all"');
    expect(html).toContain('for="mobile-word-select-w-ready"');
    expect(html).toContain('for="mobile-word-select-w-incomplete"');
    expect(html).toContain('min-w-[44px] min-h-[44px]');
  });

  it('keeps Restore and Delete Forever visible on collapsed mobile Trash cards alongside Details toggle', () => {
    const trashedWord = makeWord({
      id: 'w-trash',
      word: 'obsolete',
      deleted_at: '2026-01-10T00:00:00.000Z',
    });

    const html = renderToStaticMarkup(
      <WordsTable
        words={[trashedWord]}
        loading={false}
        error={null}
        isUngrouped={true}
        isTrash={true}
        selectedWordIds={new Set()}
        onToggleSelect={vi.fn()}
        onToggleSelectAll={vi.fn()}
      />
    );

    expect(html).toContain('id="mobile-restore-word-w-trash"');
    expect(html).toContain('id="mobile-permanent-delete-word-w-trash"');
    expect(html).toContain('id="mobile-word-details-toggle-w-trash"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('id="mobile-word-details-w-trash"');
  });

  it('renders expanded mobile dictionary panel with full context, folders, 44px contextual actions, and empty-detail fallback', () => {
    const folders: Folder[] = [
      {
        id: 'f-lit',
        name: 'Literary',
        color: '#244238',
        wordCount: 1,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: 1700000000000,
        sync_id: 'sync-f-lit',
        deleted_at: null,
      },
    ];
    const detailedWord = makeWord({
      id: 'w-detailed',
      word: 'alleviate',
      part_of_speech: 'verb',
      meaning: 'make suffering, deficiency, or a problem less severe',
      example_sentence: 'A warm bath can help alleviate muscle tension after a long day.',
      example_translation: 'A gentle bath eases tension after work.',
      notes: 'Often paired with pain, stress, or poverty.',
      folderIds: ['f-lit'],
    });
    const minimalWord = makeWord({
      id: 'w-minimal',
      word: 'terse',
      meaning: 'sparing in the use of words; abrupt',
      example_sentence: null,
      example_translation: null,
      notes: null,
      folderIds: [],
    });

    const folderHtml = renderToStaticMarkup(
      <WordsTable
        words={[detailedWord, minimalWord]}
        folders={folders}
        loading={false}
        error={null}
        isUngrouped={false}
        selectedWordIds={new Set()}
        onToggleSelect={vi.fn()}
        onToggleSelectAll={vi.fn()}
        initialExpandedWordIds={['w-detailed', 'w-minimal']}
      />
    );

    const mobileDetailedSection = folderHtml.slice(folderHtml.indexOf('id="mobile-word-details-w-detailed"'));
    expect(mobileDetailedSection).toContain('id="mobile-word-details-w-detailed"');
    expect(mobileDetailedSection).toContain('bg-secondary/35');
    expect(mobileDetailedSection).toContain('border-border/80');
    expect(folderHtml).not.toContain('Full Definition');
    // Meaning is rendered once in desktop and once in mobile (never duplicated in expanded panels)
    expect(folderHtml.match(/make suffering, deficiency, or a problem less severe/g)).toHaveLength(4); // 2 title attrs + 2 paragraph texts
    // Expanded rows/cards remove line-clamp-2 from the primary meaning paragraph
    expect(folderHtml).not.toContain('line-clamp-2');
    expect(mobileDetailedSection).toContain('Example Sentence');
    expect(mobileDetailedSection).toContain('font-serif italic');
    expect(mobileDetailedSection).toContain('A warm bath can help alleviate muscle tension after a long day.');
    expect(mobileDetailedSection).toContain('Example Translation');
    expect(mobileDetailedSection).toContain('A gentle bath eases tension after work.');
    expect(mobileDetailedSection).toContain('Notes');
    expect(mobileDetailedSection).toContain('Often paired with pain, stress, or poverty.');
    expect(mobileDetailedSection).toContain('Literary');
    expect(mobileDetailedSection).toContain('min-h-[44px]');
    expect(mobileDetailedSection).toContain('>Edit<');
    expect(mobileDetailedSection).toContain('>Remove<');
    expect(mobileDetailedSection).toContain('>Delete<');
    expect(mobileDetailedSection).toContain('No example sentence or notes added yet.');

    const ungroupedHtml = renderToStaticMarkup(
      <WordsTable
        words={[detailedWord]}
        folders={folders}
        loading={false}
        error={null}
        isUngrouped={true}
        selectedWordIds={new Set()}
        onToggleSelect={vi.fn()}
        onToggleSelectAll={vi.fn()}
        initialExpandedWordIds={['w-detailed']}
      />
    );

    const ungroupedMobileSection = ungroupedHtml.slice(ungroupedHtml.indexOf('id="mobile-word-details-w-detailed"'));
    expect(ungroupedMobileSection).toContain('>Edit<');
    expect(ungroupedMobileSection).not.toContain('>Remove<');
    expect(ungroupedMobileSection).toContain('>Delete<');
  });
});

describe('BatchActionBar compact mobile two-tier layout', () => {
  it('renders a slim header row with count + Clear and a single horizontal row of compact mobile action buttons', () => {
    const html = renderToStaticMarkup(
      <BatchActionBar
        selectedCount={1}
        canRemoveFromFolder={true}
        onChangeLevel={vi.fn()}
        onAddToFolder={vi.fn()}
        onRemoveFromFolder={vi.fn()}
        onDelete={vi.fn()}
        onClear={vi.fn()}
      />
    );

    expect(html).toContain('id="batch-action-bar"');
    expect(html).toContain('1 word selected');
    expect(html).toContain('id="batch-clear-selection"');
    expect(html).toContain('Clear');
    expect(html).toContain('flex-nowrap');
    expect(html).toContain('>Level<');
    expect(html).toContain('>Folder<');
    expect(html).toContain('>Remove<');
    expect(html).toContain('>Delete<');
    expect(html).toContain('h-11');
  });
});

describe('Words page confirmation modals semantic typography', () => {
  it('uses text-sm text-muted-foreground leading-relaxed across all confirmation modals with no legacy text-surface-600', () => {
    const wordsPagePath = path.resolve(__dirname, '../src/pages/Words.tsx');
    const source = fs.readFileSync(wordsPagePath, 'utf8');

    expect(source).not.toContain('text-surface-600');
    const mutedMatches = source.match(/className="text-sm text-muted-foreground leading-relaxed"/g) || [];
    // 8 confirmation modals (Batch Add to Folder has 2 branches -> 9 paragraphs total)
    expect(mutedMatches.length).toBeGreaterThanOrEqual(8);
  });
});
