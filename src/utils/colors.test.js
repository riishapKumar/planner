import { describe, it, expect } from 'vitest';
import { defaultPriorities, getMemberColor, hexToRgba, MEMBER_COLORS } from './colors';

describe('defaultPriorities', () => {
  it('returns the four defaults keyed by their legacy ids in display order', () => {
    const p = defaultPriorities();
    expect(Object.keys(p)).toEqual(['urgent', 'important', 'medium', 'low']);
    Object.entries(p).forEach(([key, rec]) => {
      expect(rec.id).toBe(key);           // key/id agreement is what lets v1 tasks keep working
      expect(typeof rec.name).toBe('string');
      expect(rec.color).toMatch(/^#/);
    });
    expect([p.urgent.order, p.important.order, p.medium.order, p.low.order]).toEqual([0, 1, 2, 3]);
  });

  it('returns a fresh object each call (safe to mutate one copy)', () => {
    const a = defaultPriorities();
    const b = defaultPriorities();
    expect(a).not.toBe(b);
    expect(a.urgent).not.toBe(b.urgent);
  });
});

describe('getMemberColor', () => {
  it('cycles through the palette', () => {
    expect(getMemberColor(0)).toBe(MEMBER_COLORS[0]);
    expect(getMemberColor(MEMBER_COLORS.length)).toBe(MEMBER_COLORS[0]);
    expect(getMemberColor(MEMBER_COLORS.length + 2)).toBe(MEMBER_COLORS[2]);
  });
});

describe('hexToRgba', () => {
  it('converts hex to rgba with alpha', () => {
    expect(hexToRgba('#ff0000', 0.5)).toBe('rgba(255, 0, 0, 0.5)');
  });
  it('defaults alpha to 1', () => {
    expect(hexToRgba('#00ff00')).toBe('rgba(0, 255, 0, 1)');
  });
});
