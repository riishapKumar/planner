import { describe, it, expect, vi } from 'vitest';
import { useEffect } from 'react';
import { PlannerProvider, usePlanner, createPlannerRepository } from '../context/PlannerContext';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import App from '../App';
import { generateSeedData } from '../utils/seed';
import { readStoredWorkspace } from './workspaceStorage';
import * as backup from '../utils/backup';
import { finalJournalKey } from '../utils/workspaceRepository';

let planner;
function Probe() { const value = usePlanner(); useEffect(() => { planner = value; }, [value]); return null; }

describe('transactional provider smoke', () => {
  it('keeps a released focused draft exportable when reader reload returns an invalid canonical head', async () => {
    const generated = generateSeedData(); const state = { ...generated.state, currentPlanId: generated.firstPlanId };
    const task = Object.values(state.tasks)[0]; task.title = 'Original';
    localStorage.setItem('planner_v1', JSON.stringify({ version: 5, state }));
    const view = render(<PlannerProvider><Probe /></PlannerProvider>);
    await waitFor(() => expect(planner.canEdit).toBe(true));
    act(() => { planner.stageTaskDraft(task.id, 'title', 'Released focused X'); window.dispatchEvent(new Event('pagehide')); });
    const other = createPlannerRepository(); let release; let ready;
    const granted = new Promise(resolve => { ready = resolve; });
    navigator.locks.request('planner-workspace-writer-v1', { mode: 'exclusive' }, async () => {
      await other.acquire({ token: 'other-reader-regression' }); ready();
      return new Promise(resolve => { release = resolve; });
    });
    await act(async () => { await granted; });
    try {
      const db = await other.open();
      await new Promise((resolve, reject) => {
        const tx = db.transaction('heads', 'readwrite'); const store = tx.objectStore('heads'); const get = store.get('local-default');
        get.onsuccess = () => store.put({ ...get.result, wrapper: { version: 999, state: {} } });
        tx.oncomplete = resolve; tx.onabort = () => reject(tx.error);
      });
      const event = new Event('pageshow'); Object.defineProperty(event, 'persisted', { value: true });
      act(() => window.dispatchEvent(event));
      await waitFor(() => expect(planner.storageProblem).toMatch(/recovery/i));
      expect(planner.canEdit).toBe(false);
      expect(planner.unsavedWorkspaces.some(snapshot => snapshot.tasks[task.id]?.title === 'Released focused X')).toBe(true);
    } finally { view.unmount(); await act(async () => { release(); await other.close(); }); }
  });
  it('opens legacy data under the fence, captures focused text, and restores it after release', async () => {
    const generated = generateSeedData(); const state = { ...generated.state, currentPlanId: generated.firstPlanId };
    const task = Object.values(state.tasks)[0]; task.title = 'Persistence smoke';
    localStorage.setItem('planner_v1', JSON.stringify({ version: 5, state }));
    const first = render(<App />);
    await waitFor(() => expect(screen.queryByRole('status', { name: 'Read-only workspace', exact: true })).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Open task: Persistence smoke', exact: true }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Task title', exact: true }), { target: { value: 'Focused final smoke' } });
    fireEvent(window, new Event('pagehide'));
    first.unmount();
    render(<App />);
    await waitFor(() => expect(screen.queryByRole('status', { name: 'Read-only workspace', exact: true })).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Open task: Focused final smoke', exact: true })).toBeInTheDocument();
    expect((await readStoredWorkspace()).state.tasks[task.id].title).toBe('Focused final smoke');
    expect(JSON.parse(localStorage.getItem('planner_v1')).state.tasks[task.id].title).toBe('Persistence smoke');
  });
  it('does not paint or export example data while canonical startup is unacknowledged', async () => {
    const generated = generateSeedData(); const state = { ...generated.state, currentPlanId: generated.firstPlanId };
    state.plans[generated.firstPlanId].name = 'Actual saved workspace';
    localStorage.setItem('planner_v1', JSON.stringify({ version: 5, state }));
    const native = indexedDB.open.bind(indexedDB); let release;
    const open = vi.spyOn(indexedDB, 'open').mockImplementation((...args) => {
      const request = native(...args); let onSuccess;
      Object.defineProperty(request, 'onsuccess', { configurable: true, get: () => null, set: callback => { onSuccess = callback; } });
      request.addEventListener('success', event => { release = () => onSuccess(event); });
      return request;
    });
    const view = render(<App />);
    try {
      await waitFor(() => expect(release).toBeTypeOf('function'));
      expect(screen.queryAllByText(/Product Roadmap|Website Redesign/)).toHaveLength(0);
      expect(screen.queryByRole('button', { name: 'Export workspace backup', exact: true })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Export legacy raw data', exact: true })).toBeInTheDocument();
      await act(async () => { release(); });
      await waitFor(() => expect(screen.getAllByText('Actual saved workspace').length).toBeGreaterThan(0));
    } finally { open.mockRestore(); view.unmount(); }
  });

  it('removes an open workspace modal when a real database version change revokes editing', async () => {
    render(<App />);
    await waitFor(() => expect(screen.queryByRole('status', { name: 'Read-only workspace', exact: true })).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Team members', exact: true }));
    const dialog = screen.getByRole('dialog', { name: 'Team Members', exact: true });
    await act(async () => { await new Promise((resolve, reject) => {
      const request = indexedDB.open('planner-workspaces', 2); request.onsuccess = () => { request.result.close(); resolve(); }; request.onerror = () => reject(request.error);
    }); });
    expect(screen.getByRole('status', { name: 'Read-only workspace', exact: true })).toBeInTheDocument();
    expect(dialog).not.toBeInTheDocument();
  });

  it('offers an unseen interrupted final copy for export on healthy startup while preserving the current workspace', async () => {
    const generated = generateSeedData(); const state = { ...generated.state, currentPlanId: generated.firstPlanId };
    const taskId = Object.keys(state.tasks)[0]; state.tasks[taskId].title = 'Durable original';
    localStorage.setItem('planner_v1', JSON.stringify({ version: 5, state }));
    const a = createPlannerRepository(); const first = await a.acquire({ token: 'closed-A' });
    const withTitle = (base, title) => ({ ...base, tasks: { ...base.tasks, [taskId]: { ...base.tasks[taskId], title } } });
    // Model an exit journal whose IDB checkpoint never committed before A died.
    // finishSync now also starts that checkpoint, so inject the unacknowledged
    // bridge explicitly instead of accidentally making X durable in the setup.
    const finalA = { key: finalJournalKey('local-default', first.session.token), raw: JSON.stringify({ protocol: 1, final: true, workspaceId: 'local-default', token: first.session.token, generation: first.session.generation, baseRevision: first.session.baseRevision, sequence: 1, wrapper: { version: 6, state: withTitle(first.wrapper.state, 'Unseen final X') } }) };
    localStorage.setItem(finalA.key, finalA.raw);
    await a.close();
    const storage = {
      getItem: key => key === finalA.key ? null : localStorage.getItem(key),
      setItem: (key, raw) => localStorage.setItem(key, raw), removeItem: key => localStorage.removeItem(key), key: index => localStorage.key(index),
      get length() { return localStorage.length; },
    };
    const b = createPlannerRepository({ storage }); const second = await b.acquire({ token: 'closed-B' });
    expect(second.status).toBe('ready');
    expect(second.wrapper.state.tasks[taskId].title).toBe('Durable original');
    const current = { version: 6, state: withTitle(second.wrapper.state, 'Current saved Y') };
    await b.commit({ session: second.session, sequence: 1, expectedHeadRevision: second.headRevision, wrapper: current }); b.finishSync({ session: second.session, sequence: 1, wrapper: current });
    const download = vi.spyOn(backup, 'downloadBackup').mockImplementation(() => {});
    const view = render(<App />);
    try {
      await waitFor(() => expect(screen.queryByRole('status', { name: 'Read-only workspace', exact: true })).not.toBeInTheDocument());
      expect(screen.getByRole('button', { name: 'Open task: Current saved Y', exact: true })).toBeInTheDocument();
      for (const button of screen.getAllByRole('button', { name: /Export copy/ })) { expect(button.closest('[inert]')).toBeNull(); fireEvent.click(button); }
      expect(download.mock.calls.some(([snapshot, version]) => snapshot.tasks[taskId].title === 'Unseen final X' && version === 6)).toBe(true);
      expect((await readStoredWorkspace()).state.tasks[taskId].title).toBe('Current saved Y');
    } finally { download.mockRestore(); view.unmount(); await a.close(); await b.close(); }
  });

});
