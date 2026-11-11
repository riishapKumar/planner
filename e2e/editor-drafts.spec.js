import { test, expect, boot, openOptions, readDownload, readStoredWorkspace } from './fixtures.js';

async function openEditor(page, theme) {
  await boot(page, { theme });
  await page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Task: Acceptance task 1', exact: true })).toBeVisible();
}

for (const field of ['Task title', 'Description']) {
  test(`a focused ${field.toLowerCase()} survives reload without blur`, async ({ page }, testInfo) => {
    await openEditor(page, testInfo.project.metadata.theme);
    const input = page.getByRole('textbox', { name: field, exact: true });
    const changed = `Focused ${field.toLowerCase()} must survive reload`;
    await input.fill(changed);
    await expect(input).toBeFocused();
    // Deliberately cross the documented 300ms save debounce with focus left in
    // the input. This is the regression's timing condition, not a readiness fix.
    await page.waitForTimeout(650);
    await expect(input).toBeFocused();
    await page.reload();
    await expect(page.getByRole('textbox', { name: field, exact: true })).toHaveValue(changed);
  });

  test(`a focused ${field.toLowerCase()} survives immediate navigation and back`, async ({ page, context }, testInfo) => {
    await context.route('**/draft-away.html', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Away</title><h1>Away</h1>' }));
    await openEditor(page, testInfo.project.metadata.theme);
    const input = page.getByRole('textbox', { name: field, exact: true });
    const changed = `Immediate navigation keeps focused ${field.toLowerCase()}`;
    await input.fill(changed);
    await expect(input).toBeFocused();
    // No debounce wait: pagehide must synchronously capture text before release.
    await page.goto('/draft-away.html');
    await page.goBack({ waitUntil: 'commit' });
    await expect(page.getByRole('textbox', { name: field, exact: true })).toHaveValue(changed);
    const key = field === 'Task title' ? 'title' : 'description';
    await expect.poll(async () => (await readStoredWorkspace(page)).state.tasks['task-1'][key]).toBe(changed);
  });
}

test('failed saves expose focused text in a reachable editor backup', async ({ page, expectedErrors }, testInfo) => {
  expectedErrors.push(/Planner: failed to save/);
  await openEditor(page, testInfo.project.metadata.theme);
  await page.evaluate(() => {
    const nativeTransaction = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function(...args) {
      const transaction = nativeTransaction.apply(this, args);
      if (args[1] === 'readwrite') queueMicrotask(() => transaction.abort());
      return transaction;
    };
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key.startsWith('planner_final_v1:')) throw new DOMException('Deliberate draft quota failure', 'QuotaExceededError');
      return original.call(this, key, value);
    };
  });
  await page.getByRole('textbox', { name: 'Task title', exact: true }).fill('Export the focused title');
  const description = page.getByRole('textbox', { name: 'Description', exact: true });
  await description.fill('Export this still-focused description');
  await expect(description).toBeFocused();
  const drawer = page.getByRole('dialog', { name: /^Task:/ });
  const warning = drawer.getByRole('alert');
  await expect(warning).toBeVisible();
  await expect(warning).toContainText(/unsaved|aren't being saved|not saved/i);
  const downloading = page.waitForEvent('download');
  await warning.getByRole('button', { name: 'Export current workspace', exact: true }).click();
  const backup = JSON.parse(await readDownload(await downloading));
  expect(backup.version).toBe(6);
  expect(backup.state.tasks['task-1'].title).toBe('Export the focused title');
  expect(backup.state.tasks['task-1'].description).toBe('Export this still-focused description');
  expect((await readStoredWorkspace(page)).state.tasks['task-1'].description).toBe('Description 1');
});

test('text typing commits as one undo group and stale drafts cannot reapply after undo', async ({ page }, testInfo) => {
  await openEditor(page, testInfo.project.metadata.theme);
  const input = page.getByRole('textbox', { name: 'Task title', exact: true });
  await input.fill('');
  await input.pressSequentially('One grouped text edit');
  await input.press('Enter');
  await page.keyboard.press('Escape');
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  if (await undo.isVisible()) await undo.click();
  else await openOptions(page, 'Undo');
  await expect(page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true })).toBeVisible();
  await expect.poll(async () => (await readStoredWorkspace(page)).state.tasks['task-1'].title).toBe('Acceptance task 1');
  const redo = page.getByRole('button', { name: 'Redo', exact: true });
  if (await redo.isVisible()) await redo.click();
  else await openOptions(page, 'Redo');
  await expect(page.getByRole('button', { name: 'Open task: One grouped text edit', exact: true })).toBeVisible();
  await expect.poll(async () => (await readStoredWorkspace(page)).state.tasks['task-1'].title).toBe('One grouped text edit');
});
