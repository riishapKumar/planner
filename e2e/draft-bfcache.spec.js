import { test, expect, boot, FIXED_NOW, readDownload, readStoredWorkspace } from './fixtures.js';
import process from 'node:process';

test.use({ channel: process.env.BFCACHE_CHANNEL || 'chromium', launchOptions: { ignoreDefaultArgs: ['--disable-back-forward-cache'] } });
test.skip(({ browserName }) => browserName !== 'chromium', 'Real cached-document ownership handoff uses full Chromium; normal navigation is covered in both engines.');

for (const [failedSave, readerUnavailable] of [[false, false], [true, false], [false, true]]) {
  test(`dirty editor ${failedSave ? 'failed-save' : readerUnavailable ? 'failed-reader-reload' : 'successful-save'} BFCache handoff preserves a separate conflicting draft`, async ({ page, context, expectedErrors }, testInfo) => {
    if (failedSave) expectedErrors.push(/Planner: failed to save/);
    await page.addInitScript(() => {
      window.__draftDocumentId = crypto.randomUUID();
      window.__draftRestored = false;
      window.addEventListener('pageshow', event => { if (event.persisted) window.__draftRestored = true; });
    });
    await context.route('**/draft-away.html', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Away</title><h1>Away</h1>' }));
    await boot(page, { theme: testInfo.project.metadata.theme });
    const identity = await page.evaluate(() => window.__draftDocumentId);
    const waiting = await context.newPage();
    await waiting.clock.setFixedTime(new Date(FIXED_NOW));
    await waiting.goto('/#/plan/plan-1/board');
    await expect(waiting.getByRole('status', { name: 'Read-only workspace', exact: true })).toContainText('Another tab');

    await page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true }).click();
    if (failedSave) await page.evaluate(() => {
      const nativeTransaction = IDBDatabase.prototype.transaction;
      window.__draftOriginalTransaction = nativeTransaction;
      window.__draftOriginalSetItem = Storage.prototype.setItem;
      IDBDatabase.prototype.transaction = function(...args) {
        const transaction = nativeTransaction.apply(this, args);
        if (args[1] === 'readwrite') queueMicrotask(() => transaction.abort());
        return transaction;
      };
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key.startsWith('planner_final_v1:')) throw new DOMException('Deliberate focused-draft quota failure', 'QuotaExceededError');
        return original.call(this, key, value);
      };
    });
    const fieldName = failedSave ? 'Description' : 'Task title';
    const draft = failedSave ? 'Unsaved focused description from tab A' : 'Focused title from tab A';
    const input = page.getByRole('textbox', { name: fieldName, exact: true });
    await input.fill(draft);
    await expect(input).toBeFocused();
    if (readerUnavailable) await page.evaluate(() => {
      const original = IDBDatabase.prototype.transaction;
      window.__denyDraftReads = true;
      IDBDatabase.prototype.transaction = function(...args) {
        if (args[1] === 'readonly' && window.__draftRestored && window.__denyDraftReads) throw new DOMException('Deliberate reader storage denial', 'SecurityError');
        return original.apply(this, args);
      };
    });
    await page.goto('/draft-away.html');
    // A failed checkpoint falls back to the acknowledged head automatically;
    // successful checkpoints still transfer the focused text to the new owner.
    await expect(waiting.getByRole('status', { name: 'Read-only workspace', exact: true })).toHaveCount(0);

    const originalTitle = failedSave ? 'Acceptance task 1' : draft;
    expect((await readStoredWorkspace(waiting)).state.tasks['task-1'].title).toBe(originalTitle);
    if (failedSave) expect((await readStoredWorkspace(waiting)).state.tasks['task-1'].description).toBe('Description 1');
    await waiting.getByRole('button', { name: `Open task: ${originalTitle}`, exact: true }).click();
    await waiting.getByRole('textbox', { name: 'Task title', exact: true }).fill('Newer saved title from tab B');
    await waiting.getByRole('textbox', { name: 'Description', exact: true }).fill('Newer saved description from tab B');
    await waiting.keyboard.press('Escape');
    await expect.poll(async () => (await readStoredWorkspace(waiting)).state.tasks['task-1'].description).toBe('Newer saved description from tab B');

    await page.goBack({ waitUntil: 'commit' });
    const restored = await page.evaluate(() => ({ identity: window.__draftDocumentId, persisted: window.__draftRestored }));
    expect(restored).toEqual({ identity, persisted: true });
    await testInfo.attach('focused-draft-bfcache', { body: JSON.stringify({ failedSave, readerUnavailable, ...restored, browser: context.browser().version() }, null, 2), contentType: 'application/json' });
    await expect(page.getByRole('status', { name: 'Read-only workspace', exact: true })).toContainText('Another tab');
    // Recovery must be reachable while the other tab still owns editing. A
    // waiting reader might never acquire the lock during this session.
    const exporting = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export copy 1', exact: true }).click();
    const recovered = JSON.parse(await readDownload(await exporting));
    expect(recovered.version).toBe(6);
    expect(recovered.state.tasks['task-1'][failedSave ? 'description' : 'title']).toBe(draft);
    await expect(page.getByRole('status', { name: 'Read-only workspace', exact: true })).toContainText('Another tab');
    if (readerUnavailable) await page.evaluate(() => { window.__denyDraftReads = false; });
    if (failedSave) await page.evaluate(() => { IDBDatabase.prototype.transaction = window.__draftOriginalTransaction; Storage.prototype.setItem = window.__draftOriginalSetItem; });
    await waiting.close({ runBeforeUnload: true });
    await expect(page.getByRole('status', { name: 'Read-only workspace', exact: true })).toHaveCount(0);
    const currentTitle = page.getByRole('textbox', { name: 'Task title', exact: true });
    if (!await currentTitle.isVisible()) await page.getByRole('button', { name: 'Open task: Newer saved title from tab B', exact: true }).click();
    await expect(currentTitle).toHaveValue('Newer saved title from tab B');
    await expect(page.getByRole('textbox', { name: 'Description', exact: true })).toHaveValue('Newer saved description from tab B');
    await page.keyboard.press('Escape');
    expect((await readStoredWorkspace(page)).state.tasks['task-1'].title).toBe('Newer saved title from tab B');
    expect((await readStoredWorkspace(page)).state.tasks['task-1'].description).toBe('Newer saved description from tab B');
  });
}
