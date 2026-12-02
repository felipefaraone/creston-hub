import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const prototype = read('../../docs/reference/prototype-v4.2-root.css');
const tokens = read('./tokens.css');

function variables(css: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    out.set(m[1]!, m[2]!.replace(/\s+/g, ' ').trim());
  }
  return out;
}
const proto = variables(prototype);
const app = variables(tokens);

/** Prototype name to app name: colours, text sizes, spacing and fonts each get Tailwind's prefix. */
function appName(name: string): string {
  const bare = name.slice(2);
  if (/^t\d$/.test(bare)) return `--text-${bare}`;
  if (bare === 'gin' || bare === 'gout') return `--spacing-${bare}`;
  if (bare === 'sans' || bare === 'mono') return `--font-${bare}`;
  return `--color-${bare}`;
}

// Decided 2 December 2026: the subtitle grey is darkened for WCAG AA contrast.
const DELIBERATE_CHANGES: Record<string, string> = { '--mute': '#6e7078' };

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = c.map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)) as [
    number,
    number,
    number,
  ];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe('design tokens', () => {
  it('the frozen prototype reference holds all 28 prototype tokens', () => {
    expect(proto.size).toBe(28);
  });

  it('every colour, text size and spacing token in the prototype exists in the app with the same value', () => {
    const mismatches: string[] = [];
    for (const [name, value] of proto) {
      if (name === '--sans' || name === '--mono') continue;
      const expected = (DELIBERATE_CHANGES[name] ?? value).toLowerCase();
      const actual = app.get(appName(name))?.toLowerCase();
      if (actual !== expected) mismatches.push(`${name}: prototype ${value}, app ${actual ?? 'missing'}`);
    }
    expect(mismatches).toEqual([]);
  });

  it('the only colour that differs from the prototype is the subtitle grey', () => {
    const changed = [...proto]
      .filter(([n]) => n !== '--sans' && n !== '--mono')
      .filter(([n, v]) => app.get(appName(n))?.toLowerCase() !== v.toLowerCase())
      .map(([n]) => n);
    expect(changed).toEqual(['--mute']);
  });

  it('the app uses the same two font families as the prototype, with the same fallbacks', () => {
    for (const name of ['--sans', '--mono']) {
      const fallbacks = proto.get(name)!.replace(/\s/g, '');
      const appStack = app.get(appName(name))!.replace(/\s/g, '');
      // App stack = self hosted variable font first, then the prototype stack unchanged.
      expect(appStack.endsWith(fallbacks)).toBe(true);
    }
  });

  it('subtitle and hint grey meets WCAG AA contrast on white and on the page background', () => {
    const mute = app.get('--color-mute')!;
    expect(contrast(mute, app.get('--color-paper')!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(mute, app.get('--color-wash')!)).toBeGreaterThanOrEqual(4.5);
  });

  it('the row button width is 124px and the window width is 560px', () => {
    expect(app.get('--spacing-act')).toBe('124px');
    expect(app.get('--spacing-window')).toBe('560px');
  });

  it('phone, window and desktop breakpoints match the prototype (700px and 920px)', () => {
    expect(app.get('--breakpoint-tablet')).toBe('700px');
    expect(app.get('--breakpoint-desktop')).toBe('920px');
  });

  it('the corridor colours are the prototype yellow, red and blue', () => {
    expect(app.get('--color-yellow')).toBe('#9c7500');
    expect(app.get('--color-red')).toBe('#8f3a2e');
    expect(app.get('--color-blue')).toBe('#26518f');
  });
});
