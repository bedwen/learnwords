import { ReviewRating, StudySessionKind } from '../../types';
import { previewIntervals } from '../../learning/learningEngine';

const RATING_CONFIG: Array<{
  rating: ReviewRating;
  label: string;
  keyHint: string;
  className: string;
}> = [
  {
    rating: 'again',
    label: 'Again',
    keyHint: '[1]',
    className:
      'bg-recall-again/10 text-recall-again border-recall-again/25 hover:bg-recall-again/15 active:bg-recall-again/25',
  },
  {
    rating: 'hard',
    label: 'Hard',
    keyHint: '[2]',
    className:
      'bg-recall-hard/10 text-recall-hard border-recall-hard/25 hover:bg-recall-hard/15 active:bg-recall-hard/25',
  },
  {
    rating: 'good',
    label: 'Good',
    keyHint: '[3]',
    className:
      'bg-recall-good/10 text-recall-good border-recall-good/30 hover:bg-recall-good/15 active:bg-recall-good/25',
  },
  {
    rating: 'easy',
    label: 'Easy',
    keyHint: '[4]',
    className:
      'bg-recall-easy/10 text-recall-easy border-recall-easy/25 hover:bg-recall-easy/15 active:bg-recall-easy/25',
  },
];

export interface SrsRatingBarProps {
  intervalStep: number;
  canRequeue?: boolean;
  isFinalCard?: boolean;
  isReDrill?: boolean;
  sessionKind?: StudySessionKind;
  disabled?: boolean;
  onRate: (rating: ReviewRating) => void;
  showKeyboardHint?: boolean;
}

export function SrsRatingBar({
  intervalStep,
  canRequeue = true,
  isFinalCard = false,
  isReDrill = false,
  sessionKind = 'scheduled',
  disabled = false,
  onRate,
  showKeyboardHint = true,
}: SrsRatingBarProps) {
  const isPracticeBar = isReDrill || sessionKind === 'practice';

  if (isPracticeBar) {
    const practiceButtons: Array<{
      rating: ReviewRating;
      label: string;
      subLabel: string;
      keyHint: string;
      className: string;
    }> = [
      {
        rating: 'again',
        label: 'Again',
        subLabel: canRequeue ? 'This session' : 'Finish card',
        keyHint: '[1]',
        className:
          'bg-recall-again/10 text-recall-again border-recall-again/25 hover:bg-recall-again/15 active:bg-recall-again/25',
      },
      {
        rating: 'good',
        label: 'Got it',
        subLabel: 'No schedule change',
        keyHint: '[2]',
        className:
          'bg-recall-good/10 text-recall-good border-recall-good/30 hover:bg-recall-good/15 active:bg-recall-good/25',
      },
    ];

    return (
      <div className="space-y-2.5 w-full">
        <div
          className="grid grid-cols-2 gap-2.5 w-full"
          data-testid="srs-rating-bar"
          data-mode="practice"
        >
          {practiceButtons.map(({ rating, label, subLabel, keyHint, className }) => (
            <button
              key={rating}
              type="button"
              disabled={disabled}
              onClick={() => onRate(rating)}
              data-testid={`srs-rate-${rating}`}
              className={`flex flex-col items-center justify-center gap-0.5 min-h-[56px] md:min-h-[58px] py-2 md:py-2.5 px-3 rounded-xl border transition-colors cursor-pointer touch-manipulation disabled:opacity-50 ${className}`}
            >
              <span className="text-[13px] sm:text-sm font-bold leading-tight">
                {label}
              </span>
              <span
                className="text-[11px] font-medium opacity-85 leading-tight"
                data-testid={`srs-interval-${rating}`}
              >
                {subLabel}
              </span>
              {showKeyboardHint && (
                <span className="hidden md:inline text-[11px] opacity-65 leading-tight mt-0.5 font-mono">
                  {keyHint}
                </span>
              )}
            </button>
          ))}
        </div>
        {showKeyboardHint && (
          <p className="hidden md:block text-center text-xs text-muted-foreground">
            Rate recall with keys{' '}
            <kbd className="px-1.5 py-0.5 rounded bg-secondary border border-border text-[11px] font-sans text-foreground">
              1
            </kbd>
            –
            <kbd className="px-1.5 py-0.5 rounded bg-secondary border border-border text-[11px] font-sans text-foreground">
              2
            </kbd>
            {' · Schedule unchanged'}
          </p>
        )}
      </div>
    );
  }

  const previews = previewIntervals(intervalStep, { canRequeue });

  return (
    <div className="space-y-2.5 w-full">
      <div
        className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 w-full"
        data-testid="srs-rating-bar"
        data-mode="scheduled"
      >
        {RATING_CONFIG.map(({ rating, label, keyHint, className }) => (
          <button
            key={rating}
            type="button"
            disabled={disabled}
            onClick={() => onRate(rating)}
            data-testid={`srs-rate-${rating}`}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-[56px] md:min-h-[58px] py-2 md:py-2.5 px-2 rounded-xl border transition-colors cursor-pointer touch-manipulation disabled:opacity-50 ${className}`}
          >
            <span className="text-[13px] sm:text-sm font-bold leading-tight">
              {label}
            </span>
            <span
              className="text-[11px] font-medium opacity-85 leading-tight tabular-nums whitespace-nowrap"
              data-testid={`srs-interval-${rating}`}
            >
              {previews[rating]}
            </span>
            {showKeyboardHint && (
              <span className="hidden md:inline text-[11px] opacity-65 leading-tight mt-0.5 font-mono">
                {keyHint}
              </span>
            )}
          </button>
        ))}
      </div>
      {isFinalCard && (
        <p
          data-testid="final-card-redrill-hint"
          className="text-center text-xs text-muted-foreground"
        >
          Final card in queue — skips in-session re-drill to preserve spacing.
        </p>
      )}
      {showKeyboardHint && (
        <p className="hidden md:block text-center text-xs text-muted-foreground">
          Rate recall with keys{' '}
          <kbd className="px-1.5 py-0.5 rounded bg-secondary border border-border text-[11px] font-sans text-foreground">
            1
          </kbd>
          –
          <kbd className="px-1.5 py-0.5 rounded bg-secondary border border-border text-[11px] font-sans text-foreground">
            4
          </kbd>
        </p>
      )}
    </div>
  );
}
