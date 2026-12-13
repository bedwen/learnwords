import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, CheckCircle2, GraduationCap } from 'lucide-react';
import { DetailedStats } from '../types';
import { getDetailedStats } from '../api/home';
import { getCached, setCached } from '../api/cache';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from '../components/ui/Card';
import { Progress } from '../components/ui/Progress';

export function Statistics() {
  const navigate = useNavigate();
  const cachedStats = getCached<DetailedStats>('detailed_stats');
  const [stats, setStats] = useState<DetailedStats | null>(cachedStats);
  const [loading, setLoading] = useState(!cachedStats);

  const loadStats = useCallback(() => {
    getDetailedStats()
      .then((data) => {
        setStats(data);
        setCached('detailed_stats', data);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadStats();
    window.addEventListener('learnwords:synced', loadStats);
    return () => window.removeEventListener('learnwords:synced', loadStats);
  }, [loadStats]);

  if (loading && !stats) {
    return (
      <div className="max-w-5xl mx-auto space-y-6 animate-pulse">
        <div className="h-10 w-56 bg-card rounded-lg border border-border" />
        <div className="h-28 bg-card rounded-2xl border border-border" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="h-72 bg-card rounded-2xl border border-border" />
          <div className="h-72 bg-card rounded-2xl border border-border" />
        </div>
      </div>
    );
  }

  if (!stats) {
    return (
      <div className="py-20 text-center text-destructive font-medium">
        Failed to load statistics.
      </div>
    );
  }

  const getRatingBadgeVariant = (rating: string) => {
    switch (rating) {
      case 'again': return 'again';
      case 'hard': return 'hard';
      case 'good': return 'good';
      case 'easy': return 'easy';
      default: return 'secondary';
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 sm:space-y-8">
      {/* Editorial Header */}
      <div className="pb-4 border-b border-border">
        <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-foreground">
          Learning Statistics
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Retention accuracy, proficiency distribution, and review history
        </p>
      </div>

      {/* Unified Editorial Summary Ledger */}
      <Card className="p-5 sm:p-6">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 sm:gap-6 sm:divide-x sm:divide-border">
          <div className="space-y-1">
            <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Total Vocabulary
            </p>
            <p className="text-2xl sm:text-3xl font-semibold text-foreground tabular-nums">
              {stats.totalWords.toLocaleString()}
            </p>
            <p className="text-xs text-muted-foreground">Registered words</p>
          </div>

          <div className="space-y-1 sm:pl-6">
            <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Total Reviews
            </p>
            <p className="text-2xl sm:text-3xl font-semibold text-foreground tabular-nums">
              {stats.totalReviews.toLocaleString()}
            </p>
            <p className="text-xs text-muted-foreground">Completed retrievals</p>
          </div>

          <div className="space-y-1 sm:pl-6">
            <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Review Accuracy
            </p>
            {stats.totalReviews === 0 ? (
              <>
                <p
                  className="text-2xl sm:text-3xl font-semibold text-muted-foreground tabular-nums"
                  aria-label="No reviews yet"
                >
                  —
                </p>
                <p className="text-xs text-muted-foreground">No reviews yet</p>
              </>
            ) : (
              <>
                <p className="text-2xl sm:text-3xl font-semibold text-recall-good tabular-nums">
                  {stats.accuracy}%
                </p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {stats.totalCorrect.toLocaleString()} recalled · {stats.totalWrong.toLocaleString()} recalibrated
                </p>
              </>
            )}
          </div>
        </div>
      </Card>

      {/* Distribution Grids */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* CEFR Level Breakdown */}
        <Card>
          <CardHeader className="pb-4">
            <CardTitle className="font-serif text-lg font-medium">CEFR Level Distribution</CardTitle>
            <CardDescription>Vocabulary across proficiency bands</CardDescription>
          </CardHeader>
          <CardContent className="space-y-1">
            {['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].map((level) => {
              const stat = stats.cefrDistribution.find((d) => d.level === level);
              const count = stat ? stat.count : 0;
              const percentage = stats.totalWords > 0 ? Math.round((count / stats.totalWords) * 100) : 0;

              return (
                <button
                  key={level}
                  type="button"
                  onClick={() => navigate(`/words?level=${level}`)}
                  className="w-full min-h-[44px] md:min-h-0 -mx-2 px-2 py-2 rounded-lg text-left space-y-1.5 hover:bg-secondary/40 transition-colors cursor-pointer touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="flex items-center justify-between text-xs tabular-nums">
                    <div className="flex items-center gap-2.5">
                      <span className="w-6 font-semibold text-foreground">{level}</span>
                      <span className="text-muted-foreground">
                        {count.toLocaleString()} {count === 1 ? 'word' : 'words'}
                      </span>
                    </div>
                    <span className="text-muted-foreground font-medium">{percentage}%</span>
                  </div>
                  <Progress
                    value={percentage}
                    max={100}
                    className="h-1.5 bg-secondary"
                    indicatorClassName="bg-primary"
                  />
                </button>
              );
            })}
          </CardContent>
        </Card>

        {/* Mastery Progression Status */}
        <Card>
          <CardHeader className="pb-4">
            <CardTitle className="font-serif text-lg font-medium">Learning Stages</CardTitle>
            <CardDescription>Distribution across spaced repetition maturity</CardDescription>
          </CardHeader>
          <CardContent className="space-y-1">
            {[
              { label: 'New', val: 0, color: 'bg-muted-foreground/45' },
              { label: 'Learning', val: 1, color: 'bg-recall-hard' },
              { label: 'Familiar', val: 2, color: 'bg-recall-easy' },
              { label: 'Strong', val: 3, color: 'bg-recall-good' },
              { label: 'Mastered', val: 4, color: 'bg-primary' },
            ].map((m) => {
              const stat = stats.masteryDistribution.find((d) => d.mastery === m.val);
              const count = stat ? stat.count : 0;
              const percentage = stats.totalWords > 0 ? Math.round((count / stats.totalWords) * 100) : 0;

              return (
                <button
                  key={m.val}
                  type="button"
                  onClick={() => navigate(`/words?status=${m.label}`)}
                  className="w-full min-h-[44px] md:min-h-0 -mx-2 px-2 py-2 rounded-lg text-left space-y-1.5 hover:bg-secondary/40 transition-colors cursor-pointer touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="flex items-center justify-between text-xs tabular-nums">
                    <div className="flex items-center gap-2.5">
                      <span className="w-16 font-medium text-foreground">{m.label}</span>
                      <span className="text-muted-foreground">
                        {count.toLocaleString()} {count === 1 ? 'word' : 'words'}
                      </span>
                    </div>
                    <span className="text-muted-foreground font-medium">{percentage}%</span>
                  </div>
                  <Progress
                    value={percentage}
                    max={100}
                    className="h-1.5 bg-secondary"
                    indicatorClassName={m.color}
                  />
                </button>
              );
            })}
          </CardContent>
        </Card>
      </div>

      {/* Recent Reviews & Words Needing Attention */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Recent Reviews */}
        <Card>
          <CardHeader className="pb-3 border-b border-border">
            <CardTitle className="font-serif text-lg font-medium">Recent Reviews</CardTitle>
            <CardDescription>Latest recall responses</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y divide-border max-h-80 overflow-y-auto overscroll-contain">
              {stats.recentReviews.length === 0 ? (
                <p className="p-8 text-center text-xs text-muted-foreground">
                  No review activity recorded yet.
                </p>
              ) : (
                stats.recentReviews.map((r, i) => (
                  <div key={i} className="px-5 py-2.5 flex items-center justify-between gap-3 hover:bg-secondary/35 transition-colors">
                    <div className="flex items-baseline gap-2.5 min-w-0">
                      <span className="font-serif font-medium text-base text-foreground truncate select-text cursor-text">
                        {r.word}
                      </span>
                      <span className="text-[11px] font-medium text-muted-foreground shrink-0">
                        {r.level}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Badge
                        variant={getRatingBadgeVariant(r.rating) as any}
                        className="capitalize text-[11px] font-semibold px-2.5 py-0.5 shrink-0"
                      >
                        {r.rating}
                      </Badge>
                      <button
                        type="button"
                        onClick={() => navigate(`/words?search=${encodeURIComponent(r.word)}`)}
                        aria-label={`View ${r.word} in Words`}
                        title={`View ${r.word} in Words`}
                        className="inline-flex items-center justify-center h-11 w-11 md:h-8 md:w-8 -mr-2 md:mr-0 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary/70 transition-colors shrink-0 cursor-pointer touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        {/* Difficult Words */}
        <Card>
          <CardHeader className="pb-3 border-b border-border flex flex-row items-start justify-between gap-3 space-y-0">
            <div className="space-y-1.5 min-w-0">
              <CardTitle className="font-serif text-lg font-medium">Words Needing Practice</CardTitle>
              <CardDescription>Vocabulary currently needing extra retrieval</CardDescription>
            </div>
            {stats.difficultWords.length > 0 && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                className="shrink-0 gap-1.5"
                onClick={() => navigate('/study?focus=difficult')}
                data-testid="btn-practice-difficult"
              >
                <GraduationCap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Practice Difficult</span>
              </Button>
            )}
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y divide-border max-h-80 overflow-y-auto overscroll-contain">
              {stats.totalReviews === 0 ? (
                <div className="p-8 text-center space-y-1.5">
                  <p className="text-sm font-medium text-muted-foreground">No review history yet</p>
                  <p className="text-xs text-muted-foreground">
                    Words that need extra retrieval will appear here once you start reviewing.
                  </p>
                </div>
              ) : stats.difficultWords.length === 0 ? (
                <div className="p-8 text-center space-y-1.5">
                  <CheckCircle2 className="h-5 w-5 text-recall-good mx-auto" />
                  <p className="text-sm font-medium text-foreground">All steady</p>
                  <p className="text-xs text-muted-foreground">No recurring recall difficulties detected.</p>
                </div>
              ) : (
                stats.difficultWords.map((w) => (
                  <div key={w.id} className="px-5 py-2.5 flex items-center justify-between gap-3 hover:bg-secondary/35 transition-colors">
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-serif font-medium text-base text-foreground truncate select-text cursor-text">
                        {w.word}
                      </p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        <span className="text-recall-again font-medium">
                          {w.learning_state.wrong_count} again
                        </span>
                        {' · '}
                        {w.learning_state.correct_count} recalled
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-xs font-medium text-muted-foreground shrink-0">
                        {w.level}
                      </span>
                      <button
                        type="button"
                        onClick={() => navigate(`/words?search=${encodeURIComponent(w.word)}`)}
                        aria-label={`View ${w.word} in Words`}
                        title={`View ${w.word} in Words`}
                        className="inline-flex items-center justify-center h-11 w-11 md:h-8 md:w-8 -mr-2 md:mr-0 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary/70 transition-colors shrink-0 cursor-pointer touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
