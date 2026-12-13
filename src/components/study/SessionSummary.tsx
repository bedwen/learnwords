import {
  CheckCircle2,
  BookOpen,
  RotateCw,
  Languages,
  ArrowRight,
  Target,
} from 'lucide-react';
import { ReviewRating, StudyMode, SessionReviewItem, WordWithState } from '../../types';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';

export interface SessionSummaryProps {
  reviews: SessionReviewItem[];
  mode: StudyMode;
  folderName: string;
  missedWords?: WordWithState[];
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
  const correctCount = goodCount + easyCount;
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

export function SessionSummary({
  reviews,
  mode,
  folderName,
  missedWords,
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

  const missedList = missedWords ?? [];
  const showDrillMissed =
    needsReviewCount > 0 && missedList.length > 0 && typeof onDrillMissed === 'function';

  const actionButtons = [
    ...(showDrillMissed
      ? [
          <Button
            key="drill-missed"
            variant="primary"
            className="w-full sm:w-auto min-h-[48px] sm:min-h-0 gap-2"
            onClick={() => onDrillMissed?.(missedList)}
            data-testid="btn-drill-missed"
          >
            <Target className="h-4 w-4" />
            <span>Drill Missed ({missedList.length})</span>
          </Button>,
        ]
      : []),
    <Button
      key="practice-all"
      variant={showDrillMissed ? 'outline' : 'primary'}
      className="w-full sm:w-auto min-h-[48px] sm:min-h-0 gap-2"
      onClick={onPracticeAll}
    >
      <RotateCw className="h-4 w-4" />
      <span>
        {mode === 'sentences' ? 'Practice All Sentences' : 'Practice All Words'}
      </span>
    </Button>,
    <Button
      key="toggle-mode"
      variant="outline"
      className="w-full sm:w-auto min-h-[48px] sm:min-h-0 gap-2"
      onClick={onToggleMode}
    >
      {mode === 'sentences' ? (
        <>
          <BookOpen className="h-4 w-4" />
          <span>Switch to Word Flashcards</span>
        </>
      ) : (
        <>
          <Languages className="h-4 w-4" />
          <span>Switch to Sentence Practice</span>
        </>
      )}
    </Button>,
    <Button
      key="navigate-home"
      variant="ghost"
      className="w-full sm:w-auto min-h-[44px] sm:min-h-0 gap-2 text-muted-foreground"
      onClick={onNavigateHome}
    >
      <span>Home</span>
      <ArrowRight className="h-4 w-4" />
    </Button>,
    <Button
      key="navigate-words"
      variant="ghost"
      className="w-full sm:w-auto min-h-[44px] sm:min-h-0 gap-2 text-muted-foreground"
      onClick={onNavigateWords}
    >
      <BookOpen className="h-4 w-4" />
      <span>Browse Words</span>
    </Button>,
  ];

  return (
    <div className="py-10 sm:py-16 flex flex-col items-center justify-center text-center max-w-xl mx-auto w-full px-4">
      <Card className="w-full border-border p-6 sm:p-8 space-y-6 rounded-2xl bg-card">
        {/* Header */}
        <div className="space-y-3">
          <div className="mx-auto w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h2 className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-foreground">
              Session Complete!
            </h2>
            <p className="text-sm text-muted-foreground">
              {mode === 'sentences' ? 'Sentence Practice' : 'Word Flashcards'} ·{' '}
              <span className="font-medium text-foreground">{folderName}</span>
            </p>
          </div>
        </div>

        {/* Calm Editorial Metrics Ledger */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-4 border-y border-border">
          <div className="flex flex-col items-center justify-center space-y-1">
            <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">
              Reviewed
            </span>
            <span className="text-2xl font-semibold text-foreground tabular-nums" data-testid="metric-total">
              {total}
            </span>
          </div>

          <div className="flex flex-col items-center justify-center space-y-1">
            <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">
              Accuracy
            </span>
            <span className="text-2xl font-semibold text-foreground tabular-nums" data-testid="metric-accuracy">
              {accuracy}%
            </span>
          </div>

          <div className="flex flex-col items-center justify-center space-y-1">
            <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">
              Retained
            </span>
            <span className="text-2xl font-semibold text-recall-good tabular-nums" data-testid="metric-retained">
              {correctCount}
            </span>
          </div>

          <div className="flex flex-col items-center justify-center space-y-1">
            <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">
              Needs Review
            </span>
            <span className="text-2xl font-semibold text-recall-again tabular-nums" data-testid="metric-needs-review">
              {needsReviewCount}
            </span>
          </div>
        </div>

        {/* Rating Distribution */}
        <div className="space-y-2.5 text-left">
          <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider block text-center">
            Rating Distribution
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold bg-recall-again/10 text-recall-again border border-recall-again/20 tabular-nums">
              <span>Again</span>
              <span data-testid="count-again">{againCount}</span>
            </div>
            <div className="flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold bg-recall-hard/10 text-recall-hard border border-recall-hard/20 tabular-nums">
              <span>Hard</span>
              <span data-testid="count-hard">{hardCount}</span>
            </div>
            <div className="flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold bg-recall-good/10 text-recall-good border border-recall-good/20 tabular-nums">
              <span>Good</span>
              <span data-testid="count-good">{goodCount}</span>
            </div>
            <div className="flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold bg-recall-easy/10 text-recall-easy border border-recall-easy/20 tabular-nums">
              <span>Easy</span>
              <span data-testid="count-easy">{easyCount}</span>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-col sm:flex-row flex-wrap items-center justify-center gap-2.5 pt-2">
          {actionButtons}
        </div>
      </Card>
    </div>
  );
}
