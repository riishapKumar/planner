import { Buffer } from 'node:buffer';
import { test, expect, boot, openOptions, readDownload, readStoredWorkspace } from './fixtures.js';

async function openSidebar(page) {
  const menu = page.getByRole('button', { name: 'Open menu', exact: true });
  const drawer = page.getByRole('dialog', { name: 'Plans navigation', exact: true });
  if (await menu.isVisible() && !await drawer.count()) await menu.click();
}

async function closeSidebar(page) {
  const close = page.getByRole('button', { name: 'Close sidebar', exact: true });
  if (await page.getByRole('dialog', { name: 'Plans navigation', exact: true }).count()) await close.click();
}

async function undo(page) {
  const button = page.getByRole('button', { name: 'Undo', exact: true });
  if (await button.isVisible()) await button.click();
  else await openOptions(page, 'Undo');
}

test('create and edit a plan, bucket and task, then reload the saved workspace', async ({ page }, testInfo) => {
  await boot(page, { theme: testInfo.project.metadata.theme });
  await openSidebar(page);
  await page.getByRole('button', { name: 'New plan', exact: true }).click();
  const create = page.getByRole('dialog', { name: 'Create New Plan', exact: true });
  await create.getByRole('textbox', { name: 'Plan name', exact: true }).fill('Browser journey plan');
  await create.getByRole('button', { name: 'Create Plan', exact: true }).click();
  await openSidebar(page);
  await page.getByRole('button', { name: 'Browser journey plan', exact: true }).hover();
  await page.getByRole('button', { name: 'Edit Browser journey plan', exact: true }).click();
  const edit = page.getByRole('dialog', { name: 'Edit Plan', exact: true });
  await expect(edit.getByRole('textbox', { name: 'Plan name', exact: true })).toHaveValue('Browser journey plan');
  await edit.getByRole('textbox', { name: 'Plan name', exact: true }).fill('Edited journey plan');
  await edit.getByRole('button', { name: 'Save', exact: true }).click();
  await closeSidebar(page);

  await page.getByRole('button', { name: 'Add bucket', exact: true }).click();
  const bucketActions = page.getByRole('button', { name: /^Bucket actions for / });
  await bucketActions.click();
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  const rename = page.locator('main').getByRole('textbox');
  await rename.fill('Journey bucket');
  await rename.press('Enter');
  await expect(page.getByRole('heading', { name: 'Journey bucket', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add task', exact: true }).click();
  const title = page.getByPlaceholder('Task title…', { exact: true });
  await title.fill('Journey task');
  await title.press('Enter');
  await page.getByRole('button', { name: 'Open task: Journey task', exact: true }).click();
  const task = page.getByRole('dialog', { name: /^Task:/ });
  await task.getByRole('textbox', { name: 'Task title', exact: true }).fill('Edited journey task');
  await task.getByRole('textbox', { name: 'Description', exact: true }).fill('Persist this description');
  await task.getByRole('button', { name: 'Close task details', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Open task: Edited journey task', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Open task: Edited journey task', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Journey bucket', exact: true })).toBeVisible();
  await openSidebar(page);
  await expect(page.getByRole('button', { name: 'Edited journey plan', exact: true })).toBeVisible();
  await closeSidebar(page);
  await page.getByRole('button', { name: 'Open task: Edited journey task', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Description', exact: true })).toHaveValue('Persist this description');
});

test('member assignment, checklist, completion, undo, archive and restore', async ({ page }, testInfo) => {
  await boot(page, { theme: testInfo.project.metadata.theme });
  await page.getByRole('button', { name: 'Open task: Acceptance task 2', exact: true }).click();
  let task = page.getByRole('dialog', { name: 'Task: Acceptance task 2', exact: true });
  await task.getByRole('button', { name: 'Assign', exact: true }).click();
  await page.getByRole('option', { name: /Alex Reviewer/ }).click();
  await page.keyboard.press('Escape');
  await expect(task.getByRole('button', { name: 'Remove Alex Reviewer from assignees', exact: true })).toBeVisible();
  await task.getByRole('button', { name: 'Mark "Review acceptance criteria" complete', exact: true }).click();
  await expect(task.getByRole('button', { name: 'Mark "Review acceptance criteria" incomplete', exact: true })).toBeVisible();
  await task.getByRole('button', { name: 'Mark task complete', exact: true }).click();
  await expect(task.getByRole('button', { name: 'Mark task incomplete', exact: true })).toBeVisible();
  await task.getByRole('button', { name: 'Close task details', exact: true }).click();
  await undo(page);
  await page.getByRole('button', { name: 'Open task: Acceptance task 2', exact: true }).click();
  task = page.getByRole('dialog', { name: 'Task: Acceptance task 2', exact: true });
  await expect(task.getByRole('button', { name: 'Mark task complete', exact: true })).toBeVisible();
  await expect(task.getByRole('button', { name: 'Mark "Review acceptance criteria" incomplete', exact: true })).toBeVisible();
  await task.getByRole('button', { name: 'Archive task', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Open task: Acceptance task 2', exact: true })).toHaveCount(0);
  await openSidebar(page);
  await page.getByRole('button', { name: /^Archived/ }).click();
  await closeSidebar(page);
  await expect(page.getByText('Acceptance task 2', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Nothing archived', exact: true })).toBeVisible();
  await page.goto('/#/plan/plan-1/board');
  await expect(page.getByRole('button', { name: 'Open task: Acceptance task 2', exact: true })).toBeVisible();
});

test('workspace export and replace import retain canonical entities', async ({ page }, testInfo) => {
  await boot(page, { theme: testInfo.project.metadata.theme });
  const pending = page.waitForEvent('download');
  await openOptions(page, 'Export workspace');
  const download = await pending;
  const raw = await readDownload(download);
  const exported = JSON.parse(raw);
  expect(exported.version).toBe(6);
  expect(Object.keys(exported.state.tasks)).toHaveLength(5);
  await page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true }).click();
  await page.getByRole('textbox', { name: 'Task title', exact: true }).fill('Changed after export');
  await page.getByRole('button', { name: 'Close task details', exact: true }).click();
  await page.getByLabel('Import workspace backup file', { exact: true }).setInputFiles({ name: 'workspace.json', mimeType: 'application/json', buffer: Buffer.from(raw) });
  const confirm = page.getByRole('dialog', { name: 'Replace workspace?', exact: true });
  await confirm.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('status', { name: 'Read-only workspace', exact: true })).toHaveCount(0);
  const restored = await readStoredWorkspace(page);
  for (const key of ['plans', 'buckets', 'tasks', 'members', 'labels', 'priorities']) expect(restored.state[key], key).toEqual(exported.state[key]);
});

test('Board priority filters remain consistent in Schedule and Gantt', async ({ page }, testInfo) => {
  await boot(page, { theme: testInfo.project.metadata.theme });
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await page.getByRole('button', { name: 'Urgent', exact: true }).click();
  await page.getByRole('button', { name: 'Close filters', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Open task:/ })).toHaveCount(1);
  await page.getByRole('button', { name: 'Schedule', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Open task:/ })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Open task: Acceptance task 1, Urgent priority', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Gantt', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Open task:/ })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Open timeline task: Acceptance task 1', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Board', exact: true }).click();
  await page.getByRole('button', { name: 'Clear all', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Open task:/ })).toHaveCount(5);
});
