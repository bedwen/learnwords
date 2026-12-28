import { useCallback, useEffect, useMemo, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  GraduationCap,
  BookOpen,
  ArrowRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  PenLine,
  Plus,
  Upload,
} from 'lucide-react';
import { ActivityDay, HomeSummary } from '../types';
import { getHomeSummary } from '../api/home';
import { getCached, setCached } from '../api/cache';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Progress } from '../components/ui/Progress';

export function Home() {
  const navigate = useNavigate();
  const cachedSummary = getCached<HomeSummary>('home_summary') ?? getCached<HomeSummary>('dashboard_summary');
  const [summary, setSummary] = useState<HomeSummary | null>(cachedSummary);
  const [loading, setLoading] = useState(!cachedSummary);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const loadHomeData = useCallback(() => {
    getHomeSummary()
      .then((data) => {
        setSummary(data);
        setCached('home_summary', data);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadHomeData();
    window.addEventListener('learnwords:synced', loadHomeData);
    return () => window.removeEventListener('learnwords:synced', loadHomeData);
  }, [loadHomeData]);

  const { allDays, weeks, monthLabels } = useMemo(() => {
    if (!summary) return { allDays: [] as ActivityDay[], weeks: [], monthLabels: [] };
    const days: ActivityDay[] = summary.activityDays ?? summary.reviewActivity ?? [];
    const weekList: ActivityDay[][] = [];
    for (let i = 0; i < days.length; i += 7) {
      weekList.push(days.slice(i, i + 7));
    }

    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const labels: { colIndex: number; label: string }[] = [];
    let lastLabeledMonth = -1;

    weekList.forEach((week, colIndex) => {
      for (const day of week) {
        if (day && day.date) {
          const [, mStr, dStr] = day.date.split('-');
          const m = parseInt(mStr, 10);
          const d = parseInt(dStr, 10);
          const monthIdx = m - 1;
          if (monthIdx !== lastLabeledMonth) {
            if (d <= 7 || (colIndex === 0 && d <= 14)) {
              labels.push({ colIndex, label: MONTHS[monthIdx] });
              lastLabeledMonth = monthIdx;
              break;
            }
          }
        }
      }
    });

    return { allDays: days, weeks: weekList, monthLabels: labels };
  }, [summary]);

  const selectedIndex = useMemo(
    () => (selectedDate ? allDays.findIndex((d) => d.date === selectedDate) : -1),
    [allDays, selectedDate]
  );

  const selectedDay = useMemo(
    () => (selectedIndex >= 0 ? allDays[selectedIndex] : null),
    [allDays, selectedIndex]
  );

  const activeDay = useMemo(
    () => selectedDay ?? (allDays.length > 0 ? allDays[allDays.length - 1] : null),
    [allDays, selectedDay]
  );

  const activeDayId = activeDay?.date ? `heatmap-day-${activeDay.date}` : undefined;
  const canGoPrevious = allDays.length > 0 && (selectedIndex === -1 || selectedIndex > 0);
  const canGoNext = allDays.length > 0 && selectedIndex !== -1 && selectedIndex < allDays.length - 1;

  const selectDayAtIndex = useCallback(
    (nextIndex: number) => {
      if (allDays.length === 0) return;
      const clamped = Math.max(0, Math.min(allDays.length - 1, nextIndex));
      const targetDay = allDays[clamped];
      if (targetDay?.date) {
        setSelectedDate(targetDay.date);
      }
    },
    [allDays]
  );

  const handlePreviousDay = useCallback(() => {
    if (allDays.length === 0) return;
    if (selectedIndex === -1) {
      selectDayAtIndex(allDays.length - 1);
      return;
    }
    selectDayAtIndex(selectedIndex - 1);
  }, [allDays.length, selectDayAtIndex, selectedIndex]);

  const handleNextDay = useCallback(() => {
    if (allDays.length === 0 || selectedIndex === -1) return;
    selectDayAtIndex(selectedIndex + 1);
  }, [allDays.length, selectDayAtIndex, selectedIndex]);

  const handleGridFocus = useCallback(() => {
    if (!selectedDate && allDays.length > 0) {
      selectDayAtIndex(allDays.length - 1);
    }
  }, [allDays.length, selectDayAtIndex, selectedDate]);

  const handleGridClick = useCallback((event: MouseEvent<HTMLDivElement>) => {
    const cell = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-date]');
    const date = cell?.dataset.date;
    if (date) {
      setSelectedDate(date);
    }
  }, []);

  const handleGridKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (allDays.length === 0) return;
      const currentIndex = selectedIndex === -1 ? allDays.length - 1 : selectedIndex;

      switch (event.key) {
        case 'ArrowUp':
          event.preventDefault();
          selectDayAtIndex(currentIndex - 1);
          break;
        case 'ArrowDown':
          event.preventDefault();
          selectDayAtIndex(currentIndex + 1);
          break;
        case 'ArrowLeft':
          event.preventDefault();
          selectDayAtIndex(currentIndex - 7);
          break;
        case 'ArrowRight':
          event.preventDefault();
          selectDayAtIndex(currentIndex + 7);
          break;
        case 'Home':
          event.preventDefault();
          selectDayAtIndex(0);
          break;
        case 'End':
          event.preventDefault();
          selectDayAtIndex(allDays.length - 1);
          break;
        case 'Escape':
          event.preventDefault();
          setSelectedDate(null);
          break;
        default:
          break;
      }
    },
    [allDays.length, selectDayAtIndex, selectedIndex]
  );

  if (loading && !summary) {
    return (
      <div className="max-w-5xl mx-auto space-y-6 animate-pulse">
        <div className="h-56 rounded-2xl bg-card border border-border" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 h-56 rounded-2xl bg-card border border-border" />
          <div className="lg:col-span-5 h-56 rounded-2xl bg-card border border-border" />
        </div>
      </div>
    );
  }

  if (!summary) {
    return (
      <div className="py-20 text-center">
        <p className="text-destructive font-medium">Failed to load home data.</p>
        <Button variant="outline" className="mt-4" onClick={() => window.location.reload()}>
          Retry
        </Button>
      </div>
    );
  }

  const isEmptyDeck = summary.totalWords === 0;
  const totalMastered = summary.cefrDistribution.reduce((acc, curr) => acc + curr.masteredWords, 0);
  const masteryRate = summary.totalWords > 0 ? Math.round((totalMastered / summary.totalWords) * 100) : 0;
  const activeDaysCount = summary.activeDaysLast90 ?? summary.activeDaysLastYear ?? summary.activeDaysLast60 ?? 0;
  const totalActivitiesCount = summary.totalContributionsLast90 ?? summary.totalContributionsLastYear ?? summary.totalReviewsLast60 ?? 0;
  const dueWords = summary.dueForReview;
  const dueSentences = summary.dueSentences ?? 0;
  const hasSplitCounts =
    typeof summary.dueReviewCount === 'number' && typeof summary.newWordCount === 'number';
  const dueReviewCount = summary.dueReviewCount ?? dueWords;
  const totalNewWords = summary.newWordCount ?? 0;
  const newWordsInSession = hasSplitCounts ? Math.max(0, dueWords - dueReviewCount) : 0;
  const waitingNewWords = hasSplitCounts ? Math.max(0, totalNewWords - newWordsInSession) : 0;

  const getHeatmapColor = (count: number) => {
    if (count === 0) {
      return 'bg-secondary/75 border border-border/60';
    }
    if (count <= 2) {
      return 'bg-primary/20';
    }
    if (count <= 5) {
      return 'bg-primary/45';
    }
    if (count <= 10) {
      return 'bg-primary/70';
    }
    return 'bg-primary';
  };

  const formatDate = (dateStr: string) => {
    if (!dateStr) return '';
    try {
      const [year, month, day] = dateStr.split('-').map(Number);
      const d = new Date(year, month - 1, day);
      return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    } catch {
      return dateStr;
    }
  };

  const getTooltipText = (day: ActivityDay) => {
    if (!day.date) return 'No activity';
    const formatted = formatDate(day.date);
    const activityWord = day.count === 1 ? 'activity' : 'activities';
    const reviewWord = day.reviews === 1 ? 'review' : 'reviews';
    const wordWord = day.wordsAdded === 1 ? 'word' : 'words';
    return `${day.count} ${activityWord} on ${formatted} (${day.reviews} ${reviewWord}, ${day.wordsAdded} ${wordWord} added)`;
  };

  const formatSelectedDayBreakdown = (day: ActivityDay) => {
    const formatted = formatDate(day.date);
    const activityWord = day.count === 1 ? 'activity' : 'activities';
    const reviewWord = day.reviews === 1 ? 'review' : 'reviews';
    const wordWord = day.wordsAdded === 1 ? 'word' : 'words';
    return `${formatted} · ${day.count} ${activityWord} (${day.reviews} ${reviewWord}, ${day.wordsAdded} ${wordWord} added)`;
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 sm:space-y-8">
      {/* Primary Study Readiness Desk */}
      <Card className="p-6 sm:p-8 lg:p-10">
        <div className="flex flex-col gap-6">
          {/* Quiet Eyebrow & Optional Honest Consistency Signal */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="uppercase tracking-[0.14em] font-medium">
              Today&apos;s Study Desk
            </span>
            {summary.currentStreak && summary.currentStreak > 0 ? (
              <span className="tabular-nums">
                Active {summary.currentStreak} consecutive {summary.currentStreak === 1 ? 'day' : 'days'}
              </span>
            ) : null}
          </div>

          {/* Editorial Headline & Primary Action */}
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6">
            <div className="space-y-2.5 max-w-xl">
              <h1 className="font-serif text-3xl sm:text-4xl font-medium text-foreground leading-[1.15] tabular-nums">
                {isEmptyDeck ? (
                  'Start building your vocabulary'
                ) : dueWords > 0 ? (
                  <>
                    {dueWords.toLocaleString()}{' '}
                    {dueWords === 1 ? 'word' : 'words'} ready for review
                  </>
                ) : dueSentences > 0 ? (
                  <>
                    {dueSentences.toLocaleString()}{' '}
                    {dueSentences === 1 ? 'sentence' : 'sentences'} ready for practice
                  </>
                ) : (
                  'Your review queue is clear'
                )}
              </h1>
              {hasSplitCounts && (dueReviewCount > 0 || totalNewWords > 0) && (
                <p
                  className="text-xs sm:text-sm font-medium text-muted-foreground tabular-nums"
                  data-testid="home-queue-breakdown"
                >
                  {dueReviewCount.toLocaleString()} due {dueReviewCount === 1 ? 'review' : 'reviews'}
                  {newWordsInSession > 0 ? (
                    <>
                      {' · '}
                      {newWordsInSession.toLocaleString()} new in this session
                      {waitingNewWords > 0 && (
                        <>
                          {' · '}
                          {waitingNewWords.toLocaleString()} waiting in library
                        </>
                      )}
                    </>
                  ) : waitingNewWords > 0 ? (
                    <>
                      {' · '}
                      {waitingNewWords.toLocaleString()} unstudied{' '}
                      {waitingNewWords === 1 ? 'word' : 'words'} waiting in library
                    </>
                  ) : null}
                </p>
              )}
              <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
                {isEmptyDeck
                  ? 'Add your first words or import an existing list to begin spaced retrieval practice.'
                  : dueWords > 0 && dueSentences > 0
                    ? `${dueSentences.toLocaleString()} ${dueSentences === 1 ? 'sentence' : 'sentences'} also ready for practice · Spaced retrieval strengthens memory most right before a word fades.`
                    : dueWords > 0
                      ? 'Spaced retrieval strengthens memory most right before a word fades.'
                      : dueSentences > 0
                        ? 'Word reviews are caught up. Practice vocabulary in context with scheduled sentences.'
                        : 'All scheduled words are up to date. Revisit any collection or add new vocabulary when ready.'}
              </p>
            </div>

            {isEmptyDeck ? (
              <div className="flex flex-col sm:flex-row gap-3 shrink-0">
                <Button
                  size="lg"
                  className="w-full sm:w-auto min-h-[48px] sm:min-w-[170px] gap-2"
                  onClick={() => navigate('/words')}
                >
                  <Plus className="h-4 w-4" />
                  <span>Add First Word</span>
                </Button>
                <Button
                  variant="outline"
                  size="lg"
                  className="w-full sm:w-auto min-h-[48px] gap-2"
                  onClick={() => navigate('/data')}
                >
                  <Upload className="h-4 w-4" />
                  <span>Import Data</span>
                </Button>
              </div>
            ) : dueWords > 0 && dueSentences > 0 ? (
              <div className="flex flex-col lg:items-end gap-2 shrink-0">
                <div className="flex flex-col sm:flex-row gap-3">
                  <Button
                    size="lg"
                    className="w-full sm:w-auto min-h-[48px] sm:min-w-[160px] gap-2"
                    onClick={() => navigate('/study')}
                  >
                    <GraduationCap className="h-4 w-4" />
                    <span>Start Review</span>
                  </Button>
                  <Button
                    variant="outline"
                    size="lg"
                    className="w-full sm:w-auto min-h-[48px] gap-2"
                    onClick={() => navigate('/study?mode=sentences')}
                  >
                    <PenLine className="h-4 w-4" />
                    <span>Sentence Practice</span>
                  </Button>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/words')}
                  className="inline-flex items-center justify-center lg:justify-end min-h-[44px] md:min-h-0 px-1 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer touch-manipulation"
                >
                  Manage Words
                </button>
              </div>
            ) : dueWords === 0 && dueSentences > 0 ? (
              <div className="flex flex-col sm:flex-row gap-3 shrink-0">
                <Button
                  size="lg"
                  className="w-full sm:w-auto min-h-[48px] sm:min-w-[180px] gap-2"
                  onClick={() => navigate('/study?mode=sentences')}
                >
                  <PenLine className="h-4 w-4" />
                  <span>Sentence Practice</span>
                </Button>
                <Button
                  variant="outline"
                  size="lg"
                  className="w-full sm:w-auto min-h-[48px] gap-2"
                  onClick={() => navigate('/words')}
                >
                  <BookOpen className="h-4 w-4" />
                  <span>Manage Words</span>
                </Button>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row gap-3 shrink-0">
                <Button
                  size="lg"
                  className="w-full sm:w-auto min-h-[48px] sm:min-w-[180px] gap-2"
                  onClick={() => navigate('/study')}
                >
                  <GraduationCap className="h-4 w-4" />
                  <span>{dueWords > 0 ? 'Start Review' : 'Practice Vocabulary'}</span>
                </Button>
                <Button
                  variant="outline"
                  size="lg"
                  className="w-full sm:w-auto min-h-[48px] gap-2"
                  onClick={() => navigate('/words')}
                >
                  <BookOpen className="h-4 w-4" />
                  <span>Manage Words</span>
                </Button>
              </div>
            )}
          </div>

          {/* Inline Editorial Ledger (Replaces 4-Card SaaS KPI Ribbon) */}
          <div className="grid grid-cols-3 gap-3 sm:gap-8 pt-6 border-t border-border">
            <div className="space-y-1 min-w-0">
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium whitespace-nowrap">
                Dictionary
              </p>
              <p className="text-xl sm:text-2xl font-semibold text-foreground tabular-nums">
                {summary.totalWords.toLocaleString()}
              </p>
              <p className="text-xs text-muted-foreground hidden sm:block">
                {isEmptyDeck ? 'No words yet' : 'Total registered words'}
              </p>
            </div>

            <div className="space-y-1 min-w-0 border-l border-border pl-3 sm:pl-8">
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium whitespace-nowrap">
                Mastered
              </p>
              {isEmptyDeck ? (
                <p
                  className="text-xl sm:text-2xl font-semibold text-muted-foreground tabular-nums"
                  aria-label="Not yet measured"
                >
                  —
                </p>
              ) : (
                <div className="flex items-baseline gap-2">
                  <p className="text-xl sm:text-2xl font-semibold text-foreground tabular-nums">
                    {totalMastered.toLocaleString()}
                  </p>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {masteryRate}%
                  </span>
                </div>
              )}
              <p className="text-xs text-muted-foreground hidden sm:block">
                {isEmptyDeck ? 'Builds after reviews' : 'Long-term retention'}
              </p>
            </div>

            <div className="space-y-1 min-w-0 border-l border-border pl-3 sm:pl-8">
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium whitespace-nowrap">
                <span className="hidden sm:inline">90-Day </span>Rhythm
              </p>
              <p className="text-xl sm:text-2xl font-semibold text-foreground tabular-nums">
                {activeDaysCount}
                <span className="text-sm font-normal text-muted-foreground">/90</span>
              </p>
              <p className="text-xs text-muted-foreground hidden sm:block">
                Active study days
              </p>
            </div>
          </div>
        </div>
      </Card>

      {/* Secondary Editorial Grid: Activity Rhythm & CEFR Proficiency Ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* 90-Day Study Activity */}
        <Card className="lg:col-span-7 p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-border">
            <div className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-primary" />
              <h2 id="study-rhythm-heading" className="font-sans text-base font-semibold text-foreground">
                Study Rhythm
              </h2>
              <span className="text-xs text-muted-foreground">Past 90 days</span>
            </div>
            <span className="text-xs text-muted-foreground tabular-nums">
              <strong className="font-medium text-foreground">{totalActivitiesCount.toLocaleString()}</strong>{' '}
              {totalActivitiesCount === 1 ? 'activity' : 'activities'}
            </span>
          </div>

          {/* Heatmap Grid */}
          <div className="overflow-x-auto pb-1">
            <div className="inline-flex gap-2 items-start">
              {/* Weekday Labels */}
              <div className="flex flex-col shrink-0 select-none pr-1">
                <div className="h-4 mb-1" />
                <div className="flex flex-col gap-[3px]">
                  <div className="h-3 sm:h-3.5" />
                  <div className="h-3 sm:h-3.5 text-[10px] text-muted-foreground leading-none flex items-center justify-end">Mon</div>
                  <div className="h-3 sm:h-3.5" />
                  <div className="h-3 sm:h-3.5 text-[10px] text-muted-foreground leading-none flex items-center justify-end">Wed</div>
                  <div className="h-3 sm:h-3.5" />
                  <div className="h-3 sm:h-3.5 text-[10px] text-muted-foreground leading-none flex items-center justify-end">Fri</div>
                  <div className="h-3 sm:h-3.5" />
                </div>
              </div>

              {/* Calendar Columns */}
              <div className="flex flex-col">
                <div className="flex gap-[3px] mb-1">
                  {weeks.map((_, colIdx) => {
                    const labelObj = monthLabels.find((l) => l.colIndex === colIdx);
                    return (
                      <div key={colIdx} className="w-3 sm:w-3.5 relative h-4 shrink-0">
                        {labelObj && (
                          <span className="absolute left-0 top-0 text-[10px] text-muted-foreground whitespace-nowrap leading-none select-none">
                            {labelObj.label}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div
                  role="grid"
                  tabIndex={0}
                  aria-labelledby="study-rhythm-heading"
                  aria-activedescendant={activeDayId}
                  onFocus={handleGridFocus}
                  onClick={handleGridClick}
                  onKeyDown={handleGridKeyDown}
                  className="flex gap-[3px] p-1 -m-1 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 focus-visible:ring-offset-card"
                >
                  {weeks.map((week, colIdx) => (
                    <div key={colIdx} role="row" className="flex flex-col gap-[3px] shrink-0">
                      {week.map((day, rowIdx) => {
                        const isSelected = Boolean(day.date && selectedDate === day.date);
                        const label = getTooltipText(day);
                        const cellId = day.date ? `heatmap-day-${day.date}` : `heatmap-cell-${colIdx}-${rowIdx}`;
                        return (
                          <div
                            key={day.date || `${colIdx}-${rowIdx}`}
                            id={cellId}
                            role="gridcell"
                            data-date={day.date || undefined}
                            title={label}
                            aria-label={label}
                            aria-selected={isSelected}
                            className={`w-3 h-3 sm:w-3.5 sm:h-3.5 rounded-[3px] transition-colors cursor-pointer touch-manipulation ${getHeatmapColor(day.count)} ${
                              isSelected ? 'ring-2 ring-primary ring-offset-1 ring-offset-card' : ''
                            }`}
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Quiet Legend & Selected-Day Readout */}
          <div className="space-y-3 pt-3 border-t border-border text-[11px] sm:text-xs text-muted-foreground">
            <div className="min-w-0">
              {selectedDay ? (
                <p className="tabular-nums text-foreground leading-snug">
                  {formatSelectedDayBreakdown(selectedDay)}
                </p>
              ) : (
                <p className="tabular-nums leading-snug">
                  {activeDaysCount} active {activeDaysCount === 1 ? 'day' : 'days'}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Previous day"
                  disabled={!canGoPrevious}
                  onClick={handlePreviousDay}
                  className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-[32px] md:min-w-[32px] rounded-xl md:rounded-lg border border-border bg-card text-foreground hover:bg-secondary/60 disabled:opacity-40 disabled:bg-secondary/40 disabled:cursor-not-allowed transition-colors cursor-pointer touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 focus-visible:ring-offset-card"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Next day"
                  disabled={!canGoNext}
                  onClick={handleNextDay}
                  className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-[32px] md:min-w-[32px] rounded-xl md:rounded-lg border border-border bg-card text-foreground hover:bg-secondary/60 disabled:opacity-40 disabled:bg-secondary/40 disabled:cursor-not-allowed transition-colors cursor-pointer touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 focus-visible:ring-offset-card"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={!selectedDay}
                  onClick={() => setSelectedDate(null)}
                  className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 px-2 rounded-xl md:rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary/50 md:hover:bg-transparent md:underline underline-offset-2 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 focus-visible:ring-offset-card"
                >
                  Clear
                </button>
              </div>
              <div className="flex items-center gap-1.5 shrink-0 text-[11px]">
                <span>Less</span>
                <div className="w-2.5 h-2.5 rounded-[2px] bg-secondary/75 border border-border/60" />
                <div className="w-2.5 h-2.5 rounded-[2px] bg-primary/20" />
                <div className="w-2.5 h-2.5 rounded-[2px] bg-primary/45" />
                <div className="w-2.5 h-2.5 rounded-[2px] bg-primary/70" />
                <div className="w-2.5 h-2.5 rounded-[2px] bg-primary" />
                <span>More</span>
              </div>
            </div>
          </div>
        </Card>

        {/* CEFR Proficiency Ledger */}
        <Card className="lg:col-span-5 p-5 sm:p-6 space-y-4">
          <div className="flex items-baseline justify-between gap-2 pb-3 border-b border-border">
            <h2 className="font-sans text-base font-semibold text-foreground">
              CEFR Progression
            </h2>
            <button
              type="button"
              onClick={() => navigate('/words')}
              className="inline-flex items-center justify-center gap-1 min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 px-2 -mr-2 md:px-0 md:mr-0 text-xs font-medium text-primary hover:underline cursor-pointer touch-manipulation"
            >
              <span>All words</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="divide-y divide-border/70">
            {summary.cefrDistribution.map((stat) => {
              const levelPercentage = stat.totalWords > 0
                ? Math.round((stat.masteredWords / stat.totalWords) * 100)
                : 0;

              return (
                <button
                  key={stat.level}
                  type="button"
                  onClick={() => navigate(`/words?level=${stat.level}`)}
                  className="w-full min-h-[44px] md:min-h-0 py-3 md:first:pt-1 md:last:pb-1 flex items-center gap-4 text-left hover:bg-secondary/40 -mx-2 px-2 rounded-lg transition-colors cursor-pointer touch-manipulation"
                >
                  <span className="w-7 text-xs font-semibold tracking-wide text-foreground shrink-0">
                    {stat.level}
                  </span>

                  <div className="flex-1 min-w-0 space-y-1">
                    <Progress
                      value={levelPercentage}
                      max={100}
                      className="h-1.5 bg-secondary"
                      indicatorClassName="bg-primary"
                    />
                  </div>

                  <div className="flex items-baseline gap-2 shrink-0 tabular-nums text-xs">
                    <span className="font-medium text-foreground">
                      {stat.masteredWords}/{stat.totalWords}
                    </span>
                    <span className="text-muted-foreground w-8 text-right">
                      {levelPercentage}%
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}

export const Dashboard = Home;
export default Home;
