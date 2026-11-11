import { test, expect, boot, workspace, FIXED_NOW, tabTo, readDownload, readStoredWorkspace } from './fixtures.js';

async function storedTitle(page) {
  return (await readStoredWorkspace(page)).state.tasks['task-1'].title;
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
    const original = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function(...args) {
      const transaction = original.apply(this, args);
      if (args[1] === 'readwrite') queueMicrotask(() => transaction.abort());
      return transaction;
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
  const backup = JSON.parse(await readDownload(download));
  expect(backup.version).toBe(6);
  expect(backup.state.tasks['task-1'].title).toBe('Newest in-memory title');
  expect(await storedTitle(page)).toBe('Acceptance task 1');
});

test('denied startup storage and reminder settings stay read-only with memory export', async ({ page, expectedErrors }) => {
  expectedErrors.push(/Planner: failed to save/);
  await page.addInitScript(() => {
    indexedDB.open = function() { throw new DOMException('Deliberately denied database', 'SecurityError'); };
    Storage.prototype.getItem = function() { throw new DOMException('Deliberately denied', 'SecurityError'); };
    Storage.prototype.setItem = function() { throw new DOMException('Deliberately denied', 'SecurityError'); };
  });
  await page.clock.setFixedTime(new Date(FIXED_NOW));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Something went wrong', exact: true })).toHaveCount(0);
  await expect(page.getByRole('status', { name: 'Read-only workspace', exact: true })).toBeVisible();
  await expect(page.getByRole('alert', { name: 'Workspace storage needs attention', exact: true })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Workspace not loaded', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export workspace backup', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Export legacy raw data', exact: true })).toBeVisible();
});

test('unavailable coordination is safely read-only, with export still reachable', async ({ page }) => {
  await page.addInitScript(payload => {
    localStorage.setItem('planner_v1', JSON.stringify(payload));
    Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
  }, workspace());
  await page.goto('/');
  await expect(page.getByRole('status', { name: 'Read-only workspace', exact: true })).toContainText('Safe browser coordination is unavailable');
  await expect(page.getByRole('button', { name: 'More options', exact: true }).click({ trial: true, timeout: 750 })).rejects.toThrow();
  await expect(page.getByRole('button', { name: 'Export legacy raw data', exact: true })).toBeEnabled();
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
  expect(await readDownload(await pending)).toBe(raw);
  await page.getByRole('button', { name: 'Reset unreadable workspace', exact: true }).click();
  let confirm = page.getByRole('dialog', { name: 'Reset unreadable workspace?', exact: true });
  await confirm.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(await page.evaluate(() => localStorage.getItem('planner_v1'))).toBe(raw);
  await page.getByRole('button', { name: 'Reset unreadable workspace', exact: true }).click();
  confirm = page.getByRole('dialog', { name: 'Reset unreadable workspace?', exact: true });
  await confirm.getByRole('button', { name: 'Reset workspace', exact: true }).click();
  await expect(recovery).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'More options', exact: true })).toBeEnabled();
  expect((await readStoredWorkspace(page)).version).toBe(6);
  expect(await page.evaluate(() => localStorage.getItem('planner_v1'))).toBe(raw);
  expect(await page.evaluate(() => new Promise((resolve, reject) => { const request = indexedDB.open('planner-workspaces', 1); request.onsuccess = () => { const db = request.result; const tx = db.transaction('recoveries', 'readonly'); const rows = tx.objectStore('recoveries').getAll(); rows.onsuccess = () => { resolve(rows.result.some(copy => copy.raw === '{broken workspace')); db.close(); }; tx.onabort = () => reject(tx.error); }; }))).toBe(true);
});

test('an unseen unacknowledged journal stays exportable without replacing a successor save after both documents close', async ({ page, context, expectedErrors }, testInfo) => {
  expectedErrors.push(/Planner: failed to save/);
  await context.route('**/handoff-away.html', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Away</title><h1>Away</h1>' }));
  await boot(page, { theme: testInfo.project.metadata.theme });
  const waiting = await context.newPage();
  await waiting.addInitScript(() => {
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = function(key) { return key.startsWith('planner_final_v1:') ? null : get.call(this, key); };
    window.addEventListener('storage', event => {
      if (event.key?.startsWith('planner_final_v1:')) event.stopImmediatePropagation();
    }, true);
  });
  await waiting.goto('/');
  await expect(waiting.getByRole('status', { name: 'Read-only workspace', exact: true })).toContainText('Another tab');
  const originalTheme = (await readStoredWorkspace(waiting)).state.darkMode;
  // Nontext actions remain guarded while B is actually a waiting reader.
  await waiting.evaluate(() => document.querySelector('button[aria-label="Switch to dark mode"], button[aria-label="Switch to light mode"]')?.click());
  expect((await readStoredWorkspace(waiting)).state.darkMode).toBe(originalTheme);
  // Keep A's most recent text outside its older canonical transaction so this
  // case exercises the synchronous journal, not an already completed autosave.
  await page.evaluate(() => {
    const native = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function(...args) { const tx = native.apply(this, args); if (args[1] === 'readwrite') queueMicrotask(() => tx.abort()); return tx; };
  });
  await page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true }).click();
  const input = page.getByRole('textbox', { name: 'Task title', exact: true });
  const unacknowledgedTitle = 'A final survives unseen handoff';
  const acknowledgedTitle = 'B acknowledged after unseen handoff';
  await input.fill(unacknowledgedTitle); await expect(input).toBeFocused();
  await page.goto('/handoff-away.html');
  // With no readable bridge or acknowledged checkpoint for X, B must use O
  // automatically. Its subsequent acknowledged Y becomes the durable authority.
  await expect(waiting.getByRole('status', { name: 'Read-only workspace', exact: true })).toHaveCount(0);
  await expect(waiting.getByRole('button', { name: 'Recover last saved workspace', exact: true })).toHaveCount(0);
  expect((await readStoredWorkspace(waiting)).state.tasks['task-1'].title).toBe('Acceptance task 1');
  await renameFirst(waiting, acknowledgedTitle);
  await expect.poll(() => storedTitle(waiting)).toBe(acknowledgedTitle);
  // A wrote X only to its optional final bridge, which B cannot inspect.
  // Default close waits for actual termination. runBeforeUnload:true does not.
  await page.close();
  await waiting.close();
  const closeState = { predecessorClosed: page.isClosed(), waitingClosed: waiting.isClosed(), remainingPages: context.pages().map(value => ({ url: value.url(), closed: value.isClosed() })) };
  await testInfo.attach('unseen-handoff-close-state', { body: JSON.stringify(closeState, null, 2), contentType: 'application/json' });
  expect(closeState.predecessorClosed, 'Predecessor must actually be destroyed before fresh C starts').toBe(true);
  expect(closeState.waitingClosed, 'Waiting reader must actually be destroyed before fresh C starts').toBe(true);
  const fresh = await context.newPage(); await fresh.goto('/');
  await expect(fresh.getByRole('status', { name: 'Read-only workspace', exact: true })).toHaveCount(0);
  await expect(fresh.getByRole('button', { name: `Open task: ${acknowledgedTitle}`, exact: true })).toBeVisible();
  expect((await readStoredWorkspace(fresh)).state.tasks['task-1'].title).toBe(acknowledgedTitle);
  await fresh.reload();
  await expect(fresh.getByRole('status', { name: 'Read-only workspace', exact: true })).toHaveCount(0);
  expect((await readStoredWorkspace(fresh)).state.tasks['task-1'].title).toBe(acknowledgedTitle);
  const copies = fresh.getByRole('button', { name: /^Export copy \d+$/ });
  await expect(copies.first()).toBeVisible();
  const recoveryTitles = [];
  for (let index = 0, count = await copies.count(); index < count; index++) {
    const downloading = fresh.waitForEvent('download');
    await copies.nth(index).click();
    const recovered = JSON.parse(await readDownload(await downloading));
    expect(recovered.version).toBe(6);
    recoveryTitles.push(recovered.state.tasks['task-1'].title);
  }
  expect(recoveryTitles, 'Late unacknowledged X must remain exportable after C reloads').toContain(unacknowledgedTitle);
  expect((await readStoredWorkspace(fresh)).state.tasks['task-1'].title).toBe(acknowledgedTitle);
  await testInfo.attach('unseen-handoff-recovery', { body: JSON.stringify({ acknowledgedTitle, unacknowledgedTitle, recoveryTitles }, null, 2), contentType: 'application/json' });
});
