import { it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import App from '../App';
import { renderReady } from './renderReady';

it('renders and counts a recovered own __proto__ plan without inherited-object grouping', async () => {
  const state = {
    plans: Object.fromEntries([['__proto__', { id: '__proto__', name: 'Reserved identity plan' }]]),
    buckets: { b1: { id: 'b1', name: 'Tasks', planId: '__proto__' } },
    tasks: { t1: { id: 't1', title: 'Preserved reserved identity task', planId: '__proto__', bucketId: 'b1' } },
    currentPlanId: '__proto__', currentView: 'board',
  };
  localStorage.setItem('planner_v1', JSON.stringify({ version: 5, state }));
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await renderReady(<App />);
    expect(screen.queryByText('Something went wrong')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open task: Preserved reserved identity task' })).toBeInTheDocument();
    expect(errors).not.toHaveBeenCalled();
  } finally { errors.mockRestore(); }
});
