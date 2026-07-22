import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { useOutsideClick } from './useOutsideClick';

function Popover({ onOutside, active = true }) {
  const ref = useOutsideClick(onOutside, active);
  return (
    <div>
      <div ref={ref} data-testid="popover"><button data-testid="inside">inside</button></div>
      <button data-testid="outside">outside</button>
    </div>
  );
}

const mouseDown = (el) => fireEvent.mouseDown(el);

describe('useOutsideClick', () => {
  it('fires when mousedown lands outside the ref', () => {
    const cb = vi.fn();
    const { getByTestId } = render(<Popover onOutside={cb} />);
    mouseDown(getByTestId('outside'));
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it('does not fire when mousedown is inside the ref', () => {
    const cb = vi.fn();
    const { getByTestId } = render(<Popover onOutside={cb} />);
    mouseDown(getByTestId('inside'));
    expect(cb).not.toHaveBeenCalled();
  });

  it('does not fire on the ref container itself', () => {
    const cb = vi.fn();
    const { getByTestId } = render(<Popover onOutside={cb} />);
    mouseDown(getByTestId('popover'));
    expect(cb).not.toHaveBeenCalled();
  });

  it('does nothing when inactive', () => {
    const cb = vi.fn();
    const { getByTestId } = render(<Popover onOutside={cb} active={false} />);
    mouseDown(getByTestId('outside'));
    expect(cb).not.toHaveBeenCalled();
  });

  it('re-attaches when toggled active', () => {
    const cb = vi.fn();
    const { getByTestId, rerender } = render(<Popover onOutside={cb} active={false} />);
    mouseDown(getByTestId('outside'));
    expect(cb).not.toHaveBeenCalled();
    rerender(<Popover onOutside={cb} active />);
    mouseDown(getByTestId('outside'));
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it('always calls the latest callback (no stale closure) without re-subscribing', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { getByTestId, rerender } = render(<Popover onOutside={first} />);
    rerender(<Popover onOutside={second} />);
    mouseDown(getByTestId('outside'));
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('detaches the listener on unmount', () => {
    const cb = vi.fn();
    const { getByTestId, unmount } = render(<Popover onOutside={cb} />);
    const outside = getByTestId('outside');
    unmount();
    mouseDown(outside);
    expect(cb).not.toHaveBeenCalled();
  });
});
