import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Search } from 'lucide-react';
import { Input } from '../src/components/ui/Input';
import { Select } from '../src/components/ui/Select';
import { Textarea } from '../src/components/ui/Textarea';
import { WordsFilterBar } from '../src/components/words/WordsFilterBar';
import { FolderForm } from '../src/components/words/FolderForm';
import { WordForm } from '../src/components/words/WordForm';
import { SentencePracticeView } from '../src/components/study/SentencePracticeView';
import type { Folder, WordWithState } from '../src/types';

const ROOT_DIR = path.resolve(__dirname, '..');

function extractAttributeValues(html: string, tag: string, attr: string): string[] {
  const tagRegex = new RegExp(`<${tag}\\b[^>]*>`, 'gi');
  const attrRegex = new RegExp(`\\b${attr}="([^"]*)"`, 'i');
  const values: string[] = [];
  for (const match of html.matchAll(tagRegex)) {
    const attrMatch = match[0].match(attrRegex);
    if (attrMatch) {
      values.push(attrMatch[1]);
    }
  }
  return values;
}

function assertAllLabelsAssociated(html: string): { totalLabels: number; associatedLabels: number } {
  const labelTags = [...html.matchAll(/<label\b[^>]*>/gi)].map((m) => m[0]);
  const controlIds = new Set([
    ...extractAttributeValues(html, 'input', 'id'),
    ...extractAttributeValues(html, 'select', 'id'),
    ...extractAttributeValues(html, 'textarea', 'id'),
  ]);

  let associatedLabels = 0;
  for (const labelTag of labelTags) {
    const forMatch = labelTag.match(/\bfor="([^"]+)"/i);
    if (forMatch && controlIds.has(forMatch[1])) {
      associatedLabels += 1;
    }
  }

  expect(associatedLabels).toBe(labelTags.length);
  return { totalLabels: labelTags.length, associatedLabels };
}

function makeFolder(overrides: Partial<Folder> = {}): Folder {
  return {
    id: 'f-1',
    name: 'Business English',
    color: '#34d399',
    wordCount: 4,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: 1700000000000,
    sync_id: 'sync-f-1',
    deleted_at: null,
    ...overrides,
  };
}

function makeWord(overrides: Partial<WordWithState> = {}): WordWithState {
  return {
    id: 'w-1',
    word: 'reluctant',
    meaning: 'unwilling and hesitant',
    level: 'B2',
    part_of_speech: 'adjective',
    example_sentence: 'She was reluctant to accept the offer.',
    example_translation: 'Elle etait reticente a accepter l offre.',
    notes: 'Formal register',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: 1700000000000,
    sync_id: 'sync-w-1',
    deleted_at: null,
    folderIds: ['f-1'],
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

describe('Input primitive accessibility', () => {
  it('generates a fallback id via useId and associates label htmlFor with input id', () => {
    const html = renderToStaticMarkup(
      <Input label="Word" required leftIcon={<Search className="h-4 w-4" />} />
    );

    const { totalLabels } = assertAllLabelsAssociated(html);
    expect(totalLabels).toBe(1);
    expect(html).toContain('aria-hidden="true">*</span>');
    expect(html).toContain('pointer-events-none text-muted-foreground" aria-hidden="true"');
    expect(html).not.toContain('aria-invalid=');
    expect(html).not.toContain('aria-describedby=');
  });

  it('preserves caller-supplied id, sets aria-invalid, merges aria-describedby, and renders role="alert" error', () => {
    const html = renderToStaticMarkup(
      <Input
        id="device-address"
        label="Device Address"
        aria-describedby="device-hint"
        error="Address is required"
      />
    );

    const { totalLabels } = assertAllLabelsAssociated(html);
    expect(totalLabels).toBe(1);
    expect(html).toContain('for="device-address"');
    expect(html).toContain('id="device-address"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="device-hint device-address-error"');
    expect(html).toContain('<span id="device-address-error" role="alert"');
    expect(html).toContain('Address is required');
  });
});

describe('Select primitive accessibility', () => {
  const options = [
    { value: 'A1', label: 'A1' },
    { value: 'B1', label: 'B1' },
  ];

  it('generates a fallback id via useId, associates label htmlFor, and hides decorative chevron and asterisk', () => {
    const html = renderToStaticMarkup(<Select label="CEFR Level" required options={options} />);

    const { totalLabels } = assertAllLabelsAssociated(html);
    expect(totalLabels).toBe(1);
    expect(html).toContain('aria-hidden="true">*</span>');
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
    expect(html).not.toContain('aria-invalid=');
  });

  it('preserves caller-supplied id (e.g. batch-cefr-level), sets aria-invalid, and merges aria-describedby with error alert', () => {
    const html = renderToStaticMarkup(
      <Select
        id="batch-cefr-level"
        label="CEFR Level"
        options={options}
        aria-describedby="level-help"
        error="Please select a level"
      />
    );

    const { totalLabels } = assertAllLabelsAssociated(html);
    expect(totalLabels).toBe(1);
    expect(html).toContain('for="batch-cefr-level"');
    expect(html).toContain('id="batch-cefr-level"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="level-help batch-cefr-level-error"');
    expect(html).toContain('<span id="batch-cefr-level-error" role="alert"');
    expect(html).toContain('Please select a level');
  });
});

describe('Textarea primitive accessibility', () => {
  it('generates a fallback id when id is omitted and wires error ARIA attributes', () => {
    const html = renderToStaticMarkup(
      <Textarea
        label="Notes"
        required
        aria-describedby="notes-hint"
        error="Too long"
      />
    );

    const { totalLabels } = assertAllLabelsAssociated(html);
    expect(totalLabels).toBe(1);
    const [textareaId] = extractAttributeValues(html, 'textarea', 'id');
    expect(textareaId).toBeTruthy();
    expect(html).toContain(`for="${textareaId}"`);
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain(`aria-describedby="notes-hint ${textareaId}-error"`);
    expect(html).toContain(`<span id="${textareaId}-error" role="alert"`);
    expect(html).toContain('aria-hidden="true">*</span>');
  });
});

describe('WordsFilterBar accessibility', () => {
  it('exposes descriptive aria-label names on search Input, CEFR level Select, and mastery status Select', () => {
    const html = renderToStaticMarkup(
      <WordsFilterBar
        search="test"
        onSearchChange={vi.fn()}
        level="B1"
        onLevelChange={vi.fn()}
        status="Learning"
        onStatusChange={vi.fn()}
        showFilters={true}
      />
    );

    expect(html).toContain('aria-label="Search words, meanings, or notes"');
    expect(html).toContain('aria-label="Filter by CEFR Level"');
    expect(html).toContain('aria-label="Filter by Mastery Status"');
  });
});

describe('DataManagement form control associations', () => {
  it('associates Device Address, Pairing Code, and REPLACE confirmation labels and labels the CSV export Select', () => {
    const src = fs.readFileSync(
      path.join(ROOT_DIR, 'src/pages/DataManagement.tsx'),
      'utf8'
    );

    expect(src).toContain('htmlFor="device-address"');
    expect(src).toContain('id="device-address"');
    expect(src).toContain('htmlFor="pairing-code"');
    expect(src).toContain('id="pairing-code"');
    expect(src).toContain('aria-label="Folder to export as CSV"');
    expect(src).toContain('htmlFor="restore-confirm-replace"');
    expect(src).toContain('id="restore-confirm-replace"');
  });
});

describe('SentencePracticeView textarea label association', () => {
  it('renders an associated sr-only label matching the textarea id for sentence_to_translation', () => {
    const html = renderToStaticMarkup(
      <SentencePracticeView
        queue={[makeWord()]}
        folders={[]}
        onReview={vi.fn()}
        onSwitchToFlashcards={vi.fn()}
        onRefreshQueue={vi.fn()}
      />
    );

    const { totalLabels } = assertAllLabelsAssociated(html);
    expect(totalLabels).toBeGreaterThanOrEqual(1);
    const [textareaId] = extractAttributeValues(html, 'textarea', 'id');
    expect(textareaId).toBeTruthy();
    expect(html).toContain(
      `<label for="${textareaId}" class="sr-only">Your translation of the sentence</label>`
    );
  });

  it('reflects the active direction in the sr-only textarea label for translation_to_sentence', () => {
    const originalLocalStorage = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) =>
          key === 'learnwords_sentence_direction' ? 'translation_to_sentence' : null,
        setItem: vi.fn(),
        removeItem: vi.fn(),
      },
    });
    try {
      const html = renderToStaticMarkup(
        <SentencePracticeView
          queue={[makeWord()]}
          folders={[]}
          onReview={vi.fn()}
          onSwitchToFlashcards={vi.fn()}
          onRefreshQueue={vi.fn()}
        />
      );

      const { totalLabels } = assertAllLabelsAssociated(html);
      expect(totalLabels).toBeGreaterThanOrEqual(1);
      const [textareaId] = extractAttributeValues(html, 'textarea', 'id');
      expect(textareaId).toBeTruthy();
      expect(html).toContain(
        `<label for="${textareaId}" class="sr-only">Write the sentence from memory</label>`
      );
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: originalLocalStorage,
      });
    }
  });
});

describe('FolderForm accessibility', () => {
  const expectedSwatchNames = [
    'Slate gray',
    'Soft red',
    'Soft orange',
    'Amber',
    'Lime',
    'Emerald',
    'Cyan',
    'Blue',
    'Violet',
    'Pink',
  ];

  it('uses fieldset/legend for Color, human-readable swatch names with aria-pressed, and aria-expanded on Custom color toggle', () => {
    const html = renderToStaticMarkup(
      <FolderForm
        initialData={makeFolder({ color: '#34d399' })}
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    // 100% of <label> elements (Folder Name) must be associated; Color uses <fieldset>/<legend>
    const { totalLabels } = assertAllLabelsAssociated(html);
    expect(totalLabels).toBe(1);
    expect(html).toContain('<fieldset');
    expect(html).toContain('<legend');
    expect(html).toContain('>Color</legend>');

    // All 10 preset swatches expose human-readable names (not raw hex codes) and aria-pressed
    for (const swatchName of expectedSwatchNames) {
      expect(html).toContain(`aria-label="${swatchName}"`);
    }
    expect(html).not.toContain('aria-label="Select color #');

    const emeraldButtonMatch = html.match(/<button[^>]*aria-label="Emerald"[^>]*>/);
    expect(emeraldButtonMatch?.[0]).toContain('aria-pressed="true"');

    const slateButtonMatch = html.match(/<button[^>]*aria-label="Slate gray"[^>]*>/);
    expect(slateButtonMatch?.[0]).toContain('aria-pressed="false"');

    const customToggleMatch = html.match(/<button[^>]*aria-label="Custom color"[^>]*>/);
    expect(customToggleMatch?.[0]).toContain('aria-expanded="false"');
  });

  it('labels the custom color input, marks form-level error banner with role="alert", and passes name validation error to Input', () => {
    const src = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/words/FolderForm.tsx'),
      'utf8'
    );

    expect(src).toContain('role="alert"');
    expect(src).toContain('error={nameError ?? undefined}');
    expect(src).toContain('<label htmlFor={customColorId} className="sr-only">');
    expect(src).toContain('id={customColorId}');
    expect(src).toContain('type="color"');
  });
});

describe('WordForm accessibility', () => {
  it('associates 100% of labels, groups Folders in a fieldset/legend, exposes aria-pressed on folder toggles, and hides decorative dots', () => {
    const folders = [
      makeFolder({ id: 'f-1', name: 'Business English', color: '#34d399' }),
      makeFolder({ id: 'f-2', name: 'Academic Writing', color: '#60a5fa' }),
    ];

    const html = renderToStaticMarkup(
      <WordForm
        initialData={makeWord({ folderIds: ['f-1'] })}
        folders={folders}
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    // Word, Meaning, CEFR Level, Part of Speech, Example Sentence, Example Translation, Notes = 7 associated labels
    const { totalLabels, associatedLabels } = assertAllLabelsAssociated(html);
    expect(totalLabels).toBe(7);
    expect(associatedLabels).toBe(7);

    // Folders uses fieldset/legend instead of unassociated label
    expect(html).toContain('<fieldset');
    expect(html).toContain('>Folders</legend>');

    // Folder buttons expose aria-pressed and mark color dots aria-hidden="true"
    const businessBtn = html.match(/<button[^>]*>[^<]*<span[^>]*><\/span>Business English<\/button>/);
    expect(businessBtn?.[0]).toContain('aria-pressed="true"');
    expect(businessBtn?.[0]).toContain('aria-hidden="true"');

    const academicBtn = html.match(/<button[^>]*>[^<]*<span[^>]*><\/span>Academic Writing<\/button>/);
    expect(academicBtn?.[0]).toContain('aria-pressed="false"');
    expect(academicBtn?.[0]).toContain('aria-hidden="true"');

    // Form-level error banner has role="alert"
    const src = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/words/WordForm.tsx'),
      'utf8'
    );
    expect(src).toContain('role="alert"');
  });
});
