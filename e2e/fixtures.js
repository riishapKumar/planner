import { test as base, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

export const FIXED_NOW = '2028-02-15T20:00:00.000Z';
export const LONG_TITLE = 'A long scheduled task title that remains understandable on a narrow phone and opens the existing task detail editor';

export function workspace(darkMode = false) {
  const tasks = {};
  for (let i = 1; i <= 5; i++) {
    const id = `task-${i}`;
    tasks[id] = {
      id, planId: 'plan-1', bucketId: 'bucket-1',
      title: i === 5 ? LONG_TITLE : `Acceptance task ${i}`,
      description: `Description ${i}`, priority: i === 1 ? 'urgent' : 'medium',
      startDate: i === 2 ? null : '2028-02-13', dueDate: '2028-02-29',
      assigneeIds: i === 1 ? ['member-1'] : [], labelIds: ['label-1'],
      checklist: [{ id: `check-${i}`, text: 'Review acceptance criteria', completed: i === 3 }],
      notesList: i === 1 ? [{ id: 'note-1', text: 'Acceptance note', authorName: 'Reviewer', createdAt: FIXED_NOW, updatedAt: FIXED_NOW }] : [],
      recurrence: null, recurrenceEnd: null, meeting: null,
      completed: i === 3, archived: false, order: i - 1, createdAt: FIXED_NOW, updatedAt: FIXED_NOW,
    };
  }
  tasks['task-1'].meeting = {
    id: 'meeting-1', provider: 'teams', subject: 'Acceptance meeting',
    start: '2028-02-29T09:00', durationMinutes: 30,
    joinUrl: 'https://teams.microsoft.com/l/meetup-join/acceptance',
    attendeeIds: ['member-1'], createdAt: FIXED_NOW, updatedAt: FIXED_NOW,
  };
  return {
    version: 5,
    state: {
      plans: { 'plan-1': { id: 'plan-1', name: 'Acceptance plan', description: '', color: '#6366f1', archived: false, createdAt: FIXED_NOW } },
      buckets: { 'bucket-1': { id: 'bucket-1', planId: 'plan-1', name: 'Acceptance bucket', color: '#6366f1', order: 0 } },
      tasks,
      members: { 'member-1': { id: 'member-1', name: 'Alex Reviewer', email: 'alex@example.test', color: '#fffe00' } },
      labels: {
        'label-1': { id: 'label-1', name: 'Acceptance label', color: '#ffff00' },
        'label-2': { id: 'label-2', name: 'Available label', color: '#000000' },
      },
      priorities: {
        urgent: { id: 'urgent', name: 'Urgent', color: '#fef000', order: 0 },
        medium: { id: 'medium', name: 'Medium', color: '#6366f1', order: 1 },
      },
      filters: { search: '', priorities: [], assigneeIds: [], labelIds: [], dueDateStart: null, dueDateEnd: null, completionStatus: 'all' },
      currentPlanId: 'plan-1', currentView: 'board', darkMode, sidebarCollapsed: false,
    },
  };
}

// A fresh browser context per test isolates storage from the developer and
// other tests. Never re-seed on reload or in a second tab of the SAME context.
export async function boot(page, { theme = 'light', view = 'board', data = workspace(theme === 'dark') } = {}) {
  await page.clock.setFixedTime(new Date(FIXED_NOW));
  await page.addInitScript(payload => {
    if (!localStorage.getItem('planner_v1')) localStorage.setItem('planner_v1', JSON.stringify(payload));
  }, data);
  await page.goto(`/#/plan/plan-1/${view}`);
  // `inert` does not set HTMLButtonElement.disabled. Wait for actual ownership
  // readiness before driving inputs; a bare toBeEnabled can pass while pending.
  await expect(page.getByRole('button', { name: 'More options', exact: true })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Read-only workspace', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'More options', exact: true })).toBeEnabled();
}

export async function openOptions(page, name) {
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  if (name) await page.getByRole('button', { name, exact: true }).click();
}

export async function tabTo(page, target, limit = 100) {
  for (let i = 0; i < limit; i++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate(el => el === document.activeElement)) return;
  }
  throw new Error(`Tab did not reach ${await target.getAttribute('aria-label') || await target.textContent()}`);
}

export async function readDownload(download) {
  const failure = await download.failure();
  if (failure) throw new Error(`Browser download failed: ${failure}`);
  const path = await download.path();
  const deadline = Date.now() + 3000;
  for (;;) {
    try { return await readFile(path, 'utf8'); }
    catch (error) {
      // Windows can briefly lock a completed artifact during security scanning.
      // Retry only these filesystem locks, never a failed download or bad data.
      if (!['EPERM', 'EBUSY'].includes(error.code) || Date.now() >= deadline) throw error;
      await delay(100);
    }
  }
}

export const test = base.extend({
  expectedErrors: async ({ context: _context }, provide) => { await provide([]); },
  errorGuard: [async ({ context, expectedErrors }, provide, testInfo) => {
    const errors = [];
    const watch = page => {
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    };
    context.pages().forEach(watch);
    context.on('page', watch);
    await provide();
    const unexpected = errors.filter(message => !expectedErrors.some(pattern => pattern.test(message)));
    if (errors.length) await testInfo.attach('browser-errors', { body: JSON.stringify(errors, null, 2), contentType: 'application/json' });
    expect(unexpected, 'Unexpected browser application errors').toEqual([]);
  }, { auto: true }],
});

export { expect };
// Canonical reader used by browser assertions. Completion, rather than request
// success or a localStorage mirror, establishes the observed stored snapshot.
export async function readStoredWorkspace(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('planner-workspaces', 1);
    request.onupgradeneeded = () => request.transaction.abort();
    request.onerror = () => reject(request.error?.message || 'Could not open canonical storage');
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('heads', 'readonly');
      const get = tx.objectStore('heads').get('local-default');
      let wrapper = null;
      get.onsuccess = () => { wrapper = get.result?.wrapper || null; };
      tx.oncomplete = () => { db.close(); resolve(wrapper); };
      tx.onabort = () => { db.close(); reject(tx.error?.message || 'Could not read canonical storage'); };
    };
  }));
}
