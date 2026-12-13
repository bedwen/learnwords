import {
  CheckCircle2,
  BookOpen,
  RotateCw,
  Languages,
  Home,
  Plus,
  Upload,
  BarChart3,
} from 'lucide-react';
import { StudyMode } from '../../types';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';

export interface StudyEmptyStateProps {
  mode: StudyMode;
  folderName?: string;
  isFolderFiltered?: boolean;
  isEmptyDeck?: boolean;
  isDifficultFocus?: boolean;
  description?: string;
  onPracticeAll?: () => void;
  practiceAllLabel?: string;
  onToggleMode?: () => void;
  onClearFocus?: () => void;
  onNavigateWords?: () => void;
  onNavigateData?: () => void;
  onNavigateStatistics?: () => void;
  onNavigateHome?: () => void;
}

export function StudyEmptyState({
  mode,
  folderName,
  isFolderFiltered = false,
  isEmptyDeck = false,
  isDifficultFocus = false,
  description,
  onPracticeAll,
  practiceAllLabel,
  onToggleMode,
  onClearFocus,
  onNavigateWords,
  onNavigateData,
  onNavigateStatistics,
  onNavigateHome,
}: StudyEmptyStateProps) {
  if (isEmptyDeck) {
    const resolvedEmptyDescription =
      description ??
      (isFolderFiltered && folderName
        ? `There are no words in "${folderName}" yet. Add vocabulary or import a list to begin studying.`
        : 'Add your first words or import an existing list to begin spaced retrieval practice.');

    const hasAddWords = typeof onNavigateWords === 'function';
    const hasImportData = typeof onNavigateData === 'function';
    const hasPrimaryPair = hasAddWords && hasImportData;
    const hasHomeLink = typeof onNavigateHome === 'function';

    return (
      <div className="flex-1 py-12 sm:py-20 px-4 flex flex-col items-center justify-center text-center max-w-[540px] mx-auto w-full">
        <Card
          className="w-full p-7 sm:p-9 space-y-6 rounded-2xl border-border bg-card"
          data-testid="study-empty-state"
        >
          <div className="space-y-3">
            <div className="mx-auto w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center">
              <BookOpen className="h-6 w-6" />
            </div>

            <div className="space-y-1.5">
              <h2 className="font-serif text-2xl sm:text-[28px] leading-tight font-medium tracking-tight text-foreground">
                No words to study yet
              </h2>
              <p className="text-sm text-muted-foreground leading-relaxed">
                {resolvedEmptyDescription}
              </p>
            </div>
          </div>

          {(hasAddWords || hasImportData || hasHomeLink) && (
            <div className="pt-1">
              {(hasAddWords || hasImportData) && (
                <div
                  className={
                    hasPrimaryPair
                      ? 'grid grid-cols-1 sm:grid-cols-2 gap-3'
                      : 'flex items-center justify-center'
                  }
                >
                  {hasAddWords && (
                    <Button
                      variant="primary"
                      className="w-full min-h-[48px] sm:min-h-[42px] gap-2"
                      onClick={onNavigateWords}
                      data-testid="btn-empty-add-word"
                    >
                      <Plus className="h-4 w-4 shrink-0" />
                      <span>{isFolderFiltered ? 'Add Words' : 'Add First Word'}</span>
                    </Button>
                  )}

                  {hasImportData && (
                    <Button
                      variant={hasAddWords ? 'secondary' : 'primary'}
                      className="w-full min-h-[48px] sm:min-h-[42px] gap-2"
                      onClick={onNavigateData}
                      data-testid="btn-empty-import-data"
                    >
                      <Upload className="h-4 w-4 shrink-0" />
                      <span>Import Data</span>
                    </Button>
                  )}
                </div>
              )}

              {hasHomeLink && (
                <>
                  {(hasAddWords || hasImportData) && (
                    <div className="my-5 border-t border-border" />
                  )}
                  <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs font-medium text-muted-foreground">
                    <button
                      type="button"
                      onClick={onNavigateHome}
                      data-testid="btn-empty-home"
                      className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-0 px-2 py-1 rounded-lg hover:text-foreground transition-colors cursor-pointer touch-manipulation"
                    >
                      <Home className="h-3.5 w-3.5 shrink-0" />
                      <span>Home</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </Card>
      </div>
    );
  }

  if (isDifficultFocus) {
    const hasClearFocus = typeof onClearFocus === 'function';
    const hasStats = typeof onNavigateStatistics === 'function';
    const hasPrimaryPair = hasClearFocus && hasStats;
    const hasUtilityLinks =
      typeof onNavigateWords === 'function' || typeof onNavigateHome === 'function';

    return (
      <div className="flex-1 py-12 sm:py-20 px-4 flex flex-col items-center justify-center text-center max-w-[540px] mx-auto w-full">
        <Card
          className="w-full p-7 sm:p-9 space-y-6 rounded-2xl border-border bg-card"
          data-testid="study-empty-state"
        >
          <div className="space-y-3">
            <div className="mx-auto w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center">
              <CheckCircle2 className="h-6 w-6" />
            </div>

            <div className="space-y-1.5">
              <h2 className="font-serif text-2xl sm:text-[28px] leading-tight font-medium tracking-tight text-foreground">
                No difficult words right now
              </h2>
              <p className="text-sm text-muted-foreground leading-relaxed">
                {description ?? 'No vocabulary currently meets the difficulty criteria.'}
              </p>
            </div>
          </div>

          {(hasClearFocus || hasStats || hasUtilityLinks) && (
            <div className="pt-1">
              {(hasClearFocus || hasStats) && (
                <div
                  className={
                    hasPrimaryPair
                      ? 'grid grid-cols-1 sm:grid-cols-2 gap-3'
                      : 'flex items-center justify-center'
                  }
                >
                  {hasClearFocus && (
                    <Button
                      variant="primary"
                      className="w-full min-h-[48px] sm:min-h-[42px] gap-2"
                      onClick={onClearFocus}
                      data-testid="btn-empty-regular-study"
                    >
                      <BookOpen className="h-4 w-4 shrink-0" />
                      <span>Regular Study</span>
                    </Button>
                  )}
                  {hasStats && (
                    <Button
                      variant={hasClearFocus ? 'secondary' : 'primary'}
                      className="w-full min-h-[48px] sm:min-h-[42px] gap-2"
                      onClick={onNavigateStatistics}
                      data-testid="btn-empty-statistics"
                    >
                      <BarChart3 className="h-4 w-4 shrink-0" />
                      <span>Statistics</span>
                    </Button>
                  )}
                </div>
              )}

              {hasUtilityLinks && (
                <>
                  {(hasClearFocus || hasStats) && (
                    <div className="my-5 border-t border-border" />
                  )}
                  <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs font-medium text-muted-foreground">
                    {typeof onNavigateWords === 'function' && (
                      <button
                        type="button"
                        onClick={onNavigateWords}
                        data-testid="btn-empty-browse-words"
                        className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-0 px-2 py-1 rounded-lg hover:text-foreground transition-colors cursor-pointer touch-manipulation"
                      >
                        <BookOpen className="h-3.5 w-3.5 shrink-0" />
                        <span>Browse Words</span>
                      </button>
                    )}
                    {typeof onNavigateHome === 'function' && (
                      <button
                        type="button"
                        onClick={onNavigateHome}
                        data-testid="btn-empty-home"
                        className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-0 px-2 py-1 rounded-lg hover:text-foreground transition-colors cursor-pointer touch-manipulation"
                      >
                        <Home className="h-3.5 w-3.5 shrink-0" />
                        <span>Home</span>
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </Card>
      </div>
    );
  }

  const isSentences = mode === 'sentences';
  const heading = isSentences ? 'Sentence Practice Complete' : 'Queue Complete';

  const resolvedDescription =
    description ??
    (isSentences
      ? isFolderFiltered && folderName
        ? `No sentence items due in "${folderName}" right now.`
        : 'All scheduled sentences with examples have been reviewed.'
      : isFolderFiltered && folderName
        ? `No more words due in "${folderName}" right now.`
        : 'All scheduled reviews for today are finished.');

  const resolvedPracticeLabel =
    practiceAllLabel ?? (isSentences ? 'Practice All Sentences' : 'Practice All Words');

  const hasPracticeAll = typeof onPracticeAll === 'function';
  const hasToggleMode = typeof onToggleMode === 'function';
  const hasPrimaryPair = hasPracticeAll && hasToggleMode;
  const hasUtilityLinks =
    typeof onNavigateWords === 'function' || typeof onNavigateHome === 'function';

  return (
    <div className="flex-1 py-12 sm:py-20 px-4 flex flex-col items-center justify-center text-center max-w-[540px] mx-auto w-full">
      <Card
        className="w-full p-7 sm:p-9 space-y-6 rounded-2xl border-border bg-card"
        data-testid="study-empty-state"
      >
        <div className="space-y-3">
          <div className="mx-auto w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center">
            <CheckCircle2 className="h-6 w-6" />
          </div>

          <div className="space-y-1.5">
            <h2 className="font-serif text-2xl sm:text-[28px] leading-tight font-medium tracking-tight text-foreground">
              {heading}
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              {resolvedDescription}
            </p>
          </div>
        </div>

        {(hasPracticeAll || hasToggleMode || hasUtilityLinks) && (
          <div className="pt-1">
            {(hasPracticeAll || hasToggleMode) && (
              <div
                className={
                  hasPrimaryPair
                    ? 'grid grid-cols-1 sm:grid-cols-2 gap-3'
                    : 'flex items-center justify-center'
                }
              >
                {hasPracticeAll && (
                  <Button
                    variant="primary"
                    className="w-full min-h-[48px] sm:min-h-[42px] gap-2"
                    onClick={onPracticeAll}
                    data-testid="btn-empty-practice-all"
                  >
                    <RotateCw className="h-4 w-4 shrink-0" />
                    <span>{resolvedPracticeLabel}</span>
                  </Button>
                )}

                {hasToggleMode && (
                  <Button
                    variant={hasPracticeAll ? 'secondary' : 'primary'}
                    className="w-full min-h-[48px] sm:min-h-[42px] gap-2"
                    onClick={onToggleMode}
                    data-testid="btn-empty-toggle-mode"
                  >
                    {isSentences ? (
                      <>
                        <BookOpen className="h-4 w-4 shrink-0" />
                        <span>Word Flashcards</span>
                      </>
                    ) : (
                      <>
                        <Languages className="h-4 w-4 shrink-0" />
                        <span>Sentence Practice</span>
                      </>
                    )}
                  </Button>
                )}
              </div>
            )}

            {hasUtilityLinks && (
              <>
                {(hasPracticeAll || hasToggleMode) && (
                  <div className="my-5 border-t border-border" />
                )}
                <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs font-medium text-muted-foreground">
                  {typeof onNavigateWords === 'function' && (
                    <button
                      type="button"
                      onClick={onNavigateWords}
                      data-testid="btn-empty-browse-words"
                      className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-0 px-2 py-1 rounded-lg hover:text-foreground transition-colors cursor-pointer touch-manipulation"
                    >
                      <BookOpen className="h-3.5 w-3.5 shrink-0" />
                      <span>Browse Words</span>
                    </button>
                  )}
                  {typeof onNavigateHome === 'function' && (
                    <button
                      type="button"
                      onClick={onNavigateHome}
                      data-testid="btn-empty-home"
                      className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-0 px-2 py-1 rounded-lg hover:text-foreground transition-colors cursor-pointer touch-manipulation"
                    >
                      <Home className="h-3.5 w-3.5 shrink-0" />
                      <span>Home</span>
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
