import { useState } from 'react';
import {
  CheckCircle2,
  BookOpen,
  RotateCw,
  Languages,
  Home,
  Target,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
} from 'lucide-react';
import {
  ReviewRating,
  StudyMode,
  StudySessionKind,
  SessionReviewItem,
  WordWithState,
} from '../../types';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';

export const VISIBLE_MISSED_WORDS_LIMIT = 5;

export interface SessionSummaryProps {
  reviews: SessionReviewItem[];
  mode: StudyMode;
  sessionKind?: StudySessionKind;
  folderName: string;
  missedWords?: WordWithState[];
  defaultExpandMissed?: boolean;
  defaultShowMeanings?: boolean;
  onDrillMissed?: (words: WordWithState[]) => void;
  onPracticeAll: () => void;
  onToggleMode: () => void;
  onNavigateHome: () => void;
  onNavigateWords: () => void;
}

export interface SessionMetrics {
  total: number;
  againCount: number;
  hardCount: number;
  goodCount: number;
  easyCount: number;
  correctCount: number;
  needsReviewCount: number;
  accuracy: number;
}

export function calculateSessionMetrics(
  reviews: Array<{ rating: ReviewRating }>
): SessionMetrics {
  const total = reviews.length;
  const againCount = reviews.filter((r) => r.rating === 'again').length;
  const hardCount = reviews.filter((r) => r.rating === 'hard').length;
  const goodCount = reviews.filter((r) => r.rating === 'good').length;
  const easyCount = reviews.filter((r) => r.rating === 'easy').length;
  const correctCount = hardCount + goodCount + easyCount;
  const needsReviewCount = againCount + hardCount;
  const accuracy = total > 0 ? Math.round((correctCount / total) * 100) : 0;

  return {
    total,
    againCount,
    hardCount,
    goodCount,
    easyCount,
    correctCount,
    needsReviewCount,
    accuracy,
  };
}

function getMissedWordRating(
  wordId: string,
  reviews: SessionReviewItem[]
): 'again' | 'hard' | null {
  const missedReview = reviews.find(
    (r) => r.wordId === wordId && (r.rating === 'again' || r.rating === 'hard')
  );
  if (missedReview && (missedReview.rating === 'again' || missedReview.rating === 'hard')) {
    return missedReview.rating;
  }
  return null;
}

interface MissedWordsSectionProps {
  missedWords: WordWithState[];
  reviews: SessionReviewItem[];
  defaultExpanded?: boolean;
  defaultShowMeanings?: boolean;
}

function MissedWordsSection({
  missedWords,
  reviews,
  defaultExpanded = false,
  defaultShowMeanings = false,
}: MissedWordsSectionProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [showMeanings, setShowMeanings] = useState(defaultShowMeanings);

  if (missedWords.length === 0) {
    return null;
  }

  const hasOverflow = missedWords.length > VISIBLE_MISSED_WORDS_LIMIT;
  const visibleWords = expanded
    ? missedWords
    : missedWords.slice(0, VISIBLE_MISSED_WORDS_LIMIT);
  const hiddenCount = missedWords.length - VISIBLE_MISSED_WORDS_LIMIT;

  return (
    <div className="text-left" data-testid="words-to-review-section">
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <h3 className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          Words to review
        </h3>
        <button
          type="button"
          onClick={() => setShowMeanings((prev) => !prev)}
          aria-pressed={showMeanings}
          data-testid="btn-toggle-meanings"
          className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-0 px-2 py-1 -mr-2 sm:mr-0 rounded-lg text-xs font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer touch-manipulation"
        >
          {showMeanings ? (
            <>
              <EyeOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Hide meanings</span>
            </>
          ) : (
            <>
              <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Show meanings</span>
            </>
          )}
        </button>
      </div>

      <ul className="rounded-xl border border-border bg-secondary/40 divide-y divide-border overflow-hidden">
        {visibleWords.map((word) => {
          const rating = getMissedWordRating(word.id, reviews);
          const metaParts = [word.part_of_speech, word.level].filter(Boolean);

          return (
            <li
              key={word.id}
              data-testid={`missed-word-item-${word.id}`}
              className="px-4 py-3 flex items-start justify-between gap-4"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="font-serif font-medium text-base text-foreground select-text">
                    {word.word}
                  </span>
                  {metaParts.length > 0 && (
                    <span className="text-xs italic text-muted-foreground">
                      {metaParts.join(' · ')}
                    </span>
                  )}
                </div>
                {showMeanings && (
                  <p
                    data-testid={`missed-word-meaning-${word.id}`}
                    className="mt-1 text-xs text-muted-foreground leading-relaxed select-text"
                  >
                    {word.meaning}
                  </p>
                )}
              </div>
              {rating && (
                <span
                  data-testid={`missed-word-rating-${word.id}`}
                  className={`text-xs font-medium shrink-0 px-2 py-0.5 rounded ${
                    rating === 'again'
                      ? 'text-recall-again bg-recall-again/10'
                      : 'text-recall-hard bg-recall-hard/10'
                  }`}
                >
                  {rating === 'again' ? 'Again' : 'Hard'}
                </span>
              )}
            </li>
          );
        })}
      </ul>

      {hasOverflow && (
        <div className="mt-2 text-center">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            data-testid="btn-toggle-missed-words"
            className="inline-flex items-center gap-1 min-h-[44px] sm:min-h-0 px-3 py-1.5 rounded-lg text-xs font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer touch-manipulation"
          >
            {expanded ? (
              <>
                <span>Show fewer</span>
                <ChevronUp className="h-3.5 w-3.5" />
              </>
            ) : (
              <>
                <span>Show {hiddenCount} more</span>
                <ChevronDown className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
}

export function SessionSummary({
  reviews,
  mode,
  sessionKind = 'scheduled',
  folderName,
  missedWords,
  defaultExpandMissed = false,
  defaultShowMeanings = false,
  onDrillMissed,
  onPracticeAll,
  onToggleMode,
  onNavigateHome,
  onNavigateWords,
}: SessionSummaryProps) {
  const {
    total,
    againCount,
    hardCount,
    goodCount,
    easyCount,
    correctCount,
    needsReviewCount,
    accuracy,
  } = calculateSessionMetrics(reviews);

  const isPractice = sessionKind === 'practice';
  const missedList = missedWords ?? [];
  const showDrillMissed =
    needsReviewCount > 0 && missedList.length > 0 && typeof onDrillMissed === 'function';

  const needsReviewAccentClass =
    againCount > 0
      ? 'text-recall-again'
      : hardCount > 0
        ? 'text-recall-hard'
        : 'text-foreground';

  const drillMissedLabel =
    againCount > 0 && hardCount > 0
      ? `Review Flagged (${missedList.length})`
      : againCount === 0 && hardCount > 0
        ? `Practice Hard Words (${missedList.length})`
        : `Drill Missed (${missedList.length})`;

  const isSentences = mode === 'sentences';
  const practiceAllLabel = isSentences ? 'Practice All Sentences' : 'Practice All Words';
  const switchModeLabel = isSentences ? 'Word Flashcards' : 'Sentence Practice';

  const ratingSegments = isPractice
    ? [
        { key: 'again', label: 'Again', count: againCount, bgClass: 'bg-recall-again' },
        { key: 'good', label: 'Got it', count: correctCount, bgClass: 'bg-recall-good' },
      ]
    : [
        { key: 'again', label: 'Again', count: againCount, bgClass: 'bg-recall-again' },
        { key: 'hard', label: 'Hard', count: hardCount, bgClass: 'bg-recall-hard' },
        { key: 'good', label: 'Good', count: goodCount, bgClass: 'bg-recall-good' },
        { key: 'easy', label: 'Easy', count: easyCount, bgClass: 'bg-recall-easy' },
      ];

  const barAriaLabel = isPractice
    ? `Practice outcome distribution: Again ${againCount}, Got it ${correctCount}`
    : `Rating distribution: Again ${againCount}, Hard ${hardCount}, Good ${goodCount}, Easy ${easyCount}`;

  return (
    <div className="py-10 sm:py-16 flex flex-col items-center justify-center text-center max-w-[540px] mx-auto w-full px-4">
      <Card className="w-full border-border px-6 py-8 sm:px-8 sm:py-9 space-y-6 rounded-2xl bg-card">
        {/* Header */}
        <div className="space-y-3">
          <div className="mx-auto w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h2 className="font-serif text-2xl sm:text-[28px] leading-tight font-medium tracking-tight text-foreground">
              {isPractice ? 'Practice Complete' : 'Session Complete'}
            </h2>
            <p className="text-sm text-muted-foreground">
              {isSentences ? 'Sentence Practice' : 'Word Flashcards'} ·{' '}
              <span className="font-medium text-foreground">{folderName}</span>
              {isPractice && (
                <>
                  {' · '}
                  <span data-testid="practice-summary-note">No schedule change</span>
                </>
              )}
            </p>
          </div>
        </div>

        {/* Unified Metrics & Segmented Rating Bar */}
        <div className="py-5 border-y border-border">
          <div className="grid grid-cols-3 gap-4 text-center">
            <div className="flex flex-col items-center justify-center">
              <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">
                {isPractice ? 'Practiced' : 'Reviewed'}
              </span>
              <span
                className="mt-1 text-2xl font-semibold text-foreground tabular-nums"
                data-testid="metric-total"
              >
                {total}
              </span>
            </div>

            <div className="flex flex-col items-center justify-center">
              <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">
                Accuracy
              </span>
              <span
                className="mt-1 text-2xl font-semibold text-foreground tabular-nums"
                data-testid="metric-accuracy"
              >
                {accuracy}%
              </span>
            </div>

            <div className="flex flex-col items-center justify-center">
              <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">
                {isPractice ? 'Missed' : 'Needs Review'}
              </span>
              <span
                className={`mt-1 text-2xl font-semibold tabular-nums ${needsReviewAccentClass}`}
                data-testid="metric-needs-review"
              >
                {needsReviewCount}
              </span>
            </div>
          </div>

          <div className="mt-5">
            <div
              role="img"
              aria-label={barAriaLabel}
              data-testid="rating-distribution-bar"
              className="h-2 w-full rounded-full overflow-hidden flex bg-secondary"
            >
              {total > 0 &&
                ratingSegments.map((seg) =>
                  seg.count > 0 ? (
                    <div
                      key={seg.key}
                      className={seg.bgClass}
                      style={{ width: `${(seg.count / total) * 100}%` }}
                      title={`${seg.label}: ${seg.count}`}
                    />
                  ) : null
                )}
            </div>

            {isPractice ? (
              <p className="mt-2.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs tabular-nums">
                <span className="text-recall-again">
                  Again <span data-testid="count-again">{againCount}</span>
                </span>
                <span aria-hidden="true" className="text-border">
                  ·
                </span>
                <span className="text-recall-good">
                  Got it <span data-testid="count-good">{correctCount}</span>
                </span>
              </p>
            ) : (
              <p className="mt-2.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs tabular-nums">
                <span className="text-recall-again">
                  Again <span data-testid="count-again">{againCount}</span>
                </span>
                <span aria-hidden="true" className="text-border">
                  ·
                </span>
                <span className="text-recall-hard">
                  Hard <span data-testid="count-hard">{hardCount}</span>
                </span>
                <span aria-hidden="true" className="text-border">
                  ·
                </span>
                <span className="text-recall-good">
                  Good <span data-testid="count-good">{goodCount}</span>
                </span>
                <span aria-hidden="true" className="text-border">
                  ·
                </span>
                <span className="text-recall-easy">
                  Easy <span data-testid="count-easy">{easyCount}</span>
                </span>
              </p>
            )}
          </div>
        </div>

        {/* Inline Missed Words Reflection */}
        {missedList.length > 0 && (
          <MissedWordsSection
            missedWords={missedList}
            reviews={reviews}
            defaultExpanded={defaultExpandMissed}
            defaultShowMeanings={defaultShowMeanings}
          />
        )}

        {/* Two-Tier Footer Actions */}
        <div className="pt-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {showDrillMissed ? (
              <>
                <Button
                  variant="primary"
                  className="w-full min-h-[48px] sm:min-h-[42px] gap-2"
                  onClick={() => onDrillMissed?.(missedList)}
                  data-testid="btn-drill-missed"
                >
                  <Target className="h-4 w-4 shrink-0" />
                  <span>{drillMissedLabel}</span>
                </Button>
                <Button
                  variant="secondary"
                  className="w-full min-h-[48px] sm:min-h-[42px] gap-2"
                  onClick={onPracticeAll}
                  data-testid="btn-practice-all"
                >
                  <RotateCw className="h-4 w-4 shrink-0" />
                  <span>{practiceAllLabel}</span>
                </Button>
              </>
            ) : (
              <>
                <Button
                  variant="primary"
                  className="w-full min-h-[48px] sm:min-h-[42px] gap-2"
                  onClick={onPracticeAll}
                  data-testid="btn-practice-all"
                >
                  <RotateCw className="h-4 w-4 shrink-0" />
                  <span>{practiceAllLabel}</span>
                </Button>
                <Button
                  variant="secondary"
                  className="w-full min-h-[48px] sm:min-h-[42px] gap-2"
                  onClick={onToggleMode}
                  data-testid="btn-toggle-mode"
                >
                  {isSentences ? (
                    <BookOpen className="h-4 w-4 shrink-0" />
                  ) : (
                    <Languages className="h-4 w-4 shrink-0" />
                  )}
                  <span>{switchModeLabel}</span>
                </Button>
              </>
            )}
          </div>

          <div className="my-5 border-t border-border" />

          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs font-medium text-muted-foreground">
            {showDrillMissed && (
              <button
                type="button"
                onClick={onToggleMode}
                data-testid="btn-toggle-mode"
                className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-0 px-2 py-1 rounded-lg hover:text-foreground transition-colors cursor-pointer touch-manipulation"
              >
                {isSentences ? (
                  <BookOpen className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Languages className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>{switchModeLabel}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onNavigateWords}
              data-testid="btn-navigate-words"
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-0 px-2 py-1 rounded-lg hover:text-foreground transition-colors cursor-pointer touch-manipulation"
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0" />
              <span>Browse Words</span>
            </button>
            <button
              type="button"
              onClick={onNavigateHome}
              data-testid="btn-navigate-home"
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-0 px-2 py-1 rounded-lg hover:text-foreground transition-colors cursor-pointer touch-manipulation"
            >
              <Home className="h-3.5 w-3.5 shrink-0" />
              <span>Home</span>
            </button>
          </div>
        </div>
      </Card>
    </div>
  );
}
