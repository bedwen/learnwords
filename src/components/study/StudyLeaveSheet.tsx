import { StudyMode } from '../../types';
import { Modal } from '../ui/Modal';

export interface StudyLeaveSheetProps {
  isOpen: boolean;
  reviewedCount: number;
  activeReDrillCount: number;
  mode: StudyMode;
  onKeepStudying: () => void;
  onEndSession: () => void;
}

export function buildLeaveSessionDescription(
  reviewedCount: number,
  activeReDrillCount: number,
  mode: StudyMode
): string {
  const unit =
    mode === 'sentences'
      ? reviewedCount === 1
        ? 'sentence'
        : 'sentences'
      : reviewedCount === 1
        ? 'word'
        : 'words';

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
  onKeepStudying,
  onEndSession,
}: StudyLeaveSheetProps) {
  const description = buildLeaveSessionDescription(reviewedCount, activeReDrillCount, mode);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onKeepStudying}
      title="Leave study session?"
      description={description}
      hideCloseButton
      scrollable={false}
      className="rounded-t-[24px] sm:rounded-2xl"
    >
      <div
        data-testid="study-leave-sheet-actions"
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
          End Session
        </button>
      </div>
    </Modal>
  );
}
