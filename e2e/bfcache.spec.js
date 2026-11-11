import { test, expect, boot, FIXED_NOW, readDownload, readStoredWorkspace } from './fixtures.js';
import process from 'node:process';

// Playwright normally disables Chromium's back/forward cache. Remove only that
// default so this suite exercises an actual cached document, not a synthetic
// pageshow event. The persisted flag and document identity below are mandatory.
test.use({ channel: process.env.BFCACHE_CHANNEL || 'chromium', launchOptions: { ignoreDefaultArgs: ['--disable-back-forward-cache'] } });
test.skip(({ browserName }) => browserName !== 'chromium', 'This probe specifically exercises Chromium BFCache.');

test('a real BFCache restore cannot revive a stale writer over the current saved workspace', async ({ page, context }, testInfo) => {
  const protocol = await context.newCDPSession(page);
  await protocol.send('Page.enable');
  const cacheMisses = [];
  protocol.on('Page.backForwardCacheNotUsed', event => cacheMisses.push(event));
  await page.addInitScript(() => {
    window.__lifecycle = [];
    window.__documentIdentity = crypto.randomUUID();
    for (const type of ['pageshow', 'pagehide']) {
      window.addEventListener(type, event => window.__lifecycle.push({ type, persisted: event.persisted }));
    }
  });
  await context.route('**/phase0-away.html', route => route.fulfill({
    status: 200, contentType: 'text/html', body: '<!doctype html><html><head><title>Away</title></head><body><h1>Away from Planner</h1></body></html>',
  }));
  await boot(page, { theme: testInfo.project.metadata.theme });
  const originalIdentity = await page.evaluate(() => window.__documentIdentity);
  const waiting = await context.newPage();
  await waiting.clock.setFixedTime(new Date(FIXED_NOW));
  await waiting.goto('/#/plan/plan-1/board');
  await expect(waiting.getByRole('status', { name: 'Read-only workspace' })).toContainText('Another tab is editing');

  await page.goto('/phase0-away.html');
  await expect(waiting.getByRole('status', { name: 'Read-only workspace', exact: true })).toHaveCount(0);
  await expect(waiting.getByRole('button', { name: 'More options', exact: true })).toBeEnabled();
  await waiting.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true }).click();
  await waiting.getByLabel('Task title', { exact: true }).fill('Saved while the first tab was cached');
  await waiting.keyboard.press('Escape');
  await expect.poll(async () => (await readStoredWorkspace(waiting)).state.tasks['task-1'].title).toBe('Saved while the first tab was cached');

  await page.goBack({ waitUntil: 'commit' });
  const restored = await page.evaluate(() => ({ identity: window.__documentIdentity, events: window.__lifecycle, reasons: performance.getEntriesByType('navigation')[0]?.notRestoredReasons }));
  await testInfo.attach('real-bfcache-lifecycle', { body: JSON.stringify({ ...restored, cacheMisses, channel: process.env.BFCACHE_CHANNEL || 'chromium', browserVersion: context.browser().version() }, null, 2), contentType: 'application/json' });
  expect(restored.identity, 'Back navigation must restore the same document rather than reload it').toBe(originalIdentity);
  expect(restored.events.some(event => event.type === 'pageshow' && event.persisted), 'The browser must report an actual BFCache restore').toBe(true);
  await expect(page.getByRole('status', { name: 'Read-only workspace' })).toContainText('Another tab is editing');
  await expect(page.getByRole('button', { name: 'More options', exact: true }).click({ timeout: 700 })).rejects.toThrow(/Timeout/);
  await page.goto('/phase0-away.html');
  await expect.poll(async () => (await readStoredWorkspace(waiting)).state.tasks['task-1'].title).toBe('Saved while the first tab was cached');
  await page.goBack({ waitUntil: 'commit' });
  await expect(page.getByRole('status', { name: 'Read-only workspace' })).toContainText('Another tab is editing');
  await waiting.close({ runBeforeUnload: true });
  await expect(page.getByRole('status', { name: 'Read-only workspace', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'More options', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Open task: Saved while the first tab was cached', exact: true })).toBeVisible();
  expect((await readStoredWorkspace(page)).state.tasks['task-1'].title).toBe('Saved while the first tab was cached');
});

test('real BFCache restoration keeps failed-release edits exportable while loading the current saved workspace', async ({ page, context, expectedErrors }, testInfo) => {
  expectedErrors.push(/Planner: failed to save/);
  await page.addInitScript(() => {
    window.__documentIdentity = crypto.randomUUID();
    window.__restoredFromCache = false;
    window.addEventListener('pageshow', event => { if (event.persisted) window.__restoredFromCache = true; });
  });
  await context.route('**/phase0-away.html', route => route.fulfill({
    status: 200, contentType: 'text/html', body: '<!doctype html><html><head><title>Away</title></head><body><h1>Away from Planner</h1></body></html>',
  }));
  await boot(page, { theme: testInfo.project.metadata.theme });
  const originalIdentity = await page.evaluate(() => window.__documentIdentity);
  const waiting = await context.newPage();
  await waiting.clock.setFixedTime(new Date(FIXED_NOW));
  await waiting.goto('/#/plan/plan-1/board');
  await expect(waiting.getByRole('status', { name: 'Read-only workspace' })).toContainText('Another tab is editing');
  await page.evaluate(() => {
    const nativeTransaction = IDBDatabase.prototype.transaction;
    const nativeSetItem = Storage.prototype.setItem;
    window.__bfcacheOriginalTransaction = nativeTransaction;
    window.__bfcacheOriginalSetItem = nativeSetItem;
    IDBDatabase.prototype.transaction = function(...args) {
      const transaction = nativeTransaction.apply(this, args);
      if (args[1] === 'readwrite') queueMicrotask(() => transaction.abort());
      return transaction;
    };
    Storage.prototype.setItem = function(key, value) {
      if (key.startsWith('planner_final_v1:')) throw new DOMException('Induced final-journal quota failure', 'QuotaExceededError');
      return nativeSetItem.call(this, key, value);
    };
  });
  await page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true }).click();
  await page.getByLabel('Task title', { exact: true }).fill('Unsaved task retained through BFCache');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Export current workspace', exact: true })).toBeVisible();
  await page.goto('/phase0-away.html');
  await expect(waiting.getByRole('status', { name: 'Read-only workspace', exact: true })).toBeVisible();
  await waiting.getByRole('button', { name: 'Recover last saved workspace', exact: true }).click();
  await waiting.getByRole('dialog', { name: 'Recover last saved workspace?', exact: true }).getByRole('button', { name: 'Recover saved workspace', exact: true }).click();
  await expect(waiting.getByRole('status', { name: 'Read-only workspace', exact: true })).toHaveCount(0);
  await waiting.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true }).click();
  await waiting.getByLabel('Task title', { exact: true }).fill('Newer saved task from the second tab');
  await waiting.keyboard.press('Escape');
  await expect.poll(async () => (await readStoredWorkspace(waiting)).state.tasks['task-1'].title).toBe('Newer saved task from the second tab');
  await page.goBack({ waitUntil: 'commit' });
  const restored = await page.evaluate(() => ({ identity: window.__documentIdentity, persisted: window.__restoredFromCache }));
  await testInfo.attach('real-bfcache-unsaved-copy', { body: JSON.stringify({ ...restored, channel: process.env.BFCACHE_CHANNEL || 'chromium', browserVersion: context.browser().version() }, null, 2), contentType: 'application/json' });
  expect(restored.identity).toBe(originalIdentity);
  expect(restored.persisted, 'This must exercise a real cached document, not a fresh load').toBe(true);
  await expect(page.getByRole('status', { name: 'Read-only workspace' })).toContainText('Another tab is editing');
  const exportCopy = page.getByRole('button', { name: 'Export unsaved workspace 1', exact: true });
  await expect(exportCopy).toBeVisible();
  const downloading = page.waitForEvent('download');
  await exportCopy.click();
  const download = await downloading;
  const payload = JSON.parse(await readDownload(download));
  expect(payload.version).toBe(6);
  expect(payload.state.tasks['task-1'].title).toBe('Unsaved task retained through BFCache');
  await expect(page.getByRole('status', { name: 'Read-only workspace', exact: true })).toContainText('Another tab is editing');
  await expect(page.getByRole('button', { name: 'More options', exact: true }).click({ timeout: 700 })).rejects.toThrow(/Timeout/);
  await page.evaluate(() => {
    IDBDatabase.prototype.transaction = window.__bfcacheOriginalTransaction;
    Storage.prototype.setItem = window.__bfcacheOriginalSetItem;
  });
  await waiting.close({ runBeforeUnload: true });
  await expect(page.getByRole('status', { name: 'Read-only workspace', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open task: Newer saved task from the second tab', exact: true })).toBeVisible();
  await expect(exportCopy).toBeVisible();
  expect((await readStoredWorkspace(page)).state.tasks['task-1'].title).toBe('Newer saved task from the second tab');
});
