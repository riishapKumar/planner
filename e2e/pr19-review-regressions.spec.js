import { chromium } from '@playwright/test';
import { test, expect, boot, workspace, FIXED_NOW, readStoredWorkspace, readDownload, tabTo } from './fixtures.js';

const JOURNAL_PREFIX = 'planner_final_v1:local-default:';

async function editable(page) {
  await expect(page.getByRole('status', { name: 'Read-only workspace', exact: true })).toHaveCount(0);
  const options = page.getByRole('button', { name: 'More options', exact: true });
  await expect(options).toBeVisible();
  await expect(options).toBeEnabled();
  expect(await options.evaluate(element => element.closest('[inert]') === null)).toBe(true);
}

async function repositorySummary(page) {
  return page.evaluate(prefix => new Promise((resolve, reject) => {
    const request = indexedDB.open('planner-workspaces');
    request.onupgradeneeded = () => request.transaction.abort();
    request.onerror = () => reject(request.error?.message || 'Cannot inspect workspace database');
    request.onsuccess = () => {
      const db = request.result;
      const names = [...db.objectStoreNames];
      const tx = db.transaction(names, 'readonly');
      const result = { stores: {}, journals: [] };
      for (const name of names) {
        result.stores[name] = [];
        const cursor = tx.objectStore(name).openCursor();
        cursor.onsuccess = () => {
          const entry = cursor.result;
          if (!entry) return;
          const value = entry.value;
          result.stores[name].push({
            id: value.id, token: value.token, status: value.status, workspaceId: value.workspaceId,
            generation: value.generation, savedSequence: value.savedSequence, dismissed: value.dismissed,
            checkpointSequence: value.checkpoint?.sequence,
            checkpointTitle: value.checkpoint?.wrapper?.state?.tasks?.['task-1']?.title,
            checkpointDescription: value.checkpoint?.wrapper?.state?.tasks?.['task-1']?.description,
            title: value.wrapper?.state?.tasks?.['task-1']?.title,
          });
          entry.continue();
        };
      }
      tx.oncomplete = () => {
        db.close();
        for (let index = 0; index < localStorage.length; index++) {
          const key = localStorage.key(index);
          if (key?.startsWith(prefix)) result.journals.push({ key, characters: localStorage.getItem(key)?.length });
        }
        resolve(result);
      };
      tx.onabort = () => { db.close(); reject(tx.error?.message || 'Cannot complete workspace inspection'); };
    };
  }), JOURNAL_PREFIX);
}

async function crashRenderer(page, context, testInfo) {
  const session = await context.newCDPSession(page);
  const crashed = page.waitForEvent('crash');
  let commandError = null;
  const command = session.send('Page.crash').catch(error => {
    commandError = error.message;
    if (!/crash|closed/i.test(error.message)) throw error;
  });
  await crashed;
  // Closing an already crashed target cannot run application pagehide cleanup.
  await page.close();
  await command;
  await testInfo.attach('real-renderer-crash', {
    body: JSON.stringify({ method: 'Page.crash', crashEventObserved: true, commandError }), contentType: 'application/json',
  });
}

async function successor(context) {
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date(FIXED_NOW));
  await page.goto('/#/plan/plan-1/board');
  return page;
}

function largeWorkspace(darkMode) {
  const data = workspace(darkMode);
  const template = data.state.tasks['task-1'];
  data.state.tasks = {};
  for (let index = 1; index <= 3600; index++) {
    const id = `task-${index}`;
    data.state.tasks[id] = {
      ...template, id, title: `Large task ${String(index).padStart(4, '0')}`,
      description: 'A useful description for a large local workspace. '.padEnd(400, 'x'),
      assigneeIds: [], labelIds: [], checklist: [], notesList: [], meeting: null, order: index - 1,
    };
  }
  // Search limits rendering, while migration/checkpoints/saves retain all 3600 tasks.
  data.state.filters.search = 'Large task 0001';
  return data;
}

test('a real renderer crash with no unsaved work reopens editable without a recovery decision', async ({ page, context, browserName }, testInfo) => {
  test.skip(browserName !== 'chromium', 'The actual renderer termination uses Chromium CDP Page.crash.');
  await boot(page, { theme: testInfo.project.metadata.theme });
  const before = await readStoredWorkspace(page);
  await crashRenderer(page, context, testInfo);
  const reopened = await successor(context);
  await testInfo.attach('after-clean-crash', { body: JSON.stringify({ repository: await repositorySummary(reopened), text: await reopened.locator('body').innerText() }), contentType: 'application/json' });
  await editable(reopened);
  expect(await readStoredWorkspace(reopened)).toEqual(before);
  await expect(reopened.getByRole('button', { name: /Recover .*workspace/ })).toHaveCount(0);
  await reopened.reload();
  await editable(reopened);
  await expect(reopened.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true })).toBeVisible();
});

test('a real renderer crash restores the latest durable focused checkpoint before the canonical autosave', async ({ page, context, browserName }, testInfo) => {
  test.skip(browserName !== 'chromium', 'The actual renderer termination uses Chromium CDP Page.crash.');
  await boot(page, { theme: testInfo.project.metadata.theme });
  await page.clock.pauseAt(new Date('2028-02-15T20:00:01.000Z'));
  await page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true }).click();
  const title = 'Focused title survives renderer termination';
  const description = 'Focused description survives from a validated durable checkpoint.';
  await page.getByRole('textbox', { name: 'Task title', exact: true }).fill(title);
  const editor = page.getByRole('textbox', { name: 'Description', exact: true });
  await editor.fill(description);
  await expect(editor).toBeFocused();
  // Advance checkpoint batching, while keeping the 300ms canonical save pending.
  await page.clock.runFor(100);
  await expect.poll(async () => (await repositorySummary(page)).stores.sessions.some(row => row.checkpointTitle === title && row.checkpointDescription === description)).toBe(true);
  expect((await readStoredWorkspace(page)).state.tasks['task-1'].description).toBe('Description 1');
  await testInfo.attach('acknowledged-focused-checkpoint', { body: JSON.stringify(await repositorySummary(page)), contentType: 'application/json' });
  await crashRenderer(page, context, testInfo);
  const reopened = await successor(context);
  await editable(reopened);
  await reopened.getByRole('button', { name: `Open task: ${title}`, exact: true }).click();
  await expect(reopened.getByRole('textbox', { name: 'Description', exact: true })).toHaveValue(description);
  await reopened.getByRole('button', { name: 'Close task details', exact: true }).click();
  await reopened.reload();
  await editable(reopened);
  const saved = await readStoredWorkspace(reopened);
  expect(saved.state.tasks['task-1']).toMatchObject({ title, description });
});

test('a 3600-task legacy workspace saves and reloads without a false storage alert', async ({ page }, testInfo) => {
  test.setTimeout(120000);
  const data = largeWorkspace(testInfo.project.metadata.theme === 'dark');
  const characters = JSON.stringify(data).length;
  expect(characters).toBeGreaterThan(2800000);
  expect(characters).toBeLessThan(3800000);
  await boot(page, { data, theme: testInfo.project.metadata.theme });
  expect(await page.evaluate(() => localStorage.getItem('planner_v1')?.length)).toBe(characters);
  await testInfo.attach('large-workspace-startup', { body: JSON.stringify({ legacyCharacters: characters, repository: await repositorySummary(page), alerts: await page.getByRole('alert').allTextContents() }), contentType: 'application/json' });
  await expect(page.getByRole('alert').filter({ hasText: /Changes aren't being saved|could not be saved/i })).toHaveCount(0);
  const title = 'Large task 0001 saved beyond the optional journal capacity';
  await page.getByRole('button', { name: 'Open task: Large task 0001', exact: true }).click();
  await page.getByRole('textbox', { name: 'Task title', exact: true }).fill(title);
  await page.getByRole('button', { name: 'Close task details', exact: true }).click();
  await expect.poll(async () => (await readStoredWorkspace(page)).state.tasks['task-1'].title).toBe(title);
  await expect(page.getByRole('alert').filter({ hasText: /Changes aren't being saved|could not be saved/i })).toHaveCount(0);
  await page.reload();
  await editable(page);
  await expect(page.getByRole('button', { name: `Open task: ${title}`, exact: true })).toBeVisible();
  const saved = await readStoredWorkspace(page);
  expect(Object.keys(saved.state.tasks)).toHaveLength(3600);
  expect(saved.state.tasks['task-1'].description).toHaveLength(400);
  await expect(page.getByRole('alert').filter({ hasText: /Changes aren't being saved|could not be saved/i })).toHaveCount(0);
  await testInfo.attach('large-workspace-retention', { body: JSON.stringify({ legacyCharacters: characters, taskCount: Object.keys(saved.state.tasks).length, repository: await repositorySummary(page) }), contentType: 'application/json' });
});

async function addRecoveryCopy(page, id, title) {
  const wrapper = await readStoredWorkspace(page);
  if (title) wrapper.state.tasks['task-1'].title = title;
  await page.evaluate(copy => new Promise((resolve, reject) => {
    const request = indexedDB.open('planner-workspaces');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('recoveries', 'readwrite');
      tx.objectStore('recoveries').put(copy);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), { id, workspaceId: 'local-default', kind: 'interrupted-session', reason: 'Earlier review fixture', createdAt: FIXED_NOW, wrapper });
}

async function addRetentionHistory(page) {
  return page.evaluate(prefix => new Promise((resolve, reject) => {
    const request = indexedDB.open('planner-workspaces');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(['heads', 'sessions', 'recoveries'], 'readwrite');
      const journals = [];
      const head = tx.objectStore('heads').get('local-default');
      head.onsuccess = () => {
        const current = tx.objectStore('sessions').get(head.result.session);
        current.onsuccess = () => {
          const session = current.result;
          for (let index = 0; index < 25; index++) {
            const token = `review-ended-${index}`;
            tx.objectStore('sessions').put({
              ...session, id: token, token, status: 'sealed', finalSequence: session.savedSequence,
              endedAt: Date.now() - index, checkpoint: { sequence: session.savedSequence, wrapper: head.result.wrapper },
            });
            if (index < 12) journals.push({ key: `${prefix}${token}`, value: JSON.stringify({
              protocol: 1, final: true, workspaceId: 'local-default', token,
              generation: session.generation, baseRevision: session.baseRevision,
              sequence: session.savedSequence, wrapper: head.result.wrapper,
            }) });
          }
          for (let index = 0; index < 12; index++) {
            const wrapper = structuredClone(head.result.wrapper);
            wrapper.state.tasks['task-1'].title = `Earlier retained history ${index}`;
            tx.objectStore('recoveries').put({ id: `review-active-${index}`, workspaceId: 'local-default',
              kind: 'interrupted-session', sourceKey: `review-history-${index}`, ordinal: index + 151,
              createdAt: Date.now() - index, wrapper });
          }
          for (let index = 0; index < 150; index++) tx.objectStore('recoveries').put({
            id: `review-dismissed-${index}`, workspaceId: 'local-default', kind: 'interrupted-session',
            sourceKey: `review-dismissed-source-${index}`, ordinal: index + 1, createdAt: Date.now() - index,
            dismissedAt: Date.now() - index, dismissed: true,
          });
        };
      };
      tx.oncomplete = () => {
        db.close();
        for (const journal of journals) localStorage.setItem(journal.key, journal.value);
        resolve();
      };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), JOURNAL_PREFIX);
}

function boundedRetention(summary) {
  const sessions = summary.stores.sessions;
  const ended = sessions.filter(row => row.status !== 'open');
  expect(sessions.filter(row => row.status === 'open')).toHaveLength(1);
  expect(ended.length).toBeLessThanOrEqual(20);
  expect(ended.every(row => row.checkpointSequence === undefined)).toBe(true);
  expect(summary.stores.recoveries.filter(row => !row.dismissed).length).toBeLessThanOrEqual(10);
  expect(summary.stores.recoveries.filter(row => row.dismissed).length).toBeLessThanOrEqual(100);
  expect(summary.journals.length).toBeLessThanOrEqual(1);
}

test('repeated real interruptions keep journals and recovery history within documented bounds', async ({ page, context, browserName }, testInfo) => {
  test.skip(browserName !== 'chromium', 'The actual repeated renderer terminations use Chromium CDP Page.crash.');
  test.setTimeout(120000);
  await boot(page, { theme: testInfo.project.metadata.theme });
  await addRetentionHistory(page);
  await testInfo.attach('history-before-pruning', { body: JSON.stringify(await repositorySummary(page)), contentType: 'application/json' });
  // Native acquisition must prune valid historical data, rather than requiring
  // dozens of expensive renderer crashes merely to exceed the retention caps.
  await page.reload();
  await editable(page);
  const observations = [await repositorySummary(page)];
  boundedRetention(observations[0]);
  let current = page;
  for (let interruption = 0; interruption < 4; interruption++) {
    await crashRenderer(current, context, testInfo);
    current = await successor(context);
    await editable(current);
    const summary = await repositorySummary(current);
    observations.push(summary);
    boundedRetention(summary);
    expect((await readStoredWorkspace(current)).state.tasks['task-1'].title).toBe('Acceptance task 1');
  }
  await current.reload();
  await editable(current);
  boundedRetention(await repositorySummary(current));
  await testInfo.attach('bounded-after-four-interruptions', { body: JSON.stringify(observations), contentType: 'application/json' });
});

test('a recovery copy identical to the current workspace is hidden after reload', async ({ page }, testInfo) => {
  await boot(page, { theme: testInfo.project.metadata.theme });
  await addRecoveryCopy(page, 'review-identical-copy');
  await page.reload();
  await editable(page);
  // Match the old wording as well so the baseline proves the unwanted copy.
  await expect(page.getByRole('button', { name: /^Export (?:unsaved workspace|copy) \d+$/ })).toHaveCount(0);
  await expect(page.getByRole('alert').filter({ hasText: /Earlier (?:edits|workspace copies)/ })).toHaveCount(0);
  await page.reload();
  await editable(page);
  await expect(page.getByRole('button', { name: /^Export copy \d+$/ })).toHaveCount(0);
});

test('an earlier copy can be exported and dismissed without reappearing after reload', async ({ page }, testInfo) => {
  await boot(page, { theme: testInfo.project.metadata.theme });
  const title = 'Earlier copy retained for explicit recovery';
  await addRecoveryCopy(page, 'review-distinct-copy', title);
  await page.reload();
  await editable(page);
  const copy = page.getByRole('button', { name: /^Export copy \d+$/ });
  await expect(copy).toHaveCount(1);
  const pending = page.waitForEvent('download');
  await copy.click();
  const downloaded = JSON.parse(await readDownload(await pending));
  expect(downloaded.state.tasks['task-1'].title).toBe(title);
  // An already exported copy can be dismissed without another confirmation.
  await page.getByRole('button', { name: /^Dismiss copy \d+$/ }).click();
  await expect(copy).toHaveCount(0);
  expect((await readStoredWorkspace(page)).state.tasks['task-1'].title).toBe('Acceptance task 1');
  await page.reload();
  await editable(page);
  await expect(copy).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Dismiss copy \d+$/ })).toHaveCount(0);
  await testInfo.attach('dismissed-copy-after-reload', { body: JSON.stringify(await repositorySummary(page)), contentType: 'application/json' });
});

test('non-localhost plain HTTP stays read-only with export and reload instead of crashing', async ({ browserName, baseURL }, testInfo) => {
  test.skip(browserName !== 'chromium', 'The actual insecure origin uses Chromium host-resolver rules.');
  const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP planner.test 127.0.0.1', '--no-proxy-server'] });
  try {
    const context = await browser.newContext({
      viewport: testInfo.project.use.viewport, isMobile: !!testInfo.project.use.isMobile,
      hasTouch: !!testInfo.project.use.hasTouch, colorScheme: testInfo.project.metadata.theme,
      locale: 'en-US', timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', acceptDownloads: true,
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    await page.addInitScript(data => { if (!localStorage.getItem('planner_v1')) localStorage.setItem('planner_v1', JSON.stringify(data)); }, workspace(testInfo.project.metadata.theme === 'dark'));
    const url = new URL(baseURL);
    url.hostname = 'planner.test';
    await page.goto(url.href);
    expect(await page.evaluate(() => window.isSecureContext)).toBe(false);
    for (let launch = 0; launch < 2; launch++) {
      await testInfo.attach(`insecure-origin-launch-${launch + 1}`, { body: await page.screenshot(), contentType: 'image/png' });
      await testInfo.attach(`insecure-origin-state-${launch + 1}`, { body: JSON.stringify({
        ...await page.evaluate(() => ({ secureContext: window.isSecureContext, randomUUID: typeof crypto.randomUUID, webLocks: typeof navigator.locks })),
        text: await page.locator('body').innerText(), errors,
      }), contentType: 'application/json' });
      await expect(page.getByRole('heading', { name: 'Something went wrong', exact: true })).toHaveCount(0);
      await expect(page.getByRole('status', { name: 'Read-only workspace', exact: true })).toBeVisible();
      const exportButton = page.getByRole('button', { name: 'Export legacy raw data', exact: true });
      await tabTo(page, exportButton);
      await expect(exportButton).toBeFocused();
      expect(await exportButton.evaluate(element => element.closest('[inert]') === null)).toBe(true);
      const pending = page.waitForEvent('download');
      await exportButton.click();
      expect(JSON.parse(await readDownload(await pending)).state.plans['plan-1'].name).toBe('Acceptance plan');
      if (launch === 0) await page.reload();
    }
    expect(errors).toEqual([]);
    await testInfo.attach('actual-insecure-origin', { body: JSON.stringify({ origin: url.origin, secureContext: false, errors }), contentType: 'application/json' });
  } finally { await browser.close(); }
});
