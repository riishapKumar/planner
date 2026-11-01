import { describe, it, expect } from 'vitest';
import {
  LABEL_COLORS, MEMBER_COLORS, BUCKET_COLORS, PLAN_COLORS, defaultPriorities,
  normalizeHex, hexToRgb, relativeLuminance, contrastRatio, foregroundFor, safeColor,
  colorName,
} from './colors';

// WCAG AA for normal-size text.
const AA = 4.5;
const WHITE = '#ffffff';
const BLACK = '#000000';

const PRIORITY_COLORS = Object.values(defaultPriorities()).map(p => p.color);
const ALL_PALETTES = [
  ['LABEL_COLORS', LABEL_COLORS],
  ['MEMBER_COLORS', MEMBER_COLORS],
  ['BUCKET_COLORS', BUCKET_COLORS],
  ['PLAN_COLORS', PLAN_COLORS.map(p => p.value)],
  ['PRIORITY_COLORS', PRIORITY_COLORS],
];
const EVERY_COLOR = ALL_PALETTES.flatMap(([, list]) => list);

const hex = (r, g, b) => '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');

describe('normalizeHex', () => {
  it('accepts six-digit hex in any case and lowercases it', () => {
    expect(normalizeHex('#AABBCC')).toBe('#aabbcc');
    expect(normalizeHex('#aAbBcC')).toBe('#aabbcc');
  });

  it('accepts a missing leading hash', () => {
    expect(normalizeHex('aabbcc')).toBe('#aabbcc');
  });

  it('expands three-digit shorthand', () => {
    expect(normalizeHex('#abc')).toBe('#aabbcc');
    expect(normalizeHex('#F00')).toBe('#ff0000');
  });

  it('drops an alpha channel from eight-digit hex', () => {
    // Imported data can carry the `color + "22"` tints this app writes inline.
    expect(normalizeHex('#3b82f622')).toBe('#3b82f6');
  });

  it('trims surrounding whitespace', () => {
    expect(normalizeHex('  #abcdef  ')).toBe('#abcdef');
  });

  it.each([null, undefined, '', 'red', 'rgb(0,0,0)', '#12', '#12345', '#1234567', 42, {}, [], '#gggggg'])(
    'rejects %p', (bad) => {
      expect(normalizeHex(bad)).toBeNull();
    });
});

describe('hexToRgb', () => {
  it('converts the extremes', () => {
    expect(hexToRgb(BLACK)).toEqual({ r: 0, g: 0, b: 0 });
    expect(hexToRgb(WHITE)).toEqual({ r: 255, g: 255, b: 255 });
  });

  it('converts a mid colour and tolerates loose input', () => {
    expect(hexToRgb('#3B82F6')).toEqual({ r: 59, g: 130, b: 246 });
    expect(hexToRgb('3b82f6')).toEqual({ r: 59, g: 130, b: 246 });
  });

  it('returns null rather than throwing on junk', () => {
    expect(hexToRgb('nope')).toBeNull();
    expect(hexToRgb(null)).toBeNull();
  });
});

describe('relativeLuminance', () => {
  it('anchors at the WCAG extremes', () => {
    expect(relativeLuminance(BLACK)).toBeCloseTo(0, 5);
    expect(relativeLuminance(WHITE)).toBeCloseTo(1, 5);
  });

  it('is monotonic from dark to light', () => {
    const ramp = ['#000000', '#404040', '#808080', '#c0c0c0', '#ffffff'].map(relativeLuminance);
    for (let i = 1; i < ramp.length; i += 1) expect(ramp[i]).toBeGreaterThan(ramp[i - 1]);
  });

  it('returns null for malformed input', () => {
    expect(relativeLuminance('zzz')).toBeNull();
  });
});

describe('contrastRatio', () => {
  it('gives the canonical 21:1 for black on white', () => {
    expect(contrastRatio(BLACK, WHITE)).toBeCloseTo(21, 1);
    expect(contrastRatio(WHITE, BLACK)).toBeCloseTo(21, 1);   // order-independent
  });

  it('gives 1:1 for a colour against itself', () => {
    expect(contrastRatio('#3b82f6', '#3b82f6')).toBeCloseTo(1, 5);
  });

  it('returns null when either side is malformed', () => {
    expect(contrastRatio('nope', WHITE)).toBeNull();
    expect(contrastRatio(WHITE, undefined)).toBeNull();
  });
});

// ── Reproductions: what the hardcoded foregrounds actually did ───────────────
describe('hardcoded foregrounds — demonstrating the failures being fixed', () => {
  it('white text fails AA on the majority of built-in palette colours', () => {
    const failing = EVERY_COLOR.filter(c => contrastRatio(WHITE, c) < AA);
    expect(failing.length).toBeGreaterThan(EVERY_COLOR.length / 2);
  });

  it.each(ALL_PALETTES)('%s: at least one colour is unreadable with white text', (name, list) => {
    const failing = list.filter(c => contrastRatio(WHITE, c) < AA);
    expect(failing.length, `${name} had no failures`).toBeGreaterThan(0);
  });

  it('the raw accent colour is unreadable as small text on its own pale tint', () => {
    // PriorityBadge drew `color: accent` over a 13% tint of the same accent.
    const tintOnWhite = (c, alpha) => {
      const { r, g, b } = hexToRgb(c);
      const mix = (v) => Math.round(v * alpha + 255 * (1 - alpha));
      return hex(mix(r), mix(g), mix(b));
    };
    const bad = EVERY_COLOR.filter(c => contrastRatio(c, tintOnWhite(c, 0.13)) < AA);
    expect(bad.length).toBeGreaterThan(0);
  });
});

// ── The guarantee ───────────────────────────────────────────────────────────
describe('foregroundFor', () => {
  it('returns black or white — nothing else', () => {
    for (const c of EVERY_COLOR) expect([BLACK, WHITE]).toContain(foregroundFor(c));
  });

  it('picks whichever of black or white contrasts more strongly', () => {
    for (const c of EVERY_COLOR) {
      const fg = foregroundFor(c);
      const other = fg === WHITE ? BLACK : WHITE;
      expect(contrastRatio(fg, c)).toBeGreaterThanOrEqual(contrastRatio(other, c));
    }
  });

  it.each(ALL_PALETTES)('meets AA on every colour in %s', (name, list) => {
    for (const c of list) {
      const ratio = contrastRatio(foregroundFor(c), c);
      expect(ratio, `${name} ${c} -> ${foregroundFor(c)} = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(AA);
    }
  });

  it('handles pure black and pure white', () => {
    expect(foregroundFor(BLACK)).toBe(WHITE);
    expect(foregroundFor(WHITE)).toBe(BLACK);
  });

  it('handles mixed-case and hash-less input identically', () => {
    expect(foregroundFor('#EAB308')).toBe(foregroundFor('#eab308'));
    expect(foregroundFor('eab308')).toBe(foregroundFor('#eab308'));
  });

  // The claim behind the guarantee: the worst possible case is the luminance
  // where black and white tie, and that tie is ~4.58:1 — above AA. Swept across
  // the colour cube so it holds for imported customs, not just this palette.
  // A 17-step stride over each channel: 16 values per channel, 4,096 colours —
  // a sample of the 24-bit space, not a proof over it. What makes the result
  // safe to generalise is the arithmetic, not the sample: contrast against
  // black is (L+0.05)/0.05 and against white is 1.05/(L+0.05), so the two cross
  // at L = sqrt(0.05 * 1.05) - 0.05 ≈ 0.1792, where both equal ≈ 4.58:1.
  // foregroundFor() always takes the larger of the pair, so the worst case any
  // colour can produce is that crossing point — above 4.5:1. The sweep is a
  // check on the implementation, not on the claim.
  it('meets AA across a 4,096-colour RGB sample sweep, not only the palette', () => {
    let worst = Infinity;
    let worstColor = null;
    for (let r = 0; r < 256; r += 17) {
      for (let g = 0; g < 256; g += 17) {
        for (let b = 0; b < 256; b += 17) {
          const c = hex(r, g, b);
          const ratio = contrastRatio(foregroundFor(c), c);
          if (ratio < worst) { worst = ratio; worstColor = c; }
        }
      }
    }
    expect(worst, `worst case ${worstColor} = ${worst.toFixed(3)}:1`).toBeGreaterThanOrEqual(AA);
    // And the observed worst case sits at the analytic crossing point, which is
    // what licenses generalising from 4,096 samples to the whole space.
    const tie = 1.05 / Math.sqrt(0.05 * 1.05);
    expect(tie).toBeGreaterThanOrEqual(AA);
    expect(worst).toBeLessThan(tie + 0.2);
  });

  it.each([null, undefined, '', 'red', '#12345', 42, {}])(
    'falls back safely for malformed input %p rather than throwing', (bad) => {
      expect(() => foregroundFor(bad)).not.toThrow();
      expect([BLACK, WHITE]).toContain(foregroundFor(bad));
    });
});

describe('safeColor', () => {
  it('passes a valid colour through, normalized', () => {
    expect(safeColor('#AABBCC')).toBe('#aabbcc');
  });

  it.each([null, undefined, '', 'chartreuse', '#12345', 7, {}, []])(
    'substitutes the fallback for %p', (bad) => {
      expect(safeColor(bad)).toBe('#9ca3af');
      expect(safeColor(bad, '#123456')).toBe('#123456');
    });

  it('never returns something foregroundFor cannot handle', () => {
    for (const bad of [null, 'nope', 42, {}]) {
      const c = safeColor(bad);
      expect(contrastRatio(foregroundFor(c), c)).toBeGreaterThanOrEqual(AA);
    }
  });
});

describe('colorName', () => {
  it('names every built-in label colour', () => {
    for (const c of LABEL_COLORS) expect(colorName(c)).not.toMatch(/^#/);
  });

  it('names every colour in the other palettes too', () => {
    for (const c of [...MEMBER_COLORS, ...BUCKET_COLORS, ...PLAN_COLORS.map(p => p.value)]) {
      expect(colorName(c), `${c} has no readable name`).not.toMatch(/^#/);
    }
  });

  it('is case-insensitive and falls back to the hex for a custom colour', () => {
    expect(colorName('#EF4444')).toBe('Red');
    expect(colorName('#123456')).toBe('#123456');
  });
});
