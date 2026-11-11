import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { renderReady } from './renderReady';
import { contrastRatio } from '../utils/colors';

// Phase 0C.1 correction.
//
// The earlier pass measured foreground against background and missed a whole
// class of failure: an ancestor `opacity-*` fades text AND its backdrop
// together, so a pair that measures 4.83:1 in isolation can render at 2.33:1.
// It also asserted that icon-only controls were exempt from contrast rules,
// which is wrong for an icon that is the only visible sign a control exists.
//
// jsdom paints nothing, so these are CLASS-CONTRACT tests: they assert the
// component stops emitting the fading class / starts emitting a passing token.
// The arithmetic below proves WHY each token is or isn't acceptable, and the
// real measurement is the in-browser sweep. Neither half is sufficient alone.

const AA = 4.5;          // 1.4.3 normal text
const UI = 3.0;          // 1.4.11 non-text / functional icons
const STORAGE_KEY = 'planner_v1';

const T = {
  white: '#ffffff',
  'gray-50': '#f9fafb', 'gray-100': '#f3f4f6', 'gray-300': '#d1d5db', 'gray-400': '#9ca3af',
  'gray-500': '#6b7280', 'gray-600': '#4b5563', 'gray-800': '#1f2937', 'gray-900': '#111827',
  'emerald-600': '#059669', 'emerald-700': '#047857', 'emerald-800': '#065f46',
};

// Composite `hex` at `alpha` over `bg` — the arithmetic an ancestor opacity
// performs on every pixel of its subtree, text and background alike.
function fadeOver(hex, alpha, bg) {
  const ch = (h, i) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  const out = [0, 1, 2].map(i => Math.round(ch(hex, i) * alpha + ch(bg, i) * (1 - alpha)));
  return '#' + out.map(v => v.toString(16).padStart(2, '0')).join('');
}
const faded = (fg, alpha, bg) => contrastRatio(fadeOver(fg, alpha, bg), fadeOver(bg, alpha, bg));

// ---------------------------------------------------------------- reproduction

describe('ancestor opacity is what breaks these pairs', () => {
  it('gray-500 text at 60% over white drops from 4.83 to 2.33', () => {
    expect(contrastRatio(T['gray-500'], T.white)).toBeGreaterThanOrEqual(AA);
    expect(faded(T['gray-500'], 0.6, T.white)).toBeCloseTo(2.33, 1);
    expect(faded(T['gray-500'], 0.6, T.white)).toBeLessThan(AA);
  });

  it('gray-800 text at 50% over white drops from 12.63 to 3.05', () => {
    expect(contrastRatio(T['gray-800'], T.white)).toBeGreaterThanOrEqual(AA);
    expect(faded(T['gray-800'], 0.5, T.white)).toBeCloseTo(3.05, 1);
    expect(faded(T['gray-800'], 0.5, T.white)).toBeLessThan(AA);
  });

  it('even gray-900 primary text is only 4.68 at 60%', () => {
    expect(faded(T['gray-900'], 0.6, T.white)).toBeLessThan(5);
  });
});

describe('functional icon tokens, measured', () => {
  it('the tokens these controls used do not reach 3:1', () => {
    expect(contrastRatio(T['gray-400'], T.white)).toBeCloseTo(2.54, 1);
    expect(contrastRatio(T['gray-300'], T.white)).toBeCloseTo(1.47, 1);
    expect(contrastRatio(T['gray-600'], T['gray-800'])).toBeCloseTo(1.94, 1);
    for (const r of [contrastRatio(T['gray-400'], T.white), contrastRatio(T['gray-300'], T.white)])
      expect(r).toBeLessThan(UI);
  });

  it('gray-500 / dark gray-400 clears 3:1 on every surface these controls sit on', () => {
    for (const bg of ['white', 'gray-50', 'gray-100'])
      expect(contrastRatio(T['gray-500'], T[bg])).toBeGreaterThanOrEqual(UI);
    for (const bg of ['gray-800', 'gray-900'])
      expect(contrastRatio(T['gray-400'], T[bg])).toBeGreaterThanOrEqual(UI);
  });
});

describe('the Join button token', () => {
  it('white on emerald-600 fails AA, emerald-700 passes and emerald-800 hover passes', () => {
    expect(contrastRatio(T.white, T['emerald-600'])).toBeCloseTo(3.77, 1);
    expect(contrastRatio(T.white, T['emerald-600'])).toBeLessThan(AA);
    expect(contrastRatio(T.white, T['emerald-700'])).toBeGreaterThanOrEqual(AA);
    expect(contrastRatio(T.white, T['emerald-800'])).toBeGreaterThanOrEqual(AA);
  });
});

// ------------------------------------------------------------------- helpers

// Unprefixed `opacity-N` (N < 100) on any ancestor. Variant forms
// (hover:, sm:, group-hover:, focus-visible:, disabled:) describe a state
// rather than the default rendering and are handled by their own tests.
function fadingAncestors(el) {
  const hits = [];
  for (let n = el; n; n = n.parentElement) {
    const cls = n.getAttribute?.('class') ?? '';
    for (const tok of cls.split(/\s+/)) {
      const m = /^opacity-(\d{1,3})$/.exec(tok);
      if (m && Number(m[1]) < 100) hits.push(`${tok} on <${n.tagName.toLowerCase()} class="${cls.slice(0, 60)}">`);
    }
  }
  return hits;
}

// The default (unprefixed) text tone a control paints itself in.
function defaultTone(el) {
  const m = /(?:^|\s)text-gray-(\d{3})(?=\s|$)/.exec(el.getAttribute('class') ?? '');
  return m ? Number(m[1]) : null;
}

const iso = '2026-01-01T00:00:00.000Z';
// ScheduleView opens on the current month and GanttView on a window around
// today, so a fixed date would render in neither.
const TODAY = new Date().toLocaleDateString("en-CA");
const task = (over = {}) => ({
  id: 't1', planId: 'p1', bucketId: 'b1', title: 'Ship the thing', description: '',
  priority: 'urgent', startDate: TODAY, dueDate: TODAY,
  assigneeIds: [], labelIds: [], checklist: [], notesList: [],
  recurrence: null, recurrenceEnd: null, recurrenceAnchor: null, meeting: null,
  completed: false, archived: false, order: 0, createdAt: iso, updatedAt: iso, ...over,
});

const seed = ({ view = 'board', tasks = { t1: task() }, labels = {} } = {}) => {
  const state = {
    plans: { p1: { id: 'p1', name: 'Plan', color: '#6366f1', createdAt: iso, archived: false } },
    buckets: { b1: { id: 'b1', planId: 'p1', name: 'Backlog', color: '#6366f1', order: 0 } },
    tasks,
    members: { m1: { id: 'm1', name: 'Ada Lovelace', email: 'ada@co.com', color: '#6366f1' } },
    labels,
    priorities: { urgent: { id: 'urgent', name: 'Urgent', color: '#ef4444', order: 0 } },
    filters: { search: '', priorities: [], assigneeIds: [], labelIds: [], dueDateStart: null, dueDateEnd: null, completionStatus: 'all' },
    currentPlanId: 'p1', currentView: view, darkMode: false, sidebarCollapsed: false,
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 5, state }));
};

// ------------------------------------------------------------------ rendered

describe('completed states do not fade their own text', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('a completed board card keeps its title out of a faded subtree', async () => {
    seed({ tasks: { t1: task({ completed: true }) } });
    await renderReady(<App />);
    const title = screen.getByText('Ship the thing');
    expect(fadingAncestors(title), 'completed card fades its own text').toEqual([]);
  });

  it('a completed board card still reads as completed', async () => {
    seed({ tasks: { t1: task({ completed: true }) } });
    await renderReady(<App />);
    // The distinction has to survive removing the opacity — by a non-colour
    // cue, not by making the text lighter.
    expect(screen.getByText('Ship the thing').className).toMatch(/line-through/);
  });

  it('a completed Schedule entry keeps its title out of a faded subtree', async () => {
    seed({ view: 'schedule', tasks: { t1: task({ completed: true }) } });
    await renderReady(<App />);
    const pill = screen.getByRole('button', { name: /Ship the thing/ });
    expect(fadingAncestors(pill), 'completed calendar pill is faded').toEqual([]);
    expect(pill.className).toMatch(/line-through/);
  });

  it('a completed Gantt bar keeps its title out of a faded subtree', async () => {
    seed({ view: 'gantt', tasks: { t1: task({ completed: true }) } });
    await renderReady(<App />);
    const bars = screen.getAllByRole('button', { name: /^Open timeline task:/ });
    expect(bars.length).toBeGreaterThan(0);
    for (const bar of bars) expect(fadingAncestors(bar), 'completed Gantt bar is faded').toEqual([]);
  });
});

describe('the available-label control stays readable while interactive', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('is not rendered inside a faded subtree', async () => {
    seed({ labels: { l1: { id: 'l1', name: 'Backend', color: '#0ea5e9' } } });
    await renderReady(<App />);
    screen.getByRole('button', { name: /Open task: Ship the thing/ }).click();
    const add = await screen.findByRole('button', { name: /\+ Backend/ });
    expect(fadingAncestors(add), 'available-label button is faded by default').toEqual([]);
  });
});

describe('a joinable meeting renders a Join button that passes AA', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  const joinable = task({
    meeting: {
      id: 'mtg1', provider: 'teams', subject: 'Sync', start: TODAY + 'T09:00',
      durationMinutes: 30, joinUrl: 'https://teams.microsoft.com/l/meetup-join/abc',
      attendeeIds: [], createdAt: iso, updatedAt: iso,
    },
  });

  it('the conditional Join button exists and does not use emerald-600', async () => {
    seed({ tasks: { t1: joinable } });
    await renderReady(<App />);
    screen.getByRole('button', { name: /Open task: Ship the thing/ }).click();
    const join = await screen.findByRole('link', { name: /Join/ });
    expect(join.getAttribute('href')).toBe('https://teams.microsoft.com/l/meetup-join/abc');
    expect(join.className, 'white on emerald-600 is 3.77:1').not.toMatch(/\bbg-emerald-600\b/);
    expect(join.className).toMatch(/\bbg-emerald-700\b/);
  });
});

describe('functional icon-only controls use a token that reaches 3:1', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  // Each of these is the ONLY visible sign the control is there: no text label
  // sits beside it, so 1.4.11 applies to the glyph itself.
  const openDetail = async () => {
    seed({ labels: { l1: { id: 'l1', name: 'Backend', color: '#0ea5e9' } },
           tasks: { t1: task({ checklist: [{ id: 'c1', text: 'Step one', completed: false }] }) } });
    await renderReady(<App />);
    screen.getByRole('button', { name: /Open task: Ship the thing/ }).click();
    return screen.findByRole('dialog', { name: /Ship the thing|Task details/ }).catch(() => null);
  };

  it.each([
    ['Duplicate task'],
    ['Archive task'],
    ['Delete task'],
    ['Close task details'],
    ['Mark task complete'],
    ['Delete checklist item "Step one"'],
  ])('%s is at least gray-500 by default', async (label) => {
    await openDetail();
    const btn = await screen.findByRole('button', { name: label });
    const tone = defaultTone(btn);
    expect(tone, `${label} has no default gray tone`).not.toBeNull();
    expect(tone, `${label} paints at gray-${tone}, below 3:1 on white`).toBeGreaterThanOrEqual(500);
  });

  it('the bucket menu and drag handle are at least gray-500 by default', async () => {
    seed({});
    await renderReady(<App />);
    for (const re of [/^Bucket actions for/, /^Drag to reorder/]) {
      const btn = screen.getByRole('button', { name: re });
      const tone = defaultTone(btn);
      expect(tone, `${btn.getAttribute('aria-label')} has no default gray tone`).not.toBeNull();
      expect(tone).toBeGreaterThanOrEqual(500);
    }
  });
});

describe('hover-revealed actions are reachable by keyboard', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  // An element that hides itself with a bare `opacity-0` (or `sm:opacity-0`)
  // and reveals only on group-hover is invisible to a keyboard user, who never
  // hovers. Either the element or an ancestor must reveal on focus.
  const revealsOnFocus = (el) => {
    for (let n = el; n; n = n.parentElement) {
      const cls = n.getAttribute?.('class') ?? '';
      if (/(?:^|\s)(?:sm:)?(?:focus-within|group-focus-within[^\s:]*|focus-visible):opacity-100(?=\s|$)/.test(cls)) return true;
    }
    return false;
  };
  const hidesOnlyOnHover = (el) => {
    const cls = el.getAttribute?.('class') ?? '';
    return /(?:^|\s)(?:sm:)?opacity-0(?=\s|$)/.test(cls);
  };

  it('Tab reaches every board control that hides itself, and each reveals on focus', { timeout: 30000 }, async () => {
    seed({});
    await renderReady(<App />);
    const user = userEvent.setup({ delay: null });

    // Real sequential focus navigation: userEvent.tab() walks the tabbable
    // order and moves document.activeElement, rather than us picking an
    // element and calling .focus() on it.
    //
    // Scope is the board, deliberately. Inside a dialog, useFocusTrap filters
    // candidates on el.offsetParent !== null, and jsdom has no layout so that
    // is null for everything — the trap then swallows every Tab. The dialog's
    // hidden controls are covered by the contract test below instead.
    const reached = [];
    const unrevealed = [];
    for (let i = 0; i < 45; i++) {
      await user.tab();
      const el = document.activeElement;
      if (!el || el === document.body) continue;
      const label = el.getAttribute('aria-label') ?? el.getAttribute('title') ?? '';
      if (label) reached.push(label);
      if (hidesOnlyOnHover(el) && !revealsOnFocus(el)) unrevealed.push(label || el.tagName);
    }

    // These are the controls the correction named: focusable while their
    // computed opacity is 0.
    for (const want of [/^Drag to reorder/, /^Bucket actions for/, /^Select /, /^Edit /, /^Archive /, /^Delete /])
      expect(reached.some(l => want.test(l)), 'Tab never reached ' + want + '; reached: ' + reached.join(', ')).toBe(true);

    expect(unrevealed, 'Tab landed on these while they were hidden with no focus reveal').toEqual([]);
  });
  it('every hover-hidden control in the board and task detail reveals on focus', async () => {
    seed({ labels: { l1: { id: 'l1', name: 'Backend', color: '#0ea5e9' } },
           tasks: { t1: task({ checklist: [{ id: 'c1', text: 'Step one', completed: false }],
                               notesList: [{ id: 'n1', text: 'A note', authorName: 'Ada', createdAt: iso, updatedAt: iso, edited: false }] }) } });
    const { container } = await renderReady(<App />);
    screen.getByRole('button', { name: /Open task: Ship the thing/ }).click();
    await screen.findByText('Step one');

    const offenders = Array.from(container.querySelectorAll('*'))
      .filter(hidesOnlyOnHover)
      .filter(el => !revealsOnFocus(el))
      .map(el => `${el.tagName.toLowerCase()}[${el.getAttribute('aria-label') ?? el.getAttribute('title') ?? '?'}] class="${(el.getAttribute('class') ?? '').slice(0, 70)}"`);

    expect(offenders, 'hidden from keyboard users').toEqual([]);
  });
});
