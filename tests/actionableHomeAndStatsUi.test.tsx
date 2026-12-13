import { describe, it, expect, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { Home } from '../src/pages/Home';
import { Statistics } from '../src/pages/Statistics';
import { parseWordsUrlFilters } from '../src/pages/Words';
import { setCached, clearCache } from '../src/api/cache';
import { DetailedStats, HomeSummary } from '../src/types';

function makeHomeSummary(overrides: Partial<HomeSummary> = {}): HomeSummary {
  return {
    totalWords: 8,
    dueForReview: 6,
    dueSentences: 4,
    cefrDistribution: [
      { level: 'A1', totalWords: 0, masteredWords: 0 },
      { level: 'A2', totalWords: 1, masteredWords: 0 },
      { level: 'B1', totalWords: 1, masteredWords: 0 },
      { level: 'B2', totalWords: 3, masteredWords: 0 },
      { level: 'C1', totalWords: 2, masteredWords: 0 },
      { level: 'C2', totalWords: 1, masteredWords: 0 },
    ],
    activityDays: [
      { date: '2026-12-12', count: 0, reviews: 0, wordsAdded: 0 },
      { date: '2026-12-13', count: 10, reviews: 2, wordsAdded: 8 },
    ],
    activeDaysLast90: 1,
    totalContributionsLast90: 10,
    currentStreak: 1,
    ...overrides,
  };
}

function makeDetailedStats(overrides: Partial<DetailedStats> = {}): DetailedStats {
  return {
    totalWords: 8,
    cefrDistribution: [
      { level: 'B2', count: 5 },
      { level: 'C1', count: 3 },
    ],
    masteryDistribution: [
      { mastery: 0, count: 2 },
      { mastery: 1, count: 3 },
      { mastery: 4, count: 3 },
    ],
    totalReviews: 12,
    totalCorrect: 9,
    totalWrong: 3,
    accuracy: 75,
    difficultWords: [
      {
        id: 'w-1',
        word: 'ubiquitous',
        meaning: 'present everywhere',
        level: 'C1',
        created_at: '2026-12-01T00:00:00.000Z',
        updated_at: 1700000000000,
        sync_id: 'sync-w-1',
        deleted_at: null,
        learning_state: {
          id: 'ls-1',
          word_id: 'w-1',
          mastery: 1,
          interval_step: 1,
          next_review: '2026-12-13T00:00:00.000Z',
          review_count: 5,
          correct_count: 1,
          wrong_count: 4,
          consecutive_correct: 0,
        },
      },
    ],
    recentReviews: [
      {
        word: 'ephemeral',
        level: 'C1',
        rating: 'good',
        reviewed_at: '2026-12-13T00:00:00.000Z',
      },
    ],
    ...overrides,
  };
}

describe('Actionable Home and Statistics UI', () => {
  beforeEach(() => {
    clearCache();
  });

  it('shows secondary Sentence Practice button and sentence readiness subline when both words and sentences are due', () => {
    setCached('home_summary', makeHomeSummary({ dueForReview: 6, dueSentences: 4 }));
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <Home />
      </MemoryRouter>
    );

    expect(html).toContain('6 words ready for review');
    expect(html).toContain('4 sentences also ready for practice');
    expect(html).toContain('Start Review');
    expect(html).toContain('Sentence Practice');
    expect(html).toContain('Manage Words');
  });

  it('promotes Sentence Practice as headline and primary action when dueForReview is 0 and dueSentences > 0', () => {
    setCached('home_summary', makeHomeSummary({ dueForReview: 0, dueSentences: 3 }));
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <Home />
      </MemoryRouter>
    );

    expect(html).toContain('3 sentences ready for practice');
    expect(html).not.toContain('Your review queue is clear');
    expect(html).toContain('Sentence Practice');
    expect(html).toContain('Manage Words');
  });

  it('renders a composite Study Rhythm heatmap grid with 44px touch controls and zero 12x12px button cells', () => {
    setCached('home_summary', makeHomeSummary());
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <Home />
      </MemoryRouter>
    );

    expect(html).toContain('role="grid"');
    expect((html.match(/tabIndex="0"/gi) ?? []).length).toBe(1);
    expect(html).toContain('aria-activedescendant="heatmap-day-2026-12-13"');
    expect(html).toContain('role="gridcell"');
    expect(html).toContain('data-date="2026-12-13"');
    expect(html).toContain('10 activities on Dec 13, 2026 (2 reviews, 8 words added)');

    // Zero 12x12px <button> heatmap cells
    expect(html).not.toMatch(/<button[^>]*w-3 h-3/);

    // 44px mobile touch controls for Previous day, Next day, and Clear
    expect(html).toMatch(/<button[^>]*aria-label="Previous day"[^>]*min-h-\[44px\] min-w-\[44px\]/);
    expect(html).toMatch(/<button[^>]*aria-label="Next day"[^>]*min-h-\[44px\] min-w-\[44px\]/);
    expect(html).toMatch(/<button[^>]*min-h-\[44px\] min-w-\[44px\] md:min-h-0 md:min-w-0 px-2[^>]*>Clear<\/button>/);
  });

  it('disables heatmap day steppers and preserves active-days summary when activityDays is empty', () => {
    setCached('home_summary', makeHomeSummary({ activityDays: [], activeDaysLast90: 0 }));
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <Home />
      </MemoryRouter>
    );

    expect(html).toContain('0 active days');
    expect(html).toMatch(/<button[^>]*aria-label="Previous day"[^>]*disabled=""/);
    expect(html).toMatch(/<button[^>]*aria-label="Next day"[^>]*disabled=""/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Clear<\/button>/);
  });

  it('renders interactive drill-through buttons and select-text terms on Statistics', () => {
    setCached('detailed_stats', makeDetailedStats());
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <Statistics />
      </MemoryRouter>
    );

    // CEFR and Learning Stages rows are buttons
    expect(html).toContain('<button type="button"');
    expect(html).toContain('CEFR Level Distribution');
    expect(html).toContain('Learning Stages');

    // Vocabulary terms allow text selection
    expect(html).toContain('select-text cursor-text">ephemeral</span>');
    expect(html).toContain('select-text cursor-text">ubiquitous</p>');

    // Dedicated trailing action buttons exist for Recent Reviews and Words Needing Practice
    expect(html).toContain('aria-label="View ephemeral in Words"');
    expect(html).toContain('aria-label="View ubiquitous in Words"');
  });

  it('parses ?level=, ?status=, and ?search= query parameters for Words', () => {
    expect(parseWordsUrlFilters(new URLSearchParams('level=B2'))).toEqual({
      level: 'B2',
      status: '',
      search: '',
      hasAnyFilter: true,
    });

    expect(parseWordsUrlFilters(new URLSearchParams('status=Learning'))).toEqual({
      level: '',
      status: 'Learning',
      search: '',
      hasAnyFilter: true,
    });

    expect(parseWordsUrlFilters(new URLSearchParams('search=ephemeral'))).toEqual({
      level: '',
      status: '',
      search: 'ephemeral',
      hasAnyFilter: true,
    });

    // Ignores invalid level/status and blank search
    expect(parseWordsUrlFilters(new URLSearchParams('level=Z9&status=Invalid&search=   '))).toEqual({
      level: '',
      status: '',
      search: '',
      hasAnyFilter: false,
    });
  });
});
