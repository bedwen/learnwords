import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { WordsFilterBar } from '../src/components/words/WordsFilterBar';
import { DataManagement } from '../src/pages/DataManagement';
import { ToastProvider } from '../src/context/ToastContext';
import * as platform from '../src/platform';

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
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('uses plain language on the default Sync tab, renders Direct Wi-Fi Sync first, and keeps technical jargon inside collapsed disclosures', () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <DataManagement />
      </ToastProvider>
    );

    // Direct Wi-Fi Sync renders before Sync via File
    const wifiIdx = html.indexOf('Direct Wi-Fi Sync');
    const fileIdx = html.indexOf('Sync via File (USB / Syncthing)');
    expect(wifiIdx).toBeGreaterThan(-1);
    expect(fileIdx).toBeGreaterThan(wifiIdx);

    // Plain-language headings, labels, and actions
    expect(html).toContain('Sync via File (USB / Syncthing)');
    expect(html).toContain('Export Sync File');
    expect(html).toContain('Merge Sync File');
    expect(html).toContain('Direct Wi-Fi Sync');
    expect(html).toContain('Device Address');
    expect(html).toContain('Pairing Code');
    expect(html).toContain('Sync Now');
    expect(html).toContain('Connect to another device');

    // No http://localhost:3001 default value on desktop
    expect(html).not.toContain('http://localhost:3001');

    // Disclosures exist and are collapsed by default (no open attribute)
    const detailsMatches = html.match(/<details\b[^>]*>/g) ?? [];
    expect(detailsMatches.length).toBeGreaterThanOrEqual(3);
    for (const tag of detailsMatches) {
      expect(tag).not.toMatch(/\bopen\b/);
    }
    expect(html).toContain('Technical details');
    expect(html).toContain('Desktop setup &amp; network details');
    expect(html).toContain('Connect to another device');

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

  it('adapts Direct Wi-Fi Sync for mobile builds by showing the pairing form first and omitting npm run dev:lan', () => {
    vi.spyOn(platform, 'isMobileApp').mockReturnValue(true);

    const html = renderToStaticMarkup(
      <ToastProvider>
        <DataManagement />
      </ToastProvider>
    );

    const wifiIdx = html.indexOf('Direct Wi-Fi Sync');
    const fileIdx = html.indexOf('Sync via File (USB / Syncthing)');
    expect(wifiIdx).toBeGreaterThan(-1);
    expect(fileIdx).toBeGreaterThan(wifiIdx);

    // Client pairing form renders directly (not collapsed behind Connect to another device)
    expect(html).not.toContain('Connect to another device');
    expect(html).not.toContain('Desktop setup &amp; network details');
    expect(html).not.toContain('npm run dev:lan');
    expect(html).not.toContain('http://localhost:3001');

    const visibleWithoutDisclosures = html.replace(/<details\b[^>]*>[\s\S]*?<\/details>/g, '');
    expect(visibleWithoutDisclosures).toContain('Device Address');
    expect(visibleWithoutDisclosures).toContain('Pairing Code');
    expect(visibleWithoutDisclosures).toContain('Sync Now');
    expect(visibleWithoutDisclosures).toContain('Test Connection');
    expect(visibleWithoutDisclosures).toContain('Paste pairing code from your desktop');
  });
});
