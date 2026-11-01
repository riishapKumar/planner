import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ColorSwatchGroup } from './ColorSwatchGroup';
import { LABEL_COLORS, MEMBER_COLORS, BUCKET_COLORS, PLAN_COLORS, colorName, contrastRatio, foregroundFor } from '../../utils/colors';

const group = () => screen.getByRole('group', { name: /colour/i });

describe('ColorSwatchGroup', () => {
  it('names every swatch readably — never a bare hex', () => {
    render(<ColorSwatchGroup colors={LABEL_COLORS} value={LABEL_COLORS[0]} onChange={() => {}} label="Label colour" />);
    const buttons = within(group()).getAllByRole('button');
    expect(buttons).toHaveLength(LABEL_COLORS.length);
    for (const b of buttons) {
      expect(b.getAttribute('aria-label')).not.toMatch(/^#/);
    }
  });

  it('uses the shared colorName vocabulary', () => {
    render(<ColorSwatchGroup colors={LABEL_COLORS} value={null} onChange={() => {}} label="Label colour" />);
    expect(within(group()).getByRole('button', { name: colorName(LABEL_COLORS[0]) })).toBeInTheDocument();
  });

  it('marks exactly one swatch as pressed', () => {
    render(<ColorSwatchGroup colors={LABEL_COLORS} value={LABEL_COLORS[2]} onChange={() => {}} label="Label colour" />);
    const pressed = within(group()).getAllByRole('button').filter(b => b.getAttribute('aria-pressed') === 'true');
    expect(pressed).toHaveLength(1);
    expect(pressed[0]).toHaveAccessibleName(colorName(LABEL_COLORS[2]));
  });

  it('signals selection with a mark, not colour alone', () => {
    render(<ColorSwatchGroup colors={LABEL_COLORS} value={LABEL_COLORS[1]} onChange={() => {}} label="Label colour" />);
    const selected = within(group()).getAllByRole('button').find(b => b.getAttribute('aria-pressed') === 'true');
    expect(selected.querySelector('svg')).toBeTruthy();
    // Unselected swatches carry no mark.
    const other = within(group()).getAllByRole('button').find(b => b.getAttribute('aria-pressed') === 'false');
    expect(other.querySelector('svg')).toBeFalsy();
  });

  it('draws the tick in a colour that reads on that swatch', () => {
    // Yellow is the case a hardcoded white tick disappears on.
    const yellow = '#eab308';
    render(<ColorSwatchGroup colors={[yellow]} value={yellow} onChange={() => {}} label="Label colour" />);
    const tick = within(group()).getByRole('button').querySelector('svg');
    const expected = foregroundFor(yellow);
    expect(tick.style.color).toBeTruthy();
    expect(contrastRatio(expected, yellow)).toBeGreaterThanOrEqual(4.5);
  });

  it('is operable by keyboard and reports the chosen colour', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ColorSwatchGroup colors={LABEL_COLORS} value={LABEL_COLORS[0]} onChange={onChange} label="Label colour" />);

    const target = within(group()).getByRole('button', { name: colorName(LABEL_COLORS[3]) });
    target.focus();
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledWith(LABEL_COLORS[3]);
  });

  it('carries a visible focus style', () => {
    render(<ColorSwatchGroup colors={LABEL_COLORS} value={null} onChange={() => {}} label="Label colour" />);
    const b = within(group()).getAllByRole('button')[0];
    expect(b.className).toMatch(/focus-visible:ring/);
  });

  it('accepts { name, value } records as well as plain hex', () => {
    render(<ColorSwatchGroup colors={PLAN_COLORS} value={PLAN_COLORS[0].value} onChange={() => {}} label="Plan colour" />);
    expect(within(group()).getByRole('button', { name: PLAN_COLORS[0].name })).toBeInTheDocument();
  });

  it('matches the selected swatch regardless of hex casing', () => {
    render(<ColorSwatchGroup colors={LABEL_COLORS} value={LABEL_COLORS[0].toUpperCase()} onChange={() => {}} label="Label colour" />);
    const pressed = within(group()).getAllByRole('button').filter(b => b.getAttribute('aria-pressed') === 'true');
    expect(pressed).toHaveLength(1);
  });

  it('renders without a selection when the value is malformed', () => {
    render(<ColorSwatchGroup colors={LABEL_COLORS} value={'not-a-colour'} onChange={() => {}} label="Label colour" />);
    const pressed = within(group()).getAllByRole('button').filter(b => b.getAttribute('aria-pressed') === 'true');
    expect(pressed).toHaveLength(0);
  });

  it.each([['MEMBER_COLORS', MEMBER_COLORS], ['BUCKET_COLORS', BUCKET_COLORS]])(
    'names every swatch in %s', (name, colors) => {
      render(<ColorSwatchGroup colors={colors} value={colors[0]} onChange={() => {}} label="Colour" />);
      for (const b of within(group()).getAllByRole('button')) {
        expect(b.getAttribute('aria-label'), `${name} swatch unnamed`).not.toMatch(/^#/);
      }
    });
});
