import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useToast } from './useToast';

describe('useToast', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('starts with no toasts', () => {
    const { result } = renderHook(() => useToast());
    expect(result.current.toasts).toEqual([]);
  });

  it('addToast appends a toast with message, type, and an id', () => {
    const { result } = renderHook(() => useToast());
    act(() => { result.current.addToast('Saved', 'success'); });
    expect(result.current.toasts).toHaveLength(1);
    expect(result.current.toasts[0]).toMatchObject({ message: 'Saved', type: 'success' });
    expect(typeof result.current.toasts[0].id).toBe('string');
  });

  it('defaults the type to success', () => {
    const { result } = renderHook(() => useToast());
    act(() => { result.current.addToast('Done'); });
    expect(result.current.toasts[0].type).toBe('success');
  });

  it('auto-dismisses after the default 3s duration', () => {
    const { result } = renderHook(() => useToast());
    act(() => { result.current.addToast('Bye'); });
    expect(result.current.toasts).toHaveLength(1);
    act(() => { vi.advanceTimersByTime(2999); });
    expect(result.current.toasts).toHaveLength(1);
    act(() => { vi.advanceTimersByTime(1); });
    expect(result.current.toasts).toHaveLength(0);
  });

  it('honors a custom duration', () => {
    const { result } = renderHook(() => useToast());
    act(() => { result.current.addToast('Quick', 'info', 500); });
    act(() => { vi.advanceTimersByTime(500); });
    expect(result.current.toasts).toHaveLength(0);
  });

  it('stacks multiple toasts and dismisses each on its own timer', () => {
    const { result } = renderHook(() => useToast());
    act(() => { result.current.addToast('first', 'info', 1000); });
    act(() => { result.current.addToast('second', 'error', 3000); });
    expect(result.current.toasts.map(t => t.message)).toEqual(['first', 'second']);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(result.current.toasts.map(t => t.message)).toEqual(['second']);
    act(() => { vi.advanceTimersByTime(2000); });
    expect(result.current.toasts).toHaveLength(0);
  });

  it('removeToast drops a toast immediately by id', () => {
    const { result } = renderHook(() => useToast());
    act(() => { result.current.addToast('gone', 'info', 9999); });
    const id = result.current.toasts[0].id;
    act(() => { result.current.removeToast(id); });
    expect(result.current.toasts).toHaveLength(0);
  });

  it('a fired auto-dismiss timer does not throw after manual removal', () => {
    const { result } = renderHook(() => useToast());
    act(() => { result.current.addToast('x', 'info', 1000); });
    const id = result.current.toasts[0].id;
    act(() => { result.current.removeToast(id); });
    // Timer still pending; advancing it must be a harmless no-op.
    act(() => { vi.advanceTimersByTime(1000); });
    expect(result.current.toasts).toHaveLength(0);
  });
});
