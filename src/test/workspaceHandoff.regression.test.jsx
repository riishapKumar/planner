import { afterEach, describe, it, expect, vi } from 'vitest';
import { useEffect } from 'react';
import { act, render } from '@testing-library/react';
import { PlannerProvider, usePlanner } from '../context/PlannerContext';
import { generateSeedData } from '../utils/seed';

// Known P1 at eb6deb1. The cache ordering is not hypothetical: instrumented
// real Chromium handoffs recorded A setItem(X) succeeding before release,
// B acquiring and reading OLD, then the storage event X arriving afterward.
// Keep this regression red until persistence has a defensible freshness contract.
let planner;
function Probe() {
  const value = usePlanner();
  useEffect(() => { planner = value; }, [value]);
  return null;
}

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

function seed() {
  const { state, firstPlanId } = generateSeedData();
  state.currentPlanId = firstPlanId;
  const taskId = Object.keys(state.tasks)[0];
  state.tasks[taskId].title = 'OLD cached title';
  const oldRaw = JSON.stringify({ version: 5, state });
  const nextState = { ...state, tasks: { ...state.tasks, [taskId]: { ...state.tasks[taskId], title: 'X saved by predecessor' } } };
  const nextRaw = JSON.stringify({ version: 5, state: nextState });
  localStorage.setItem('planner_v1', oldRaw);
  return { taskId, oldRaw, nextRaw };
}

function notify(oldValue, newValue) {
  window.dispatchEvent(new StorageEvent('storage', { key: 'planner_v1', oldValue, newValue }));
}

describe('workspace handoff persistence regression', () => {
  it.each([
    ['cache propagation before lock grant (control)', false],
    ['lock grant before cache propagation (known P1)', true],
  ])('keeps the predecessor saved text with %s', async (_order, staleCache) => {
    vi.useFakeTimers();
    const { taskId, oldRaw, nextRaw } = seed();
    let releasePredecessor;
    navigator.locks.request('planner-workspace-writer-v1', { mode: 'exclusive' }, () => new Promise(resolve => { releasePredecessor = resolve; }));
    const view = render(<PlannerProvider><Probe /></PlannerProvider>);
    try {
      expect(planner.canEdit).toBe(false);
      // A persists X before releasing the exclusive lease. Only
      // B's cached getItem result is delayed; the underlying stored bytes are X.
      localStorage.setItem('planner_v1', nextRaw);
      const nativeGet = Storage.prototype.getItem;
      let cachedGet;
      if (staleCache) {
        cachedGet = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function(key) {
          return this === localStorage && key === 'planner_v1' ? oldRaw : nativeGet.call(this, key);
        });
      } else {
        act(() => notify(oldRaw, nextRaw));
      }
      await act(async () => { releasePredecessor(); await Promise.resolve(); });
      expect(planner.canEdit).toBe(true);
      expect(planner.state.tasks[taskId].title).toBe(staleCache ? 'OLD cached title' : 'X saved by predecessor');
      cachedGet?.mockRestore();
      if (staleCache) act(() => notify(oldRaw, nextRaw));
      // No user mutation occurs in B. Advance the existing 300ms autosave,
      // which currently overwrites X with B's stale acquired snapshot.
      act(() => vi.advanceTimersByTime(350));
      expect(JSON.parse(localStorage.getItem('planner_v1')).state.tasks[taskId].title).toBe('X saved by predecessor');
    } finally {
      view.unmount();
    }
  });
});
