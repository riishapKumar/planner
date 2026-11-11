import { afterEach, describe, it, expect, vi } from 'vitest';
import { useEffect } from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { PlannerProvider, usePlanner, createPlannerRepository, SCHEMA_VERSION } from '../context/PlannerContext';
import { generateSeedData } from '../utils/seed';
import { readStoredWorkspace } from './workspaceStorage';

// Original eb6 regression/evidence is retained in project history. This now
// models both upgraded clients. A native grant must load acknowledged IDB data,
// even while localStorage still hides the predecessor's final notification.
let planner;
function Probe() { const value = usePlanner(); useEffect(() => { planner = value; }, [value]); return null; }
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('workspace handoff persistence regression', () => {
  it.each([
    ['cache propagation before lock grant (control)', false],
    ['lock grant before cache propagation (original P1 ordering)', true],
  ])('keeps the predecessor saved text with %s', async (_order, staleCache) => {
    const generated = generateSeedData(); const state = { ...generated.state, currentPlanId: generated.firstPlanId };
    const taskId = Object.keys(state.tasks)[0]; state.tasks[taskId].title = 'OLD cached title';
    localStorage.setItem('planner_v1', JSON.stringify({ version: 5, state }));
    const predecessor = createPlannerRepository(); let first; let release; let ready;
    const granted = new Promise(resolve => { ready = resolve; });
    navigator.locks.request('planner-workspace-writer-v1', { mode: 'exclusive' }, async () => {
      first = await predecessor.acquire({ token: 'predecessor-A' }); ready();
      return new Promise(resolve => { release = resolve; });
    });
    await granted;
    const view = render(<PlannerProvider><Probe /></PlannerProvider>);
    try {
      await waitFor(() => expect(planner.ownership).toBe('readonly'));
      const finalState = { ...first.wrapper.state, tasks: { ...first.wrapper.state.tasks, [taskId]: { ...first.wrapper.state.tasks[taskId], title: 'X saved by predecessor' } } };
      await predecessor.commit({ session: first.session, sequence: 1, expectedHeadRevision: first.headRevision, wrapper: { version: SCHEMA_VERSION, state: finalState } });
      const final = predecessor.finishSync({ session: first.session, sequence: 1, wrapper: { version: SCHEMA_VERSION, state: finalState } });
      expect(final.ok).toBe(true);
      const nativeGet = Storage.prototype.getItem;
      const cached = staleCache ? vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function(key) { return key === final.key ? null : nativeGet.call(this, key); }) : null;
      if (!staleCache) act(() => window.dispatchEvent(new StorageEvent('storage', { key: final.key, newValue: final.raw })));
      await act(async () => { release(); });
      await waitFor(() => expect(planner.canEdit).toBe(true));
      expect(planner.state.tasks[taskId].title).toBe('X saved by predecessor');
      expect((await readStoredWorkspace()).state.tasks[taskId].title).toBe('X saved by predecessor');
      act(() => planner.dispatch({ type: 'UPDATE_TASK', payload: { id: taskId, title: 'Y saved by successor' } }));
      await waitFor(async () => expect((await readStoredWorkspace()).state.tasks[taskId].title).toBe('Y saved by successor'));
      cached?.mockRestore();
      act(() => window.dispatchEvent(new StorageEvent('storage', { key: final.key, newValue: final.raw })));
      expect(planner.state.tasks[taskId].title).toBe('Y saved by successor');
      expect((await readStoredWorkspace()).state.tasks[taskId].title).toBe('Y saved by successor');
      expect(JSON.parse(localStorage.getItem('planner_v1')).state.tasks[taskId].title).toBe('OLD cached title');
    } finally { view.unmount(); await predecessor.close(); }
  });
});
