import { readFile } from 'node:fs/promises';
import { test, expect, boot, workspace, FIXED_NOW, tabTo } from './fixtures.js';

async function storedTitle(page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('planner_v1')).state.tasks['task-1'].title);
}

async function renameFirst(page, title) {
  await page.getByRole('button', { name: /^Open task: / }).first().click();
  await page.getByRole('textbox', { name: 'Task title', exact: true }).fill(title);
  await page.getByRole('button', { name: 'Close task details', exact: true }).click();
  await expect(page.getByRole('button', { name: `Open task: ${title}`, exact: true })).toBeVisible();
}

test('single writer blocks stale edits and stale pagehide; takeover reloads the latest save', async ({ page, context }, testInfo) => {
  await boot(page, { theme: testInfo.project.metadata.theme });
  const stale = await context.newPage();
  await stale.clock.setFixedTime(new Date(FIXED_NOW));
  await stale.goto('/');
  const readonly = stale.getByRole('status', { name: 'Read-only workspace', exact: true });
  await expect(readonly).toContainText('Another tab is editing');
  await expect(stale.getByRole('button', { name: 'More options', exact: true }).click({ trial: true, timeout: 750 })).rejects.toThrow();
  const exportButton = stale.getByRole('button', { name: 'Export workspace backup', exact: true });
  await tabTo(stale, exportButton);
  await expect(exportButton).toBeFocused();
  await stale.keyboard.press('Tab');
  expect(await stale.evaluate(() => document.activeElement?.closest('[inert]') !== null)).toBe(false);

  await renameFirst(page, 'Saved by the writer');
  await expect.poll(() => storedTitle(page)).toBe('Saved by the writer');
  // Even a synthetic event on an inert stale control cannot bypass the dispatch
  // guard. Pointer/keyboard users cannot reach it in the first place.
  await stale.evaluate(() => document.querySelector('button[aria-label="Switch to dark mode"], button[aria-label="Switch to light mode"]')?.click());
  await stale.goto('about:blank');
  await expect.poll(() => storedTitle(page)).toBe('Saved by the writer');
  await stale.goto('/');
  await expect(readonly).toContainText('Another tab is editing');
  await page.close();
  await expect(readonly).toHaveCount(0);
  await expect(stale.getByRole('button', { name: 'Open task: Saved by the writer', exact: true })).toBeVisible();
  await renameFirst(stale, 'Saved after ownership transfer');
  await expect.poll(() => storedTitle(stale)).toBe('Saved after ownership transfer');
  await stale.reload();
  await expect(stale.getByRole('button', { name: 'Open task: Saved after ownership transfer', exact: true })).toBeVisible();
});

test('a failed save keeps a persistent warning and exports current in-memory edits', async ({ page, expectedErrors }, testInfo) => {
  expectedErrors.push(/Planner: failed to save/);
  await boot(page, { theme: testInfo.project.metadata.theme });
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === 'planner_v1') throw new DOMException('Deliberate quota failure', 'QuotaExceededError');
      return original.call(this, key, value);
    };
  });
  await renameFirst(page, 'Unsaved but exportable');
  const warning = page.getByRole('alert').filter({ hasText: /Changes aren't being saved/ });
  await expect(warning).toBeVisible();
  // A second edit proves this is persistent application state, not a transient toast.
  await renameFirst(page, 'Newest in-memory title');
  await expect(warning).toBeVisible();
  const pending = page.waitForEvent('download');
  await warning.getByRole('button', { name: 'Export current workspace', exact: true }).click();
  const download = await pending;
  const backup = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(backup.version).toBe(5);
  expect(backup.state.tasks['task-1'].title).toBe('Newest in-memory title');
  expect(await storedTitle(page)).toBe('Acceptance task 1');
});

test('denied startup storage and reminder settings stay usable in memory', async ({ page, expectedErrors }) => {
  expectedErrors.push(/Planner: failed to save/);
  await page.addInitScript(() => {
    Storage.prototype.getItem = function() { throw new DOMException('Deliberately denied', 'SecurityError'); };
    Storage.prototype.setItem = function() { throw new DOMException('Deliberately denied', 'SecurityError'); };
  });
  await page.clock.setFixedTime(new Date(FIXED_NOW));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Something went wrong', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'More options', exact: true })).toBeEnabled();
  const warning = page.getByRole('alert').filter({ hasText: /Changes aren't being saved/ });
  await expect(warning).toBeVisible();
  const pending = page.waitForEvent('download');
  await warning.getByRole('button', { name: 'Export current workspace', exact: true }).click();
  expect(JSON.parse(await readFile(await (await pending).path(), 'utf8')).version).toBe(5);
});

test('unavailable coordination is safely read-only, with export still reachable', async ({ page }) => {
  await page.addInitScript(payload => {
    localStorage.setItem('planner_v1', JSON.stringify(payload));
    Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
  }, workspace());
  await page.goto('/');
  await expect(page.getByRole('status', { name: 'Read-only workspace', exact: true })).toContainText('Safe browser coordination is unavailable');
  await expect(page.getByRole('button', { name: 'More options', exact: true }).click({ trial: true, timeout: 750 })).rejects.toThrow();
  await expect(page.getByRole('button', { name: 'Export workspace backup', exact: true })).toBeEnabled();
});

test('unreadable stored bytes remain intact until raw export and explicit reset confirmation', async ({ page }) => {
  const raw = '{broken workspace';
  await page.addInitScript(value => { if (!localStorage.getItem('planner_v1')) localStorage.setItem('planner_v1', value); }, raw);
  await page.goto('/');
  const recovery = page.getByRole('alert').filter({ hasText: 'The stored workspace could not be read' });
  await expect(recovery).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('planner_v1'))).toBe(raw);
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export raw stored data', exact: true }).click();
  expect(await readFile(await (await pending).path(), 'utf8')).toBe(raw);
  await page.getByRole('button', { name: 'Reset unreadable workspace', exact: true }).click();
  let confirm = page.getByRole('dialog', { name: 'Reset unreadable workspace?', exact: true });
  await confirm.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(await page.evaluate(() => localStorage.getItem('planner_v1'))).toBe(raw);
  await page.getByRole('button', { name: 'Reset unreadable workspace', exact: true }).click();
  confirm = page.getByRole('dialog', { name: 'Reset unreadable workspace?', exact: true });
  await confirm.getByRole('button', { name: 'Reset workspace', exact: true }).click();
  await expect(recovery).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'More options', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('planner_v1')).version)).toBe(5);
  expect(await page.evaluate(() => localStorage.getItem('planner_v1_backup_unreadable'))).toBe(raw);
});
