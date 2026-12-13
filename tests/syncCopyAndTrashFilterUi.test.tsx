import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { WordsFilterBar } from '../src/components/words/WordsFilterBar';
import { DataManagement } from '../src/pages/DataManagement';
import { ToastProvider } from '../src/context/ToastContext';

describe('WordsFilterBar trash status filter toggle', () => {
  it('renders both All Levels and All Statuses selects by default and counts status toward Reset', () => {
    const html = renderToStaticMarkup(
      <WordsFilterBar
        search=""
        onSearchChange={vi.fn()}
        level=""
        onLevelChange={vi.fn()}
        status="Learning"
        onStatusChange={vi.fn()}
      />
    );

    expect(html).toContain('All Levels');
    expect(html).toContain('All Statuses');
    expect(html).toContain('w-1/2 sm:w-40');
    expect(html).toContain('Reset');
  });

  it('omits All Statuses select, expands level select width on mobile, and excludes status from Reset when hideStatusFilter is true', () => {
    const html = renderToStaticMarkup(
      <WordsFilterBar
        search=""
        onSearchChange={vi.fn()}
        level=""
        onLevelChange={vi.fn()}
        status="Learning"
        onStatusChange={vi.fn()}
        hideStatusFilter
      />
    );

    expect(html).toContain('All Levels');
    expect(html).not.toContain('All Statuses');
    expect(html).not.toContain('Mastered');
    expect(html).toContain('w-full sm:w-40');
    expect(html).not.toContain('w-1/2 sm:w-40');
    expect(html).not.toContain('Reset');
  });

  it('still shows Reset when search or level is active while hideStatusFilter is true', () => {
    const html = renderToStaticMarkup(
      <WordsFilterBar
        search=""
        onSearchChange={vi.fn()}
        level="B1"
        onLevelChange={vi.fn()}
        status=""
        onStatusChange={vi.fn()}
        hideStatusFilter
      />
    );

    expect(html).toContain('All Levels');
    expect(html).not.toContain('All Statuses');
    expect(html).toContain('Reset');
  });
});

describe('DataManagement plain-language Sync tab and collapsed technical disclosures', () => {
  it('uses plain language on the default Sync tab and keeps technical jargon inside collapsed disclosures', () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <DataManagement />
      </ToastProvider>
    );

    // Plain-language headings, labels, and actions
    expect(html).toContain('Sync via File (USB / Syncthing)');
    expect(html).toContain('Export Sync File');
    expect(html).toContain('Merge Sync File');
    expect(html).toContain('Direct Wi-Fi Sync');
    expect(html).toContain('Device Address');
    expect(html).toContain('Pairing Code');
    expect(html).toContain('Sync Now');

    // Disclosures exist and are collapsed by default (no open attribute)
    const detailsMatches = html.match(/<details\b[^>]*>/g) ?? [];
    expect(detailsMatches.length).toBeGreaterThanOrEqual(2);
    for (const tag of detailsMatches) {
      expect(tag).not.toMatch(/\bopen\b/);
    }
    expect(html).toContain('Technical details');
    expect(html).toContain('Desktop setup &amp; network details');

    // Strip collapsed <details>...</details> content to verify default visible copy has no developer jargon
    const visibleWithoutDisclosures = html.replace(/<details\b[^>]*>[\s\S]*?<\/details>/g, '');
    const forbiddenDefaultTerms = [
      'pure TypeScript merge engine',
      'Last-Write-Wins',
      'LWW',
      'delta bundle',
      'soft-deletes',
      'peer node',
      'npm run dev:lan',
      'local HTTP without TLS',
      'Peer Server URL',
      'LAN Pairing Token',
      'Sync with Peer',
    ];
    for (const term of forbiddenDefaultTerms) {
      expect(visibleWithoutDisclosures).not.toContain(term);
    }

    // Technical details remain available when the disclosures are opened
    expect(html).toContain('Last-Write-Wins (LWW)');
    expect(html).toContain('soft-deletes');
    expect(html).toContain('npm run dev:lan');
    expect(html).toContain('local HTTP without TLS');
  });
});
