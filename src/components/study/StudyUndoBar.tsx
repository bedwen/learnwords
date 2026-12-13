import { ReviewRating } from '../../types';

const RATING_LABELS: Record<ReviewRating, string> = {
  again: 'Again',
  hard: 'Hard',
  good: 'Good',
  easy: 'Easy',
};

export interface StudyUndoBarProps {
  word: string;
  rating: ReviewRating;
  isPracticeRating?: boolean;
  onUndo: () => void;
  className?: string;
}

export function StudyUndoBar({
  word,
  rating,
  isPracticeRating = false,
  onUndo,
  className = '',
}: StudyUndoBarProps) {
  const ratingLabel =
    isPracticeRating && rating === 'good' ? 'Got it' : RATING_LABELS[rating];

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="study-undo-bar"
      className={`pointer-events-auto w-auto max-w-[min(100%,440px)] bg-card border border-border rounded-full shadow-sm pl-4 pr-2 min-h-[44px] md:min-h-[38px] flex items-center justify-between gap-3 ${className}`}
    >
      <span className="text-xs text-muted-foreground truncate min-w-0">
        Rated <span className="text-foreground/85">&ldquo;{word}&rdquo;</span> {ratingLabel}
      </span>
      <button
        type="button"
        onClick={onUndo}
        data-testid="btn-undo-rating"
        title="Undo rating (Ctrl+Z)"
        className="inline-flex items-center justify-center min-h-[44px] md:min-h-[32px] px-2.5 text-xs font-semibold text-primary hover:opacity-80 transition-opacity shrink-0 whitespace-nowrap cursor-pointer touch-manipulation"
      >
        Undo
      </button>
    </div>
  );
}
