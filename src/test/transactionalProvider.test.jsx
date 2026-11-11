import { describe, it, expect } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import App from '../App';
import { generateSeedData } from '../utils/seed';
import { readStoredWorkspace } from './workspaceStorage';

describe('transactional provider smoke', () => {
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
});
