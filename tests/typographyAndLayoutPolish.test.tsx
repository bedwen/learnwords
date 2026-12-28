import { describe, it, expect, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { Home } from '../src/pages/Home';
import { Statistics } from '../src/pages/Statistics';
import {
  AllWordsCard,
  FolderCard,
  UngroupedCard,
  TrashCard,
} from '../src/components/words/FolderCard';
import { setCached, clearCache } from '../src/api/cache';
import { DetailedStats, HomeSummary } from '../src/types';

function makeHomeSummary(): HomeSummary {
  return {
    totalWords: 12,
    dueForReview: 4,
    dueSentences: 0,
    cefrDistribution: [
      { level: 'A1', totalWords: 2, masteredWords: 1 },
      { level: 'A2', totalWords: 2, masteredWords: 1 },
      { level: 'B1', totalWords: 2, masteredWords: 0 },
      { level: 'B2', totalWords: 2, masteredWords: 0 },
      { level: 'C1', totalWords: 2, masteredWords: 0 },
      { level: 'C2', totalWords: 2, masteredWords: 0 },
    ],
    activityDays: [
      { date: '2026-12-12', count: 0, reviews: 0, wordsAdded: 0 },
      { date: '2026-12-13', count: 3, reviews: 3, wordsAdded: 0 },
    ],
    activeDaysLast90: 1,
    totalContributionsLast90: 3,
    currentStreak: 1,
  };
}

function makeDetailedStats(): DetailedStats {
  return {
    totalWords: 12,
    cefrDistribution: [{ level: 'B2', count: 6 }],
    masteryDistribution: [{ mastery: 1, count: 6 }],
    totalReviews: 6,
    totalCorrect: 4,
    totalWrong: 2,
    accuracy: 67,
    difficultWords: [
      {
        id: 'w-1',
        word: 'ephemeral',
        meaning: 'lasting for a very short time',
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
          review_count: 3,
          correct_count: 1,
          wrong_count: 2,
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
  };
}

describe('Typography hierarchy, mobile Home metric alignment, and FolderCard framing', () => {
  beforeEach(() => {
    clearCache();
  });

  it('keeps Lora without tight tracking on Home hero h1 and uses Inter for section headings and single-line mobile rhythm label', () => {
    setCached('home_summary', makeHomeSummary());
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <Home />
      </MemoryRouter>
    );

    const h1Match = html.match(/<h1[^>]*class="([^"]*)"/);
    expect(h1Match?.[1]).toContain('font-serif');
    expect(h1Match?.[1]).not.toContain('tracking-tight');

    const studyRhythmMatch = html.match(/<h2[^>]*id="study-rhythm-heading"[^>]*class="([^"]*)"/);
    expect(studyRhythmMatch?.[1]).toContain('font-sans');
    expect(studyRhythmMatch?.[1]).toContain('font-semibold');
    expect(studyRhythmMatch?.[1]).not.toContain('font-serif');

    expect(html).toContain('font-sans text-base font-semibold text-foreground">CEFR Progression</h2>');
    expect(html).toContain('whitespace-nowrap"><span class="hidden sm:inline">90-Day </span>Rhythm</p>');
  });

  it('uses Inter font-sans font-semibold for Statistics card titles while preserving Lora on h1 and vocabulary words', () => {
    setCached('detailed_stats', makeDetailedStats());
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <Statistics />
      </MemoryRouter>
    );

    const h1Match = html.match(/<h1[^>]*class="([^"]*)"/);
    expect(h1Match?.[1]).toContain('font-serif');
    expect(h1Match?.[1]).not.toContain('tracking-tight');

    for (const title of [
      'CEFR Level Distribution',
      'Learning Stages',
      'Recent Reviews',
      'Words Needing Practice',
    ]) {
      const titleRegex = new RegExp(`<h3[^>]*class="([^"]*)"[^>]*>${title}</h3>`);
      const match = html.match(titleRegex);
      expect(match?.[1]).toContain('font-sans');
      expect(match?.[1]).toContain('font-semibold');
      expect(match?.[1]).not.toContain('font-serif');
    }

    expect(html).toContain('font-serif font-medium text-base text-foreground truncate select-text cursor-text">ephemeral');
  });

  it('uses Inter font-semibold headings and inset rounded-full accent strips on all FolderCard variants', () => {
    const noop = () => {};
    const html = renderToStaticMarkup(
      <div>
        <AllWordsCard count={10} onClick={noop} />
        <FolderCard
          folder={{
            id: 'f-1',
            name: 'Academic',
            color: '#244238',
            created_at: '2026-12-01T00:00:00.000Z',
            wordCount: 4,
          }}
          onClick={noop}
          onEdit={noop}
          onDelete={noop}
        />
        <UngroupedCard count={6} onClick={noop} />
        <TrashCard count={2} onClick={noop} />
      </div>
    );

    expect(html).not.toContain('font-serif');
    expect(html).not.toContain('left-0 top-3.5 bottom-3.5');
    expect(html.match(/left-1\.5 top-4 bottom-4 w-1 rounded-full/g)?.length).toBe(4);
    expect(html.match(/<h3 class="font-sans text-base font-semibold/g)?.length).toBe(4);
  });
});
