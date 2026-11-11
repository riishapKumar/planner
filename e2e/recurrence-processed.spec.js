import { test, expect, boot, workspace } from './fixtures.js';

const saved = page => page.evaluate(() => JSON.parse(localStorage.getItem('planner_v1')));
const open = (page, title) => page.getByRole('button', { name: `Open task: ${title}`, exact: true }).click();
const close = page => page.getByRole('button', { name: 'Close task details', exact: true }).click();
const finish = page => page.getByRole('button', { name: 'Mark task complete', exact: true }).click();
const reopen = page => page.getByRole('button', { name: 'Mark task incomplete', exact: true }).click();
function fixture(theme, patch = {}) {
  const data = workspace(theme === 'dark');
  data.state.tasks['task-1'] = { ...data.state.tasks['task-1'], startDate: null, recurrence: 'weekly', ...patch };
  return data;
}

test('reopening and reclosing survives reload and never replaces an edited or deleted successor', async ({ page }, testInfo) => {
  await boot(page, { theme: testInfo.project.metadata.theme, data: fixture(testInfo.project.metadata.theme) });
  await open(page, 'Acceptance task 1');
  await finish(page);
  await expect.poll(async () => Object.keys((await saved(page)).state.tasks).length).toBe(6);
  const initial = await saved(page);
  const nextId = Object.keys(initial.state.tasks).find(id => !id.startsWith('task-'));
  expect(initial.state.tasks[nextId]).toMatchObject({ dueDate: '2028-03-07', recurrenceProcessed: false });
  await close(page);
  await page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true }).filter({ hasText: 'Acceptance task 1' }).last().click();
  await page.getByRole('textbox', { name: 'Task title', exact: true }).fill('Edited successor');
  await close(page);
  await expect.poll(async () => (await saved(page)).state.tasks[nextId].title).toBe('Edited successor');
  await open(page, 'Acceptance task 1');
  await reopen(page);
  await finish(page);
  await close(page);
  await expect(page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true })).toHaveCount(1);
  await open(page, 'Acceptance task 1');
  await expect(page.getByText(/This occurrence has already processed its repeat rule/)).toBeVisible();
  await close(page);
  await page.reload();
  await expect(page.getByRole('status', { name: 'Read-only workspace', exact: true })).toHaveCount(0);
  expect((await saved(page)).version).toBe(6);
  expect(Object.keys((await saved(page)).state.tasks)).toHaveLength(6);
  await open(page, 'Edited successor');
  await page.getByRole('button', { name: 'Delete task', exact: true }).click();
  await page.getByRole('dialog', { name: 'Delete task?', exact: true }).getByRole('button', { name: 'Delete', exact: true }).click();
  await open(page, 'Acceptance task 1');
  await reopen(page);
  await finish(page);
  await close(page);
  await expect.poll(async () => Object.keys((await saved(page)).state.tasks).length).toBe(5);
  expect((await saved(page)).state.tasks[nextId]).toBeUndefined();
});

test('undo reverses generation and explicit duplication starts a fresh independent occurrence', async ({ page }, testInfo) => {
  await boot(page, { theme: testInfo.project.metadata.theme, data: fixture(testInfo.project.metadata.theme) });
  await open(page, 'Acceptance task 1');
  await finish(page);
  await expect.poll(async () => Object.keys((await saved(page)).state.tasks).length).toBe(6);
  await close(page);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => Object.keys((await saved(page)).state.tasks).length).toBe(5);
  expect((await saved(page)).state.tasks['task-1']).toMatchObject({ completed: false, recurrenceProcessed: false });
  await open(page, 'Acceptance task 1');
  await finish(page);
  await page.getByRole('button', { name: 'Duplicate task', exact: true }).click();
  await close(page);
  await expect.poll(async () => Object.keys((await saved(page)).state.tasks).length).toBe(7);
  const copy = Object.values((await saved(page)).state.tasks).find(task => task.title === 'Acceptance task 1 (copy)');
  expect(copy).toMatchObject({ completed: true, recurrenceProcessed: false });
  await open(page, copy.title);
  await reopen(page);
  await finish(page);
  await close(page);
  await expect.poll(async () => Object.keys((await saved(page)).state.tasks).length).toBe(8);
  const copies = Object.values((await saved(page)).state.tasks).filter(task => task.title === copy.title);
  expect(copies).toHaveLength(2);
  expect(copies.filter(task => !task.completed)).toHaveLength(1);
});

test('exhausted recurrence reports completion truthfully and keeps its decision after rule edits', async ({ page }, testInfo) => {
  await boot(page, { theme: testInfo.project.metadata.theme, data: fixture(testInfo.project.metadata.theme, { recurrenceEnd: { type: 'after', remaining: 1 } }) });
  await open(page, 'Acceptance task 1');
  await finish(page);
  await expect(page.getByText('Task completed', { exact: true })).toBeVisible();
  await expect(page.getByText('Recurring task completed — next occurrence created', { exact: true })).toHaveCount(0);
  await reopen(page);
  await page.getByRole('button', { name: /^Repeat ends:/ }).click();
  await page.getByRole('option', { name: 'Never', exact: true }).click();
  await finish(page);
  await close(page);
  await expect.poll(async () => (await saved(page)).state.tasks['task-1'].completed).toBe(true);
  expect(Object.keys((await saved(page)).state.tasks)).toHaveLength(5);
});
