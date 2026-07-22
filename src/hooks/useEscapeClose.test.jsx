import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { useEscapeClose } from './useEscapeClose';

function Layer({ active, onClose }) {
  useEscapeClose(active, onClose);
  return null;
}

const esc = () => fireEvent.keyDown(document.body, { key: 'Escape', bubbles: true });

describe('useEscapeClose (stacked overlays)', () => {
  it('Escape closes only the TOPMOST registered overlay', () => {
    const bottom = vi.fn();
    const top = vi.fn();
    render(<><Layer active onClose={bottom} /><Layer active onClose={top} /></>);
    esc();
    expect(top).toHaveBeenCalledTimes(1);
    expect(bottom).not.toHaveBeenCalled();
  });

  it('after the top overlay unregisters, Escape reaches the next one down', () => {
    const bottom = vi.fn();
    const top = vi.fn();
    const { rerender } = render(<><Layer active onClose={bottom} /><Layer active onClose={top} /></>);
    rerender(<><Layer active onClose={bottom} /><Layer active={false} onClose={top} /></>);
    esc();
    expect(bottom).toHaveBeenCalledTimes(1);
    expect(top).not.toHaveBeenCalled();
  });

  it('inactive overlays never register', () => {
    const cb = vi.fn();
    render(<Layer active={false} onClose={cb} />);
    esc();
    expect(cb).not.toHaveBeenCalled();
  });

  it('non-Escape keys are ignored', () => {
    const cb = vi.fn();
    render(<Layer active onClose={cb} />);
    fireEvent.keyDown(document.body, { key: 'Enter', bubbles: true });
    expect(cb).not.toHaveBeenCalled();
  });

  it('always calls the LATEST onClose (no stale closure)', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(<Layer active onClose={first} />);
    rerender(<Layer active onClose={second} />);
    esc();
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });
});
