import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  Modal,
  computeModalDragOffset,
  shouldDismissModalDrag,
  computeMobileViewportMetrics,
  MODAL_DRAG_DISMISS_THRESHOLD_PX,
} from '../src/components/ui/Modal';
import {
  StudyLeaveSheet,
  buildLeaveSessionDescription,
  getLeaveSheetCopy,
} from '../src/components/study/StudyLeaveSheet';
import { SyncStatusNotice } from '../src/components/ui/SyncStatusNotice';
import { hasActiveStudyProgress } from '../src/learning/studySession';
import {
  createBackButtonStack,
  resolveHardwareBack,
  type BackButtonHandler,
} from '../src/context/BackButtonContext';
import type { WordWithState } from '../src/types';

function makeWord(id: string, word: string): WordWithState {
  return {
    id,
    word,
    meaning: `meaning of ${word}`,
    level: 'C1',
    part_of_speech: 'adjective',
    example_sentence: `Example with ${word}.`,
    example_translation: `Translation of ${word}.`,
    notes: null,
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

function refOf(handler: BackButtonHandler) {
  return { current: handler };
}

describe('Android manifest soft-input safeguard', () => {
  it('configures MainActivity with android:windowSoftInputMode="adjustResize"', () => {
    const manifestPath = resolve(process.cwd(), 'android/app/src/main/AndroidManifest.xml');
    const xml = readFileSync(manifestPath, 'utf-8');
    const activityMatch = xml.match(/<activity[\s\S]*?android:name="\.MainActivity"[\s\S]*?>/);
    expect(activityMatch).not.toBeNull();
    expect(activityMatch![0]).toContain('android:windowSoftInputMode="adjustResize"');
  });
});

describe('Modal mobile drag-to-dismiss and visualViewport safeguards', () => {
  it('clamps upward or non-finite drag deltas to 0 and rounds positive deltas', () => {
    expect(computeModalDragOffset(-40)).toBe(0);
    expect(computeModalDragOffset(0)).toBe(0);
    expect(computeModalDragOffset(Number.NaN)).toBe(0);
    expect(computeModalDragOffset(64.6)).toBe(65);
  });

  it('dismisses past distance threshold or fast downward flick, and snaps back on short slow drags', () => {
    expect(shouldDismissModalDrag(MODAL_DRAG_DISMISS_THRESHOLD_PX, 500)).toBe(true);
    expect(shouldDismissModalDrag(120, 600)).toBe(true);
    // Fast downward flick (>= 40px at >= 0.5px/ms)
    expect(shouldDismissModalDrag(50, 80)).toBe(true);
    // Short slow drag snaps back
    expect(shouldDismissModalDrag(45, 300)).toBe(false);
    expect(shouldDismissModalDrag(20, 30)).toBe(false);
  });

  it('caps mobile bottom-sheet height and computes keyboard inset from visualViewport metrics', () => {
    // Closed keyboard (844px viewport)
    const closed = computeMobileViewportMetrics(844, 0, 844);
    expect(closed.keyboardInsetPx).toBe(0);
    expect(closed.maxHeightPx).toBe(Math.floor(844 * 0.88));

    // Open soft keyboard with viewport-fit=cover (innerHeight stays 844, visualViewport shrinks to 500)
    const openOverlay = computeMobileViewportMetrics(500, 0, 844);
    expect(openOverlay.keyboardInsetPx).toBe(344);
    expect(openOverlay.maxHeightPx).toBe(484);

    // Open soft keyboard with adjustResize (innerHeight and visualViewport both shrink to 500)
    const openResized = computeMobileViewportMetrics(500, 0, 500);
    expect(openResized.keyboardInsetPx).toBe(0);
    expect(openResized.maxHeightPx).toBe(Math.floor(500 * 0.88));
  });

  it('renders mobile drag handle and header affordance, supporting hideCloseButton', () => {
    const standardHtml = renderToStaticMarkup(
      React.createElement(
        Modal,
        { isOpen: true, onClose: vi.fn(), title: 'Add Word' },
        React.createElement('p', null, 'Form body')
      )
    );
    expect(standardHtml).toContain('data-testid="modal-drag-header"');
    expect(standardHtml).toContain('data-testid="modal-drag-handle"');
    expect(standardHtml).toContain('aria-label="Close modal"');

    const sheetHtml = renderToStaticMarkup(
      React.createElement(
        Modal,
        { isOpen: true, onClose: vi.fn(), title: 'Leave study session?', hideCloseButton: true },
        React.createElement('p', null, 'Actions')
      )
    );
    expect(sheetHtml).toContain('data-testid="modal-drag-handle"');
    expect(sheetHtml).not.toContain('aria-label="Close modal"');
  });
});

describe('Study active-session back guard & StudyLeaveSheet', () => {
  it('only activates guard when queue is non-empty and reviews or re-drills exist', () => {
    const w1 = makeWord('w1', 'ephemeral');
    const w2 = makeWord('w2', 'lucid');

    // Empty queue (completed or nothing due) -> never intercept
    expect(hasActiveStudyProgress([], [], {})).toBe(false);
    expect(
      hasActiveStudyProgress([], [{ wordId: 'w1', rating: 'good', mode: 'words' }], { w1: 1 })
    ).toBe(false);

    // Non-empty queue with zero reviews and zero re-drills -> do not intercept
    expect(hasActiveStudyProgress([w1, w2], [], {})).toBe(false);

    // Non-empty queue with at least one recorded review -> intercept
    expect(
      hasActiveStudyProgress([w2], [{ wordId: 'w1', rating: 'good', mode: 'words' }], {})
    ).toBe(true);

    // Non-empty queue with active re-drill -> intercept
    expect(hasActiveStudyProgress([w1], [], { w1: 1 })).toBe(true);
  });

  it('formats leave-session progress copy cleanly for words, sentences, and re-drills', () => {
    expect(buildLeaveSessionDescription(3, 1, 'words')).toBe(
      '3 words reviewed · 1 re-drill remaining. Leaving now resets your in-session re-drill queue.'
    );
    expect(buildLeaveSessionDescription(1, 2, 'sentences')).toBe(
      '1 sentence reviewed · 2 re-drills remaining. Leaving now resets your in-session re-drill queue.'
    );
    expect(buildLeaveSessionDescription(4, 0, 'words')).toBe(
      '4 words reviewed. Your completed reviews are saved, and leaving now ends this session.'
    );
  });

  it('renders StudyLeaveSheet with Keep Studying primary action and End Session secondary action', () => {
    const html = renderToStaticMarkup(
      React.createElement(StudyLeaveSheet, {
        isOpen: true,
        reviewedCount: 3,
        activeReDrillCount: 1,
        mode: 'words',
        onKeepStudying: vi.fn(),
        onEndSession: vi.fn(),
      })
    );

    expect(html).toContain('Leave study session?');
    expect(html).toContain('3 words reviewed · 1 re-drill remaining.');
    expect(html).toContain('Keep Studying');
    expect(html).toContain('End Session');
    expect(html).toContain('data-testid="btn-keep-studying"');
    expect(html).toContain('data-testid="btn-end-session"');
    expect(html).toContain('bg-primary');
    expect(html).toContain('text-recall-again');
    expect(html).not.toContain('aria-label="Close modal"');
  });

  it('renders action-specific StudyLeaveSheet titles, descriptions, and confirm labels for switch-mode and switch-folder', () => {
    const modeAction = { type: 'switch-mode' as const, targetMode: 'sentences' as const };
    expect(getLeaveSheetCopy(modeAction)).toEqual({
      title: 'Switch to Sentence Practice?',
      confirmLabel: 'Switch to Sentences',
    });
    expect(buildLeaveSessionDescription(2, 1, 'words', modeAction)).toBe(
      '2 words reviewed · 1 re-drill remaining. Switching now resets your in-session re-drill queue.'
    );

    const modeHtml = renderToStaticMarkup(
      React.createElement(StudyLeaveSheet, {
        isOpen: true,
        reviewedCount: 2,
        activeReDrillCount: 0,
        mode: 'words',
        action: modeAction,
        onKeepStudying: vi.fn(),
        onEndSession: vi.fn(),
      })
    );
    expect(modeHtml).toContain('Switch to Sentence Practice?');
    expect(modeHtml).toContain('Switch to Sentences');
    expect(modeHtml).toContain('data-leave-action="switch-mode"');

    const folderAction = {
      type: 'switch-folder' as const,
      folderId: 'f-ielts',
      folderName: 'IELTS Core',
    };
    expect(getLeaveSheetCopy(folderAction)).toEqual({
      title: 'Switch to IELTS Core?',
      confirmLabel: 'Switch Folder',
    });
    expect(buildLeaveSessionDescription(3, 0, 'words', folderAction)).toBe(
      '3 words reviewed. Your completed reviews are saved, and switching folders starts a new session.'
    );

    const folderHtml = renderToStaticMarkup(
      React.createElement(StudyLeaveSheet, {
        isOpen: true,
        reviewedCount: 3,
        activeReDrillCount: 1,
        mode: 'words',
        action: folderAction,
        onKeepStudying: vi.fn(),
        onEndSession: vi.fn(),
      })
    );
    expect(folderHtml).toContain('Switch to IELTS Core?');
    expect(folderHtml).toContain('Switch Folder');
    expect(folderHtml).toContain('data-leave-action="switch-folder"');
  });

  it('guards mode and folder switches in Study.tsx and removes rigid min-h-[280px] mobile card floor', () => {
    const studySource = readFileSync(resolve(process.cwd(), 'src/pages/Study.tsx'), 'utf-8');
    expect(studySource).not.toContain('min-h-[280px]');
    expect(studySource).toContain('data-testid="flashcard-direction-pill"');
    expect(studySource).toContain('h-[100dvh] overflow-y-auto md:h-auto md:min-h-[calc(100vh-140px)]');
    expect(studySource).toContain('const isMobilePinnedStage = queue.length > 0;');
    expect(studySource).toContain("type: 'switch-mode'");
    expect(studySource).toContain("type: 'switch-folder'");
    expect(studySource).toContain('await flushPendingReview();');
  });

  it('opens leave sheet on hardware back during active study instead of calling navigate(-1)', () => {
    const stack = createBackButtonStack();
    const navigate = vi.fn();
    const minimizeApp = vi.fn();
    let leaveConfirmOpen = false;
    let unregisterModal: (() => void) | null = null;

    // Register active-session guard
    stack.push(
      refOf(() => {
        if (leaveConfirmOpen) return false;
        leaveConfirmOpen = true;
        unregisterModal = stack.push(
          refOf(() => {
            leaveConfirmOpen = false;
            unregisterModal?.();
          })
        );
        return true;
      })
    );

    // 1st hardware back opens leave confirmation sheet without leaving /study
    resolveHardwareBack({
      stack,
      pathname: '/study',
      canGoBack: true,
      historyLength: 3,
      navigate,
      minimizeApp,
    });
    expect(leaveConfirmOpen).toBe(true);
    expect(navigate).not.toHaveBeenCalled();

    // 2nd hardware back dismisses the leave confirmation sheet (Keep Studying)
    resolveHardwareBack({
      stack,
      pathname: '/study',
      canGoBack: true,
      historyLength: 3,
      navigate,
      minimizeApp,
    });
    expect(leaveConfirmOpen).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe('SyncStatusNotice', () => {
  it('renders Warm Vellum auth-failure notice offset below header with Fix action and 44x44px mobile dismiss button', () => {
    const html = renderToStaticMarkup(
      React.createElement(SyncStatusNotice, {
        category: 'auth',
        onFix: vi.fn(),
        onDismiss: vi.fn(),
      })
    );

    expect(html).toContain('data-testid="sync-status-notice"');
    expect(html).toContain('data-failure-category="auth"');
    expect(html).toContain('top-[calc(4.25rem+env(safe-area-inset-top,0px))]');
    expect(html).toContain('Sync paused');
    expect(html).toContain('Pairing code expired');
    expect(html).toContain('Fix');
    expect(html).toContain('aria-label="Dismiss sync notice"');
    expect(html).toContain('min-h-[44px] min-w-[44px]');
    expect(html).toContain('bg-recall-again');
  });

  it('renders merge-failure notice copy for unexpected sync failures', () => {
    const html = renderToStaticMarkup(
      React.createElement(SyncStatusNotice, {
        category: 'merge',
        onFix: vi.fn(),
        onDismiss: vi.fn(),
      })
    );

    expect(html).toContain('data-failure-category="merge"');
    expect(html).toContain('Sync failed');
    expect(html).toContain('Review Direct Wi-Fi Sync settings');
    expect(html).toContain('Fix');
  });
});
