import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  Modal,
  resolveModalDismissAction,
  type ModalDismissTrigger,
} from '../src/components/ui/Modal';
import {
  WordForm,
  buildWordFormBaseline,
  isWordFormDirty,
} from '../src/components/words/WordForm';
import {
  FolderForm,
  buildFolderFormBaseline,
  isFolderFormDirty,
} from '../src/components/words/FolderForm';
import {
  createBackButtonStack,
  resolveHardwareBack,
  type BackButtonHandler,
} from '../src/context/BackButtonContext';
import type { Folder, WordWithState } from '../src/types';

const ROOT_DIR = path.resolve(__dirname, '..');

function makeWord(overrides: Partial<WordWithState> = {}): WordWithState {
  return {
    id: 'w-1',
    word: 'reluctant',
    meaning: 'unwilling or hesitant to do something',
    level: 'B2',
    part_of_speech: 'adjective',
    example_sentence: 'She was reluctant to accept the offer.',
    example_translation: "Elle etait reticente a accepter l'offre.",
    notes: 'Often followed by an infinitive.',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: 1700000000000,
    sync_id: 'sync-w-1',
    deleted_at: null,
    folderIds: ['f-1', 'f-2'],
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

function makeFolder(overrides: Partial<Folder> = {}): Folder {
  return {
    id: 'f-1',
    name: 'Editorial Craft',
    color: '#34d399',
    wordCount: 5,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: 1700000000000,
    sync_id: 'sync-f-1',
    deleted_at: null,
    ...overrides,
  };
}

function refOf(handler: BackButtonHandler) {
  return { current: handler };
}

describe('Modal dismiss guard state transitions', () => {
  const allTriggers: ModalDismissTrigger[] = [
    'escape',
    'back',
    'backdrop',
    'close-button',
    'drag',
    'cancel',
  ];

  it('closes immediately on the first gesture when hasUnsavedChanges is false', () => {
    for (const trigger of allTriggers) {
      expect(resolveModalDismissAction(false, false, trigger)).toBe('close');
      expect(resolveModalDismissAction(false, true, trigger)).toBe('close');
    }
  });

  it('intercepts every dismiss gesture and shows the confirmation strip when dirty', () => {
    for (const trigger of allTriggers) {
      expect(resolveModalDismissAction(true, false, trigger)).toBe('show-confirm');
    }
  });

  it('cancels the discard prompt and returns to editing on second Escape or Android Back', () => {
    expect(resolveModalDismissAction(true, true, 'escape')).toBe('cancel-confirm');
    expect(resolveModalDismissAction(true, true, 'back')).toBe('cancel-confirm');
  });

  it('never silently discards on repeated backdrop, close-button, drag, or cancel gestures', () => {
    expect(resolveModalDismissAction(true, true, 'backdrop')).toBe('show-confirm');
    expect(resolveModalDismissAction(true, true, 'close-button')).toBe('show-confirm');
    expect(resolveModalDismissAction(true, true, 'drag')).toBe('show-confirm');
    expect(resolveModalDismissAction(true, true, 'cancel')).toBe('show-confirm');
  });

  it('integrates with BackButtonContext LIFO stack to reveal then cancel discard confirmation without navigating', () => {
    const stack = createBackButtonStack();
    const navigate = vi.fn();
    const minimizeApp = vi.fn();
    const onClose = vi.fn();

    let isConfirmVisible = false;
    const hasUnsavedChanges = true;

    stack.push(
      refOf(() => {
        const outcome = resolveModalDismissAction(hasUnsavedChanges, isConfirmVisible, 'back');
        if (outcome === 'close') {
          onClose();
        } else if (outcome === 'show-confirm') {
          isConfirmVisible = true;
        } else if (outcome === 'cancel-confirm') {
          isConfirmVisible = false;
        }
        return true;
      })
    );

    // 1st Back press: reveals inline discard confirmation
    resolveHardwareBack({
      stack,
      pathname: '/words',
      canGoBack: true,
      historyLength: 3,
      navigate,
      minimizeApp,
    });
    expect(isConfirmVisible).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();

    // 2nd Back press: cancels discard confirmation and returns to editing
    resolveHardwareBack({
      stack,
      pathname: '/words',
      canGoBack: true,
      historyLength: 3,
      navigate,
      minimizeApp,
    });
    expect(isConfirmVisible).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(minimizeApp).not.toHaveBeenCalled();
  });
});

describe('WordForm dirty-state detection across all 8 fields', () => {
  it('starts clean for a new word with or without preSelectedFolderIds', () => {
    const emptyBaseline = buildWordFormBaseline(undefined, []);
    expect(isWordFormDirty({ ...emptyBaseline }, emptyBaseline)).toBe(false);

    const preselectedBaseline = buildWordFormBaseline(undefined, ['f-1', 'f-2']);
    expect(
      isWordFormDirty({ ...preselectedBaseline, selectedFolderIds: ['f-2', 'f-1'] }, preselectedBaseline)
    ).toBe(false);
  });

  it('detects edits to every one of the 8 fields against initialData', () => {
    const baseline = buildWordFormBaseline(makeWord());
    expect(isWordFormDirty({ ...baseline }, baseline)).toBe(false);

    expect(isWordFormDirty({ ...baseline, word: 'reluctantly' }, baseline)).toBe(true);
    expect(isWordFormDirty({ ...baseline, meaning: 'hesitant' }, baseline)).toBe(true);
    expect(isWordFormDirty({ ...baseline, level: 'C1' }, baseline)).toBe(true);
    expect(isWordFormDirty({ ...baseline, partOfSpeech: 'adverb' }, baseline)).toBe(true);
    expect(isWordFormDirty({ ...baseline, exampleSentence: 'Updated sentence.' }, baseline)).toBe(true);
    expect(isWordFormDirty({ ...baseline, exampleTranslation: 'Updated translation.' }, baseline)).toBe(true);
    expect(isWordFormDirty({ ...baseline, notes: 'Updated note' }, baseline)).toBe(true);
    expect(isWordFormDirty({ ...baseline, selectedFolderIds: ['f-1'] }, baseline)).toBe(true);
    expect(isWordFormDirty({ ...baseline, selectedFolderIds: ['f-1', 'f-2', 'f-3'] }, baseline)).toBe(true);
  });

  it('becomes clean again when Save & Add Another resets baseline with retained level and folders', () => {
    const postSaveBaseline = {
      word: '',
      meaning: '',
      level: 'C1' as const,
      partOfSpeech: '',
      exampleSentence: '',
      exampleTranslation: '',
      notes: '',
      selectedFolderIds: ['f-1'],
    };

    expect(isWordFormDirty({ ...postSaveBaseline }, postSaveBaseline)).toBe(false);
    expect(isWordFormDirty({ ...postSaveBaseline, word: 'ephemeral' }, postSaveBaseline)).toBe(true);
  });
});

describe('FolderForm dirty-state detection', () => {
  it('tracks name and color changes against initialData and defaults', () => {
    const newBaseline = buildFolderFormBaseline();
    expect(isFolderFormDirty({ ...newBaseline }, newBaseline)).toBe(false);
    expect(isFolderFormDirty({ ...newBaseline, name: 'Travel' }, newBaseline)).toBe(true);
    expect(isFolderFormDirty({ ...newBaseline, color: '#f87171' }, newBaseline)).toBe(true);

    const editBaseline = buildFolderFormBaseline(makeFolder());
    expect(isFolderFormDirty({ ...editBaseline }, editBaseline)).toBe(false);
    expect(isFolderFormDirty({ ...editBaseline, color: '#34D399' }, editBaseline)).toBe(false);
    expect(isFolderFormDirty({ ...editBaseline, name: 'Editorial' }, editBaseline)).toBe(true);
    expect(isFolderFormDirty({ ...editBaseline, color: '#60a5fa' }, editBaseline)).toBe(true);
  });
});

describe('Modal, WordForm, FolderForm, and page wiring guardrails', () => {
  it('renders clean WordForm and FolderForm inside Modal without showing the discard strip initially', () => {
    const wordModalHtml = renderToStaticMarkup(
      <Modal isOpen={true} onClose={vi.fn()} title="Add Word" scrollable={false} hasUnsavedChanges={false}>
        <WordForm folders={[]} onSubmit={vi.fn()} onCancel={vi.fn()} onDirtyChange={vi.fn()} />
      </Modal>
    );
    expect(wordModalHtml).toContain('data-testid="word-form-footer"');
    expect(wordModalHtml).not.toContain('data-testid="modal-discard-confirmation"');

    const folderModalHtml = renderToStaticMarkup(
      <Modal isOpen={true} onClose={vi.fn()} title="New Folder" hasUnsavedChanges={false}>
        <FolderForm onSubmit={vi.fn()} onCancel={vi.fn()} onDirtyChange={vi.fn()} />
      </Modal>
    );
    expect(folderModalHtml).toContain('data-testid="folder-form-footer"');
    expect(folderModalHtml).not.toContain('data-testid="modal-discard-confirmation"');
  });

  it('uses semantic Warm Vellum / Nocturnal Slate tokens, 44px mobile touch targets, and no window.confirm', () => {
    const modalSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/components/ui/Modal.tsx'), 'utf8');
    expect(modalSrc).not.toContain('window.confirm');
    expect(modalSrc).toContain('data-testid="modal-discard-confirmation"');
    expect(modalSrc).toContain('data-testid="modal-keep-editing-btn"');
    expect(modalSrc).toContain('data-testid="modal-discard-changes-btn"');
    expect(modalSrc).toContain('text-recall-again');
    expect(modalSrc).toContain('bg-primary');
    expect(modalSrc).toContain('min-h-[44px]');
  });

  it('wires hasUnsavedChanges and onDirtyChange in Words.tsx and Study.tsx', () => {
    const wordsSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/pages/Words.tsx'), 'utf8');
    expect(wordsSrc).toContain('hasUnsavedChanges={isWordFormDirty}');
    expect(wordsSrc).toContain('onDirtyChange={setIsWordFormDirty}');
    expect(wordsSrc).toContain('hasUnsavedChanges={isFolderFormDirty}');
    expect(wordsSrc).toContain('onDirtyChange={setIsFolderFormDirty}');

    const studySrc = fs.readFileSync(path.join(ROOT_DIR, 'src/pages/Study.tsx'), 'utf8');
    expect(studySrc).toContain('hasUnsavedChanges={isEditWordDirty}');
    expect(studySrc).toContain('onDirtyChange={setIsEditWordDirty}');
  });
});
