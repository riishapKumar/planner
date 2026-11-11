import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { renderReady } from './renderReady';
import { Avatar } from '../components/ui/Avatar';
import { PriorityBadge } from '../components/ui/PriorityBadge';
import { contrastRatio, foregroundFor, colorName, LABEL_COLORS } from '../utils/colors';

// Rendered-surface checks. jsdom paints nothing, so these do NOT claim to
// measure real contrast — they assert the component emits a DERIVED foreground
// rather than a hardcoded one, and the colour maths in colors.contrast.test.js
// proves those derived pairs clear AA.

const AA = 4.5;
const STORAGE_KEY = 'planner_v1';

// Colours chosen to break a hardcoded `text-white`: yellow and lime are the
// worst offenders, navy is the opposite case, and one entry is deliberate junk.
const HOSTILE = {
  yellow: '#eab308',
  lime: '#84cc16',
  navy: '#1e1b4b',
  white: '#ffffff',
  black: '#000000',
  junk: 'not-a-colour',
};

describe('solid-colour surfaces derive their foreground', () => {
  it.each(Object.entries(HOSTILE))('Avatar on %s uses a derived, readable foreground', (name, color) => {
    const { container } = render(<Avatar name="Alex Chen" color={color} />);
    const el = container.firstChild;
    const fg = el.style.color;
    expect(fg, `${name} produced no explicit colour`).toBeTruthy();
    // Never the old hardcoded class.
    expect(el.className).not.toMatch(/\btext-white\b/);
  });

  it('Avatar picks black on yellow and white on navy', () => {
    const { container: a } = render(<Avatar name="Y" color={HOSTILE.yellow} />);
    const { container: b } = render(<Avatar name="N" color={HOSTILE.navy} />);
    expect(a.firstChild.style.color).toBe('rgb(0, 0, 0)');
    expect(b.firstChild.style.color).toBe('rgb(255, 255, 255)');
  });

  it('Avatar survives a malformed colour without throwing', () => {
    expect(() => render(<Avatar name="Junk" color={HOSTILE.junk} />)).not.toThrow();
    const { container } = render(<Avatar name="Junk" color={HOSTILE.junk} />);
    expect(container.firstChild.style.backgroundColor).toBeTruthy();
  });
});

describe('tinted surfaces do not paint text in the raw accent', () => {
  it.each(Object.entries(HOSTILE))('PriorityBadge with %s keeps neutral text', (name, color) => {
    const { container } = render(<PriorityBadge priority={{ id: 'p', name: 'Urgent', color }} />);
    const chip = container.firstChild;
    // The accent no longer drives the text colour; it survives as the dot.
    expect(chip.style.color).toBe('');
    expect(chip.className).toMatch(/text-gray-800/);
    expect(chip.className).toMatch(/dark:text-gray-100/);
  });

  it('PriorityBadge still shows the accent as a dot', () => {
    const { container } = render(<PriorityBadge priority={{ id: 'p', name: 'Urgent', color: HOSTILE.yellow }} />);
    const dot = container.querySelector('span span');
    expect(dot.style.backgroundColor).toBe('rgb(234, 179, 8)');
  });

  it('PriorityBadge renders nothing for a missing priority', () => {
    const { container } = render(<PriorityBadge priority={null} />);
    expect(container.firstChild).toBeNull();
  });
});

describe('rendered app — configurable colours stay readable', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  // Seed a workspace whose colours are the ones that break white text.
  const seedHostileColors = () => {
    const state = {
      plans: { p1: { id: 'p1', name: 'Bright Plan', color: HOSTILE.yellow, createdAt: '2026-01-01T00:00:00.000Z', archived: false } },
      buckets: { b1: { id: 'b1', planId: 'p1', name: 'Backlog', color: HOSTILE.lime, order: 0 } },
      tasks: { t1: {
        id: 't1', planId: 'p1', bucketId: 'b1', title: 'Bright task', description: '',
        priority: 'urgent', startDate: null, dueDate: null,
        assigneeIds: ['m1'], labelIds: ['l1'], checklist: [], notesList: [],
        recurrence: null, recurrenceEnd: null, recurrenceAnchor: null, meeting: null,
        completed: false, archived: false, order: 0,
        createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
      } },
      members: { m1: { id: 'm1', name: 'Yara Bright', email: 'y@co.com', color: HOSTILE.yellow } },
      labels: { l1: { id: 'l1', name: 'Sunshine', color: HOSTILE.yellow } },
      priorities: { urgent: { id: 'urgent', name: 'Urgent', color: HOSTILE.lime, order: 0 } },
      filters: { search: '', priorities: [], assigneeIds: [], labelIds: [], dueDateStart: null, dueDateEnd: null, completionStatus: 'all' },
      currentPlanId: 'p1', currentView: 'board', darkMode: false, sidebarCollapsed: false,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 5, state }));
  };

  it('board renders bright colours without hardcoded white text', async () => {
    seedHostileColors();
    await renderReady(<App />);

    const chip = screen.getByText('Sunshine');
    expect(chip.className).not.toMatch(/\btext-white\b/);
    // Derived foreground, and the pair clears AA by the colour maths.
    const fg = chip.style.color;
    expect(fg).toBeTruthy();
    expect(contrastRatio(foregroundFor(HOSTILE.yellow), HOSTILE.yellow)).toBeGreaterThanOrEqual(AA);
  });

  it('member initials on a bright colour use a derived foreground', async () => {
    seedHostileColors();
    await renderReady(<App />);
    // AvatarStack's wrapper carries the same title, so narrow to the elements
    // that actually paint a background — the avatars themselves.
    const avatars = screen.getAllByTitle('Yara Bright').filter(el => el.style.backgroundColor);
    expect(avatars.length).toBeGreaterThan(0);
    for (const avatar of avatars) {
      expect(avatar.className).not.toMatch(/\btext-white\b/);
      expect(avatar.style.color).toBe('rgb(0, 0, 0)');
    }
  });

  it('survives a workspace whose colours are all malformed', async () => {
    const broken = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    seedHostileColors();
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY));
    for (const l of Object.values(s.state.labels)) l.color = 'chartreuse';
    for (const m of Object.values(s.state.members)) m.color = 42;
    for (const p of Object.values(s.state.priorities)) p.color = null;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
    void broken;

    await renderReady(<App />);
    expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /open task: bright task/i })).toBeInTheDocument();
  });

  it('every colour picker names its swatches readably', async () => {
    const user = userEvent.setup();
    seedHostileColors();
    await renderReady(<App />);

    await user.click(screen.getByRole('button', { name: /open task: bright task/i }));
    await user.click(await screen.findByRole('button', { name: /new label/i }));

    const group = screen.getByRole('group', { name: /label colour/i });
    for (const b of within(group).getAllByRole('button')) {
      expect(b.getAttribute('aria-label')).not.toMatch(/^#/);
    }
    expect(within(group).getByRole('button', { name: colorName(LABEL_COLORS[0]) })).toBeInTheDocument();
  });
});
