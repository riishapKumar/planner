import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { contrastRatio } from './colors';

// Phase 0C.1 companion to colors.contrast.test.js. That file covers colours the
// USER picks (labels, priorities, plans) and proves foregroundFor() always
// clears AA. This file covers the colours WE hardcode as Tailwind classes,
// which no runtime helper can rescue.
//
// jsdom applies no stylesheet, so a rendered getComputedStyle would report the
// browser default rather than the Tailwind token. Instead these tests do the
// colour maths against Tailwind's published palette and then assert the source
// still spells the passing token.
//
// THIS IS NOT A COMPLETE CONTRAST GATE, and must not be described as one. The
// source guard below matches exact class strings, so a new spelling of the same
// mistake walks straight past it; it skips any line containing `size={`, so a
// text node sharing a line with an icon is invisible to it; it reads source
// rather than rendered output, so it cannot see an ancestor `opacity-*` fading a
// subtree, a colour arriving from a style prop, or a state that only exists
// after an interaction. Those gaps are covered by opacityContrast.test.jsx
// (rendered state) and by the in-browser sweep (real computed colour). All
// three together still only cover what someone thought to look at.

const AA = 4.5;

// Tailwind v3 palette, only the entries this app actually renders as text.
const T = {
  white: '#ffffff',
  'gray-50': '#f9fafb', 'gray-100': '#f3f4f6', 'gray-300': '#d1d5db', 'gray-400': '#9ca3af',
  'gray-500': '#6b7280', 'gray-600': '#4b5563', 'gray-700': '#374151', 'gray-800': '#1f2937',
  'gray-900': '#111827',
  'red-300': '#fca5a5', 'red-400': '#f87171', 'red-500': '#ef4444', 'red-600': '#dc2626', 'red-700': '#b91c1c',
  'orange-300': '#fdba74', 'orange-400': '#fb923c', 'orange-500': '#f97316', 'orange-700': '#c2410c',
  'amber-500': '#f59e0b', 'amber-600': '#d97706', 'amber-700': '#b45309',
  'green-300': '#86efac', 'green-400': '#4ade80', 'green-600': '#16a34a', 'green-700': '#15803d',
  'blue-300': '#93c5fd', 'blue-700': '#1d4ed8',
  'violet-300': '#c4b5fd', 'violet-700': '#6d28d9',
};

const ratio = (fg, bg) => contrastRatio(T[fg], T[bg]);

// Every muted-text surface in the app, as (light fg/bg, dark fg/bg). The
// backgrounds are the real painted ancestors, not assumptions: page and card
// surfaces are white/gray-900, sunken panels gray-50/gray-800, and segmented
// controls and count chips gray-100/gray-800.
const SURFACES = [
  ['secondary text on a card',        'gray-500', 'white',    'gray-400', 'gray-900'],
  ['secondary text on a sunken panel','gray-500', 'gray-50',  'gray-400', 'gray-800'],
  ['text on a chip / segmented tab',  'gray-600', 'gray-100', 'gray-300', 'gray-800'],
  ['overdue date',                    'red-700',  'white',    'red-400',  'gray-800'],
  ['due-today date',                  'orange-700', 'white',  'orange-400', 'gray-800'],
  ['checklist complete',              'green-700', 'white',   'green-400', 'gray-800'],
  ['warning / hidden-by-filter note', 'amber-700', 'gray-50', 'amber-500', 'gray-800'],
  ['My Tasks section accent (red)',   'red-700',   'gray-100', 'red-300',   'gray-800'],
  ['My Tasks section accent (orange)','orange-700','gray-100', 'orange-300','gray-800'],
  ['My Tasks section accent (green)', 'green-700', 'gray-100', 'green-300', 'gray-800'],
  ['My Tasks section accent (blue)',  'blue-700',  'gray-100', 'blue-300',  'gray-800'],
  ['My Tasks section accent (violet)','violet-700','gray-100', 'violet-300','gray-800'],
];

describe('static text tokens clear AA on the surface they are painted on', () => {
  it.each(SURFACES)('%s', (_name, lightFg, lightBg, darkFg, darkBg) => {
    expect(ratio(lightFg, lightBg)).toBeGreaterThanOrEqual(AA);
    expect(ratio(darkFg, darkBg)).toBeGreaterThanOrEqual(AA);
  });
});

// The reproductions: each of these was live in the app before this change, and
// each one fails. Kept so the fix cannot be "simplified" back to the old token
// on the argument that it looked fine.
describe('the tokens these replaced really did fail', () => {
  it.each([
    ['gray-400 on white (secondary text)',        'gray-400', 'white'],
    ['gray-500 on gray-800 (dark secondary)',     'gray-500', 'gray-800'],
    ['gray-300 on gray-50 (out-of-month day)',    'gray-300', 'gray-50'],
    ['gray-500 on gray-100 (segmented tab)',      'gray-500', 'gray-100'],
    ['red-500 on white (overdue)',                'red-500',  'white'],
    ['orange-500 on white (due today)',           'orange-500', 'white'],
    ['green-600 on white (checklist complete)',   'green-600', 'white'],
    ['amber-600 on gray-50 (warning note)',       'amber-600', 'gray-50'],
  ])('%s is below AA', (_name, fg, bg) => {
    expect(ratio(fg, bg)).toBeLessThan(AA);
  });
});

// Source guard. Class pairs that are low-contrast in BOTH themes at once can
// never be correct on any surface this app paints, so they are banned outright
// rather than re-measured per site.
const BANNED = [
  ['text-gray-400 dark:text-gray-500', '2.54 light / 3.67 dark — use text-gray-500 dark:text-gray-400'],
  ['text-gray-300 dark:text-gray-600', '1.41 light / 2.32 dark — use text-gray-500 dark:text-gray-400'],
  ['text-gray-300 dark:text-gray-500', '1.47 light / 3.04 dark — use text-gray-600 dark:text-gray-400'],
  // Placeholders are ordinary text under 1.4.3; WCAG grants them no exemption.
  ['placeholder-gray-400', 'placeholder below AA — use placeholder-gray-500 dark:placeholder-gray-400'],
];

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap(e => {
  const p = join(dir, e.name);
  if (e.isDirectory()) return walk(p);
  return p.endsWith('.jsx') && !p.includes('.test.') ? [p] : [];
});

describe('no component reintroduces a banned low-contrast class', () => {
  const files = walk(join(process.cwd(), 'src', 'components'));

  it('finds components to scan', () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it.each(BANNED)('%s is absent (%s)', (cls, why) => {
    // Only TEXT nodes are in scope: WCAG 1.4.3 governs text, and lucide
    // icons here always carry a size={...} prop, so a hit on a line without
    // one is a text node. dark:-prefixed matches are the fixed form, not the
    // banned one.
    const hits = [];
    for (const f of files) {
      readFileSync(f, 'utf8').split(String.fromCharCode(10)).forEach((line, i) => {
        const at = line.indexOf(cls);
        if (at < 0) return;
        if (line.slice(Math.max(0, at - 5), at) === 'dark:') return;
        if (line.includes('size={')) return;
        hits.push(f.replace(process.cwd(), '').split(String.fromCharCode(92)).join('/') + ':' + (i + 1));
      });
    }
    expect(hits, why).toEqual([]);
  });
});
