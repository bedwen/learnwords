import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { applyInert } from '../src/hooks/useInert';
import {
  STUDY_SHORTCUTS_STORAGE_KEY,
  loadStudyShortcutsEnabled,
  saveStudyShortcutsEnabled,
} from '../src/hooks/useStudyShortcutsPreference';
import {
  SentencePracticeView,
  resolveSentenceKeyAction,
} from '../src/components/study/SentencePracticeView';
import { SrsRatingBar } from '../src/components/study/SrsRatingBar';
import { Study } from '../src/pages/Study';
import { ToastProvider } from '../src/context/ToastContext';
import { BackButtonProvider } from '../src/context/BackButtonContext';
import { WordWithState } from '../src/types';

function makeWord(id: string, word: string): WordWithState {
  return {
    id,
    word,
    meaning: `meaning of ${word}`,
    level: 'C1',
    part_of_speech: 'adjective',
    example_sentence: `Example sentence with ${word}.`,
    example_translation: `Translated example for ${word}.`,
    created_at: '2025-01-01T00:00:00.000Z',
    updated_at: 1,
    sync_id: `sync-${id}`,
    deleted_at: null,
    learning_state: {
      id: `ls-${id}`,
      word_id: id,
      mastery: 1,
      interval_step: 1,
      next_review: '2025-01-01T00:00:00.000Z',
      last_reviewed: null,
      review_count: 1,
      correct_count: 1,
      wrong_count: 0,
      consecutive_correct: 1,
      sentence_mastery: 1,
      sentence_interval_step: 1,
      sentence_next_review: '2025-01-01T00:00:00.000Z',
      sentence_last_reviewed: null,
    },
  };
}

describe('Study WCAG 2.2 Level A accessibility', () => {
  describe('applyInert (React 18 inert compatibility)', () => {
    it('sets and clears both the inert property and attribute on an element', () => {
      const attrs = new Map<string, string>();
      const fakeNode = {
        inert: false,
        setAttribute: (name: string, value: string) => attrs.set(name, value),
        removeAttribute: (name: string) => attrs.delete(name),
      } as unknown as HTMLElement;

      applyInert(fakeNode, true);
      expect(fakeNode.inert).toBe(true);
      expect(attrs.has('inert')).toBe(true);

      applyInert(fakeNode, false);
      expect(fakeNode.inert).toBe(false);
      expect(attrs.has('inert')).toBe(false);
    });

    it('handles null nodes safely', () => {
      expect(() => applyInert(null, true)).not.toThrow();
      expect(() => applyInert(null, false)).not.toThrow();
    });
  });

  describe('useStudyShortcutsPreference storage helpers', () => {
    let originalStorage: Storage;
    let store: Map<string, string>;

    beforeEach(() => {
      originalStorage = globalThis.localStorage;
      store = new Map<string, string>();
      Object.defineProperty(globalThis, 'localStorage', {
        value: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => store.set(k, v),
          removeItem: (k: string) => store.delete(k),
        },
        configurable: true,
      });
    });

    afterEach(() => {
      Object.defineProperty(globalThis, 'localStorage', {
        value: originalStorage,
        configurable: true,
      });
    });

    it('defaults to enabled when no preference is stored', () => {
      expect(loadStudyShortcutsEnabled()).toBe(true);
    });

    it('persists disabled and enabled states in localStorage', () => {
      saveStudyShortcutsEnabled(false);
      expect(store.get(STUDY_SHORTCUTS_STORAGE_KEY)).toBe('false');
      expect(loadStudyShortcutsEnabled()).toBe(false);

      saveStudyShortcutsEnabled(true);
      expect(store.get(STUDY_SHORTCUTS_STORAGE_KEY)).toBe('true');
      expect(loadStudyShortcutsEnabled()).toBe(true);
    });

    it('falls back to enabled for invalid values or storage errors', () => {
      store.set(STUDY_SHORTCUTS_STORAGE_KEY, 'invalid');
      expect(loadStudyShortcutsEnabled()).toBe(true);

      Object.defineProperty(globalThis, 'localStorage', {
        value: {
          getItem: () => {
            throw new Error('restricted');
          },
          setItem: () => {
            throw new Error('restricted');
          },
        },
        configurable: true,
      });

      expect(() => saveStudyShortcutsEnabled(false)).not.toThrow();
      expect(loadStudyShortcutsEnabled()).toBe(true);
    });
  });

  describe('SentencePracticeView characterShortcutsEnabled and modifier retention', () => {
    const baseCtx = {
      isTextInput: false,
      isPracticeTextarea: false,
      isRevealed: false,
      submitting: false,
      hasWord: true,
      direction: 'translation_to_sentence' as const,
      canShowMoreHints: true,
      speechSupported: true,
    };

    const plainKey = (key: string) => ({
      key,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
    });

    it('blocks single-character H, A, E, and 1-4 shortcuts when characterShortcutsEnabled is false', () => {
      expect(
        resolveSentenceKeyAction(plainKey('h'), {
          ...baseCtx,
          characterShortcutsEnabled: false,
        })
      ).toBeNull();
      expect(
        resolveSentenceKeyAction(plainKey('a'), {
          ...baseCtx,
          characterShortcutsEnabled: false,
        })
      ).toBeNull();
      expect(
        resolveSentenceKeyAction(plainKey('e'), {
          ...baseCtx,
          characterShortcutsEnabled: false,
        })
      ).toBeNull();

      for (const key of ['1', '2', '3', '4']) {
        expect(
          resolveSentenceKeyAction(plainKey(key), {
            ...baseCtx,
            isRevealed: true,
            characterShortcutsEnabled: false,
          })
        ).toBeNull();
      }
    });

    it('keeps Alt+H active when characterShortcutsEnabled is false, while still respecting modal shortcutsDisabled', () => {
      const altH = { key: 'h', code: 'KeyH', ctrlKey: false, metaKey: false, altKey: true };

      expect(
        resolveSentenceKeyAction(altH, {
          ...baseCtx,
          characterShortcutsEnabled: false,
        })
      ).toEqual({ type: 'hint', preventDefault: true });

      expect(
        resolveSentenceKeyAction(altH, {
          ...baseCtx,
          isTextInput: true,
          isPracticeTextarea: true,
          characterShortcutsEnabled: false,
        })
      ).toEqual({ type: 'hint', preventDefault: true });

      // Modal guard still blocks even Alt+H
      expect(
        resolveSentenceKeyAction(altH, {
          ...baseCtx,
          shortcutsDisabled: true,
          characterShortcutsEnabled: true,
        })
      ).toBeNull();
    });
  });

  describe('SrsRatingBar keyboard hint visibility', () => {
    it('hides per-button [1]-[4] badges and footer hint when showKeyboardHint is false', () => {
      const scheduledHidden = renderToStaticMarkup(
        React.createElement(SrsRatingBar, {
          intervalStep: 1,
          onRate: vi.fn(),
          showKeyboardHint: false,
        })
      );
      expect(scheduledHidden).not.toContain('[1]');
      expect(scheduledHidden).not.toContain('[2]');
      expect(scheduledHidden).not.toContain('[3]');
      expect(scheduledHidden).not.toContain('[4]');
      expect(scheduledHidden).not.toContain('Rate recall with keys');

      const practiceHidden = renderToStaticMarkup(
        React.createElement(SrsRatingBar, {
          intervalStep: 1,
          sessionKind: 'practice',
          onRate: vi.fn(),
          showKeyboardHint: false,
        })
      );
      expect(practiceHidden).not.toContain('[1]');
      expect(practiceHidden).not.toContain('[2]');
      expect(practiceHidden).not.toContain('Rate recall with keys');
    });

    it('renders [1]-[4] badges and footer hint by default', () => {
      const scheduledShown = renderToStaticMarkup(
        React.createElement(SrsRatingBar, {
          intervalStep: 1,
          onRate: vi.fn(),
        })
      );
      expect(scheduledShown).toContain('[1]');
      expect(scheduledShown).toContain('[2]');
      expect(scheduledShown).toContain('[3]');
      expect(scheduledShown).toContain('[4]');
      expect(scheduledShown).toContain('Rate recall with keys');
    });
  });

  describe('SentencePracticeView direction ARIA states and keyboard hints', () => {
    it('renders role="group" with aria-label="Sentence practice direction" and aria-pressed on both buttons', () => {
      const word = makeWord('w1', 'ephemeral');
      const html = renderToStaticMarkup(
        React.createElement(SentencePracticeView, {
          queue: [word],
          folders: [],
          onReview: vi.fn(),
          onSwitchToFlashcards: vi.fn(),
          onRefreshQueue: vi.fn(),
        })
      );

      expect(html).toContain('role="group"');
      expect(html).toContain('aria-label="Sentence practice direction"');
      expect(html).toContain(
        'aria-pressed="true" data-testid="btn-direction-sentence-to-translation"'
      );
      expect(html).toContain(
        'aria-pressed="false" data-testid="btn-direction-translation-to-sentence"'
      );
      expect(html).not.toContain('role="tablist"');
      expect(html).not.toContain('aria-selected=');
    });

    it('hides rating bar [1]-[4] badges in SentencePracticeView when characterShortcutsEnabled is false', () => {
      const word = makeWord('w1', 'ephemeral');
      const html = renderToStaticMarkup(
        React.createElement(SentencePracticeView, {
          queue: [word],
          folders: [],
          defaultRevealed: true,
          characterShortcutsEnabled: false,
          onReview: vi.fn(),
          onSwitchToFlashcards: vi.fn(),
          onRefreshQueue: vi.fn(),
        })
      );

      expect(html).not.toContain('[1]');
      expect(html).not.toContain('[2]');
      expect(html).not.toContain('[3]');
      expect(html).not.toContain('[4]');
      expect(html).not.toContain('Rate recall with keys');
    });
  });

  describe('Study.tsx inert faces, Shortcuts toggle, and folder switcher ARIA', () => {
    it('wires inert hooks with focus handoff, persisted shortcuts toggle, modifier retention, and folder switcher ARIA + Escape', () => {
      const studySource = readFileSync(resolve(process.cwd(), 'src/pages/Study.tsx'), 'utf-8');

      // Inert card faces + synchronized aria-hidden
      expect(studySource).toContain('useInert<HTMLDivElement>(isRevealed');
      expect(studySource).toContain('useInert<HTMLDivElement>(!isRevealed');
      expect(studySource).toContain('aria-hidden={isRevealed}');
      expect(studySource).toContain('aria-hidden={!isRevealed}');

      // Persisted shortcuts toggle & single-character guard after Ctrl+Z/Space/Enter
      expect(studySource).toContain('useStudyShortcutsPreference()');
      expect(studySource).toContain('data-testid="btn-toggle-shortcuts"');
      expect(studySource).toContain('aria-pressed={shortcutsEnabled}');
      expect(studySource).toContain('if (!shortcutsEnabled) return;');
      expect(studySource).toContain('characterShortcutsEnabled={shortcutsEnabled}');
      expect(studySource).toContain('showKeyboardHint={shortcutsEnabled}');
      expect(studySource.indexOf("e.key.toLowerCase() === 'z'")).toBeLessThan(
        studySource.indexOf('if (!shortcutsEnabled) return;')
      );

      // Folder switcher ARIA + Escape dismissal returning focus + Android back-button preservation
      expect(studySource).toContain('aria-expanded={folderSwitcherOpen}');
      expect(studySource).toContain('aria-haspopup="menu"');
      expect(studySource).toContain('aria-controls="study-folder-switcher-menu"');
      expect(studySource).toContain('role="menu"');
      expect(studySource).toContain('role="menuitemradio"');
      expect(studySource).toContain('aria-checked={!activeFolderId}');
      expect(studySource).toContain("if (e.key === 'Escape' && folderSwitcherOpen)");
      expect(studySource).toContain('folderSwitcherTriggerRef.current?.focus()');
      expect(studySource).toContain(
        'useBackButtonHandler(folderSwitcherOpen, () => setFolderSwitcherOpen(false))'
      );
    });

    it('renders Study without throwing during SSR', () => {
      const html = renderToStaticMarkup(
        React.createElement(
          MemoryRouter,
          { initialEntries: ['/study'] },
          React.createElement(
            BackButtonProvider,
            null,
            React.createElement(ToastProvider, null, React.createElement(Study))
          )
        )
      );
      expect(html).toContain('Preparing study queue...');
    });
  });
});
