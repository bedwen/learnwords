import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';

type RGB = [number, number, number];

const ROOT_DIR = path.resolve(__dirname, '..');
const INDEX_CSS_PATH = path.join(ROOT_DIR, 'src', 'index.css');
const SRC_DIR = path.join(ROOT_DIR, 'src');

function parseThemeBlock(css: string, selector: ':root' | '.dark'): Record<string, RGB> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const blockRegex = new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm');
  const match = css.match(blockRegex);
  if (!match) {
    throw new Error(`Could not find ${selector} block in src/index.css`);
  }

  const tokens: Record<string, RGB> = {};
  const declRegex = /(--[a-z0-9-]+)\s*:\s*(\d+)\s+(\d+)\s+(\d+)\s*;/gi;
  let m: RegExpExecArray | null;
  while ((m = declRegex.exec(match[1])) !== null) {
    tokens[m[1]] = [Number(m[2]), Number(m[3]), Number(m[4])];
  }
  return tokens;
}

function relativeLuminance([r, g, b]: RGB): number {
  const [rs, gs, bs] = [r, g, b].map((channel) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}

function contrastRatio(fg: RGB, bg: RGB): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function compositeOver(fg: RGB, bg: RGB, alpha: number): RGB {
  return [
    Math.round(fg[0] * alpha + bg[0] * (1 - alpha)),
    Math.round(fg[1] * alpha + bg[1] * (1 - alpha)),
    Math.round(fg[2] * alpha + bg[2] * (1 - alpha)),
  ];
}

function walkFiles(dir: string, exts: Set<string>): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath, exts));
    } else if (exts.has(path.extname(entry.name))) {
      results.push(fullPath);
    }
  }
  return results;
}

const RAW_TAILWIND_PALETTE_REGEX =
  /(?:^|[\s"'`:/])(?:bg|text|border|ring|from|to|via|divide|placeholder|accent|caret|fill|stroke|outline|decoration|shadow)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|100|200|300|400|500|600|700|800|900|950)(?:\/\d+)?(?=$|[\s"'`:])/g;

describe('Semantic token WCAG 2.1 AA contrast ratios', () => {
  const css = fs.readFileSync(INDEX_CSS_PATH, 'utf8');
  const themes: Array<{ name: 'Light' | 'Dark'; tokens: Record<string, RGB> }> = [
    { name: 'Light', tokens: parseThemeBlock(css, ':root') },
    { name: 'Dark', tokens: parseThemeBlock(css, '.dark') },
  ];

  for (const { name, tokens } of themes) {
    describe(`${name} theme`, () => {
      it('meets WCAG AA (>= 4.5:1) for core surface and text pairings', () => {
        const pairs: Array<[string, RGB, RGB, number]> = [
          ['foreground on background', tokens['--foreground'], tokens['--background'], 4.5],
          ['card-foreground on card', tokens['--card-foreground'], tokens['--card'], 4.5],
          ['popover-foreground on popover', tokens['--popover-foreground'], tokens['--popover'], 4.5],
          ['primary-foreground on primary', tokens['--primary-foreground'], tokens['--primary'], 4.5],
          ['primary on card', tokens['--primary'], tokens['--card'], 4.5],
          ['primary on background', tokens['--primary'], tokens['--background'], 4.5],
          ['secondary-foreground on secondary', tokens['--secondary-foreground'], tokens['--secondary'], 4.5],
          ['muted-foreground on background', tokens['--muted-foreground'], tokens['--background'], 4.5],
          ['muted-foreground on card', tokens['--muted-foreground'], tokens['--card'], 5.6],
          ['accent-foreground on accent', tokens['--accent-foreground'], tokens['--accent'], 4.5],
        ];

        for (const [label, fg, bg, minRatio] of pairs) {
          expect(fg, `Missing fg token for ${label}`).toBeDefined();
          expect(bg, `Missing bg token for ${label}`).toBeDefined();
          const ratio = contrastRatio(fg, bg);
          expect(ratio, `${name} ${label} contrast ${ratio.toFixed(2)}:1 < ${minRatio}:1`).toBeGreaterThanOrEqual(minRatio);
        }
      });

      it('meets WCAG AA for destructive actions and tinted error banners', () => {
        const destructive = tokens['--destructive'];
        const destructiveFg = tokens['--destructive-foreground'];
        const card = tokens['--card'];
        const tintedBannerBg = compositeOver(destructive, card, 0.1);

        expect(contrastRatio(destructiveFg, destructive)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(destructive, card)).toBeGreaterThanOrEqual(name === 'Light' ? 5.5 : 4.5);
        expect(contrastRatio(destructive, tintedBannerBg)).toBeGreaterThanOrEqual(4.5);
      });

      it('meets WCAG AA for status-warning LAN banner over card and tinted secondary container', () => {
        const warning = tokens['--status-warning'];
        const card = tokens['--card'];
        const secondary = tokens['--secondary'];
        const secondaryContainer = compositeOver(secondary, card, 0.3);
        const warningOverCard = compositeOver(warning, card, 0.1);
        const warningOverSecondary = compositeOver(warning, secondaryContainer, 0.1);

        expect(contrastRatio(warning, warningOverCard)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(warning, warningOverSecondary)).toBeGreaterThanOrEqual(4.5);
      });

      it('meets WCAG AA for all SRS recall tokens on tinted card surfaces', () => {
        const card = tokens['--card'];
        for (const key of ['--recall-again', '--recall-hard', '--recall-good', '--recall-easy']) {
          const fg = tokens[key];
          expect(fg, `Missing ${key}`).toBeDefined();
          const tinted = compositeOver(fg, card, 0.1);
          const ratio = contrastRatio(fg, tinted);
          expect(ratio, `${name} ${key} contrast ${ratio.toFixed(2)}:1 < 4.5:1`).toBeGreaterThanOrEqual(4.5);
        }
      });

      it('meets WCAG AA for all calm tonal CEFR and mastery badge tokens', () => {
        for (const tone of ['stone', 'sand', 'slate', 'mist', 'sage', 'pine']) {
          const fg = tokens[`--badge-${tone}-fg`];
          const bg = tokens[`--badge-${tone}-bg`];
          const border = tokens[`--badge-${tone}-border`];
          expect(fg, `Missing --badge-${tone}-fg`).toBeDefined();
          expect(bg, `Missing --badge-${tone}-bg`).toBeDefined();
          expect(border, `Missing --badge-${tone}-border`).toBeDefined();
          const ratio = contrastRatio(fg, bg);
          expect(ratio, `${name} badge-${tone} contrast ${ratio.toFixed(2)}:1 < 4.5:1`).toBeGreaterThanOrEqual(4.5);
        }
      });
    });
  }
});

describe('No hardcoded Tailwind palette classes in src/', () => {
  it('contains zero raw Tailwind palette color utilities across src/', () => {
    const files = walkFiles(SRC_DIR, new Set(['.ts', '.tsx', '.css']));
    const violations: string[] = [];

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      const lines = content.split('\n');
      lines.forEach((line, idx) => {
        const matches = line.match(RAW_TAILWIND_PALETTE_REGEX);
        if (matches) {
          const rel = path.relative(ROOT_DIR, file);
          violations.push(`${rel}:${idx + 1}: ${matches.map((m) => m.trim()).join(', ')}`);
        }
      });
    }

    expect(violations).toEqual([]);
  });
});
