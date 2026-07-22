import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { useFocusTrap } from './useFocusTrap';

// jsdom does no layout, so every element's offsetParent is null and the hook's
// visibility filter (el.offsetParent !== null) would treat all elements as
// hidden. Report attached elements as visible for the duration of this suite.
let origOffsetParent;
beforeAll(() => {
  origOffsetParent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
  Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
    configurable: true,
    get() { return this.parentNode || null; },
  });
});
afterAll(() => {
  if (origOffsetParent) Object.defineProperty(HTMLElement.prototype, 'offsetParent', origOffsetParent);
  else delete HTMLElement.prototype.offsetParent;
});

function Trap({ active = true }) {
  const ref = useFocusTrap(active);
  return (
    <div ref={ref} tabIndex={-1} data-testid="trap">
      <button data-testid="first">first</button>
      <button data-testid="mid">mid</button>
      <button data-testid="last">last</button>
    </div>
  );
}

describe('useFocusTrap', () => {
  it('moves initial focus to the first focusable on activate', () => {
    const { getByTestId } = render(<Trap active />);
    expect(document.activeElement).toBe(getByTestId('first'));
  });

  it('Tab on the last element wraps to the first', () => {
    const { getByTestId } = render(<Trap active />);
    const last = getByTestId('last');
    last.focus();
    fireEvent.keyDown(getByTestId('trap'), { key: 'Tab' });
    expect(document.activeElement).toBe(getByTestId('first'));
  });

  it('Shift+Tab on the first element wraps to the last', () => {
    const { getByTestId } = render(<Trap active />);
    getByTestId('first').focus();
    fireEvent.keyDown(getByTestId('trap'), { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(getByTestId('last'));
  });

  it('does not intercept Tab in the middle of the range', () => {
    const { getByTestId } = render(<Trap active />);
    getByTestId('mid').focus();
    // Not at an edge → the hook lets the browser handle it; focus stays put
    // in jsdom (no native tab order), proving no preventDefault/wrap fired.
    fireEvent.keyDown(getByTestId('trap'), { key: 'Tab' });
    expect(document.activeElement).toBe(getByTestId('mid'));
  });

  it('ignores non-Tab keys', () => {
    const { getByTestId } = render(<Trap active />);
    getByTestId('last').focus();
    fireEvent.keyDown(getByTestId('trap'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(getByTestId('last'));
  });

  it('does not trap or move focus when inactive', () => {
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    outside.focus();
    render(<Trap active={false} />);
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });

  it('restores focus to the previously focused element on deactivate', () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    const { unmount, getByTestId } = render(<Trap active />);
    expect(document.activeElement).toBe(getByTestId('first'));
    unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});
