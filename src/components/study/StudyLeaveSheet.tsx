import { StudyMode } from '../../types';
import { Modal } from '../ui/Modal';

export type StudyLeaveAction =
  | { type: 'exit'; trigger: 'back' | 'exit-button' }
  | { type: 'switch-mode'; targetMode: StudyMode }
  | { type: 'switch-folder'; folderId: string | undefined; folderName: string };

export interface StudyLeaveSheetProps {
  isOpen: boolean;
  reviewedCount: number;
  activeReDrillCount: number;
  mode: StudyMode;
  action?: StudyLeaveAction;
  onKeepStudying: () => void;
  onEndSession: () => void;
}

export function getLeaveSheetCopy(action?: StudyLeaveAction): {
  title: string;
  confirmLabel: string;
} {
  if (action?.type === 'switch-mode') {
    const isSentences = action.targetMode === 'sentences';
    return {
      title: isSentences ? 'Switch to Sentence Practice?' : 'Switch to Word Flashcards?',
      confirmLabel: isSentences ? 'Switch to Sentences' : 'Switch to Flashcards',
    };
  }

  if (action?.type === 'switch-folder') {
    const label = action.folderName?.trim();
    return {
      title: label ? `Switch to ${label}?` : 'Switch folder?',
      confirmLabel: 'Switch Folder',
    };
  }

  return {
    title: 'Leave study session?',
    confirmLabel: 'End Session',
  };
}

export function buildLeaveSessionDescription(
  reviewedCount: number,
  activeReDrillCount: number,
  mode: StudyMode,
  action?: StudyLeaveAction
): string {
  const unit =
    mode === 'sentences'
      ? reviewedCount === 1
        ? 'sentence'
        : 'sentences'
      : reviewedCount === 1
        ? 'word'
        : 'words';

  if (action?.type === 'switch-mode') {
    if (activeReDrillCount > 0) {
      const reDrillUnit = activeReDrillCount === 1 ? 're-drill' : 're-drills';
      return `${reviewedCount} ${unit} reviewed · ${activeReDrillCount} ${reDrillUnit} remaining. Switching now resets your in-session re-drill queue.`;
    }
    return `${reviewedCount} ${unit} reviewed. Your completed reviews are saved, and switching now starts a new session.`;
  }

  if (action?.type === 'switch-folder') {
    if (activeReDrillCount > 0) {
      const reDrillUnit = activeReDrillCount === 1 ? 're-drill' : 're-drills';
      return `${reviewedCount} ${unit} reviewed · ${activeReDrillCount} ${reDrillUnit} remaining. Switching folders resets your in-session re-drill queue.`;
    }
    return `${reviewedCount} ${unit} reviewed. Your completed reviews are saved, and switching folders starts a new session.`;
  }

  if (activeReDrillCount > 0) {
    const reDrillUnit = activeReDrillCount === 1 ? 're-drill' : 're-drills';
    return `${reviewedCount} ${unit} reviewed · ${activeReDrillCount} ${reDrillUnit} remaining. Leaving now resets your in-session re-drill queue.`;
  }

  return `${reviewedCount} ${unit} reviewed. Your completed reviews are saved, and leaving now ends this session.`;
}

export function StudyLeaveSheet({
  isOpen,
  reviewedCount,
  activeReDrillCount,
  mode,
  action,
  onKeepStudying,
  onEndSession,
}: StudyLeaveSheetProps) {
  const { title, confirmLabel } = getLeaveSheetCopy(action);
  const description = buildLeaveSessionDescription(
    reviewedCount,
    activeReDrillCount,
    mode,
    action
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onKeepStudying}
      title={title}
      description={description}
      hideCloseButton
      scrollable={false}
      className="rounded-t-[24px] sm:rounded-2xl"
    >
      <div
        data-testid="study-leave-sheet-actions"
        data-leave-action={action?.type ?? 'exit'}
        className="flex flex-col gap-3 px-5 sm:px-6 pt-2 pb-[calc(1.75rem+env(safe-area-inset-bottom,0px))] sm:pb-6"
      >
        <button
          type="button"
          data-testid="btn-keep-studying"
          onClick={onKeepStudying}
          className="w-full min-h-[48px] py-3 px-4 bg-primary hover:bg-primary/90 active:scale-[0.99] transition text-primary-foreground text-[15px] font-medium rounded-xl text-center shadow-sm cursor-pointer touch-manipulation focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-card"
        >
          Keep Studying
        </button>
        <button
          type="button"
          data-testid="btn-end-session"
          onClick={onEndSession}
          className="w-full min-h-[48px] py-3 px-4 bg-transparent hover:bg-secondary/60 active:scale-[0.99] transition border border-border text-recall-again text-[15px] font-medium rounded-xl text-center cursor-pointer touch-manipulation focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-card"
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
