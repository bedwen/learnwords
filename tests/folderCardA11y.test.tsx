import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AllWordsCard, FolderCard, UngroupedCard, TrashCard } from '../src/components/words/FolderCard';
import { FolderGrid } from '../src/components/words/FolderGrid';
import { Folder } from '../src/types';

function makeFolder(overrides: Partial<Folder> = {}): Folder {
  return {
    id: 'f-1',
    name: 'Literary & Editorial',
    color: '#244238',
    wordCount: 12,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: 1700000000000,
    sync_id: 'sync-f-1',
    deleted_at: null,
    ...overrides,
  };
}

describe('FolderCard accessibility: native stretched buttons and focus rings', () => {
  it('keeps Card purely presentational without onClick or cursor-pointer on card wrappers', () => {
    const source = fs.readFileSync(
      path.resolve(__dirname, '../src/components/words/FolderCard.tsx'),
      'utf8'
    );

    expect(source).not.toMatch(/<Card[^>]*onClick=/);
    expect(source).not.toMatch(/<Card[^>]*cursor-pointer/);
  });

  it('renders native stretched button inside h3 linked via aria-describedby for AllWordsCard, UngroupedCard, and TrashCard', () => {
    const cards = [
      {
        name: 'All Words',
        countText: '42 words',
        html: renderToStaticMarkup(<AllWordsCard count={42} onClick={vi.fn()} />),
      },
      {
        name: 'Ungrouped',
        countText: '1 word',
        html: renderToStaticMarkup(<UngroupedCard count={1} onClick={vi.fn()} />),
      },
      {
        name: 'Trash Bin',
        countText: '3 deleted words',
        html: renderToStaticMarkup(<TrashCard count={3} onClick={vi.fn()} />),
      },
    ];

    for (const { name, countText, html } of cards) {
      // Card root div has no cursor-pointer and no nested buttons
      const rootDivMatch = html.match(/^<div[^>]*>/);
      expect(rootDivMatch).not.toBeNull();
      expect(rootDivMatch![0]).not.toContain('cursor-pointer');

      // Native button inside h3 with stretched overlay and inset focus ring
      const buttonInsideH3 = html.match(/<h3[^>]*><button([^>]*)>([^<]+)<\/button><\/h3>/);
      expect(buttonInsideH3).not.toBeNull();
      const [, attrs, label] = buttonInsideH3!;
      expect(label).toBe(name);
      expect(attrs).toContain('type="button"');
      expect(attrs).toContain("after:content-[&#x27;&#x27;]");
      expect(attrs).toContain('after:absolute');
      expect(attrs).toContain('after:inset-0');
      expect(attrs).toContain('after:rounded-2xl');
      expect(attrs).toContain('focus-visible:outline-none');
      expect(attrs).toContain('focus-visible:after:ring-2');
      expect(attrs).toContain('focus-visible:after:ring-inset');
      expect(attrs).toContain('focus-visible:after:ring-ring');

      // aria-describedby links button to the word-count paragraph
      const describedByMatch = attrs.match(/aria-describedby="([^"]+)"/);
      expect(describedByMatch).not.toBeNull();
      const countId = describedByMatch![1];
      expect(html).toContain(`<p id="${countId}"`);
      expect(html).toContain(countText);

      // Decorative accent strip and icons are hidden from assistive technology
      expect(html).toContain('aria-hidden="true"');
      expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
    }
  });

  it('renders FolderCard with stretched card button and non-nested z-10 Edit/Delete sibling buttons in natural tab order', () => {
    const folder = makeFolder();
    const html = renderToStaticMarkup(
      <FolderCard folder={folder} onClick={vi.fn()} onEdit={vi.fn()} onDelete={vi.fn()} />
    );

    // Exactly 3 non-nested <button> elements: card button, Edit button, Delete button
    const buttonOpenings = html.match(/<button\b[^>]*>/g) || [];
    const buttonClosings = html.match(/<\/button>/g) || [];
    expect(buttonOpenings).toHaveLength(3);
    expect(buttonClosings).toHaveLength(3);

    // Ensure no button is nested inside another button
    let depth = 0;
    const tokens = html.match(/<\/?button\b[^>]*>/g) || [];
    for (const token of tokens) {
      if (token.startsWith('</')) {
        depth -= 1;
      } else {
        depth += 1;
        expect(depth).toBe(1);
      }
    }
    expect(depth).toBe(0);

    // Card button inside h3 comes before Edit and Delete in DOM / Tab order
    const cardButtonIdx = html.indexOf('Literary &amp; Editorial</button></h3>');
    const editButtonIdx = html.indexOf('aria-label="Edit Literary &amp; Editorial"');
    const deleteButtonIdx = html.indexOf('aria-label="Delete Literary &amp; Editorial"');
    expect(cardButtonIdx).toBeGreaterThan(-1);
    expect(editButtonIdx).toBeGreaterThan(cardButtonIdx);
    expect(deleteButtonIdx).toBeGreaterThan(editButtonIdx);

    // Action container is elevated above the stretched overlay at z-10
    expect(html).toContain('z-10');

    // Edit and Delete buttons have visible keyboard focus rings
    const editBtnMatch = html.match(/<button[^>]*aria-label="Edit Literary &amp; Editorial"[^>]*>/);
    const deleteBtnMatch = html.match(/<button[^>]*aria-label="Delete Literary &amp; Editorial"[^>]*>/);
    expect(editBtnMatch).not.toBeNull();
    expect(deleteBtnMatch).not.toBeNull();
    for (const match of [editBtnMatch![0], deleteBtnMatch![0]]) {
      expect(match).toContain('type="button"');
      expect(match).toContain('focus-visible:outline-none');
      expect(match).toContain('focus-visible:ring-2');
      expect(match).toContain('focus-visible:ring-ring');
    }

    // aria-describedby links FolderCard button to its word-count paragraph
    const cardBtnMatch = html.match(/<h3[^>]*><button([^>]*)>Literary &amp; Editorial<\/button><\/h3>/);
    expect(cardBtnMatch).not.toBeNull();
    const describedByMatch = cardBtnMatch![1].match(/aria-describedby="([^"]+)"/);
    expect(describedByMatch).not.toBeNull();
    expect(html).toContain(`<p id="${describedByMatch![1]}"`);
  });

  it('gives every card in FolderGrid a unique aria-describedby target ID', () => {
    const folders = [
      makeFolder({ id: 'f-1', name: 'Academic' }),
      makeFolder({ id: 'f-2', name: 'Idioms' }),
    ];

    const html = renderToStaticMarkup(
      <FolderGrid
        folders={folders}
        totalWordCount={25}
        ungroupedCount={5}
        trashCount={2}
        loading={false}
        onOpenFolder={vi.fn()}
        onEditFolder={vi.fn()}
        onDeleteFolder={vi.fn()}
      />
    );

    const describedByIds = Array.from(html.matchAll(/aria-describedby="([^"]+)"/g), (m) => m[1]);
    // 1 AllWordsCard + 2 FolderCards + 1 UngroupedCard + 1 TrashCard = 5 cards
    expect(describedByIds).toHaveLength(5);
    expect(new Set(describedByIds).size).toBe(5);
    for (const id of describedByIds) {
      expect(html).toContain(`<p id="${id}"`);
    }
  });
});
