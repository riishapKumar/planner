import { test, expect, boot, tabTo } from './fixtures.js';

test('plain workspace shortcuts cannot switch the task inside its editor', async ({ page }, testInfo) => {
  await boot(page, { theme: testInfo.project.metadata.theme });
  const count = await page.getByRole('button', { name: /^Open task:/ }).count();
  await page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true }).click();
  await tabTo(page, page.getByRole('button', { name: 'Close task details', exact: true }));
  await page.keyboard.press('n');
  await expect(page.getByRole('textbox', { name: 'Task title', exact: true })).toHaveValue('Acceptance task 1');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /^Open task:/ })).toHaveCount(count);
});

test('deletion confirmation keeps its target while workspace shortcuts are pressed', async ({ page }, testInfo) => {
  await boot(page, { theme: testInfo.project.metadata.theme });
  await page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true }).click();
  await page.getByRole('button', { name: 'Delete task', exact: true }).click();
  const confirmation = page.getByRole('dialog', { name: 'Delete task?', exact: true });
  await expect(confirmation.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
  await page.keyboard.press('n');
  await expect(confirmation).toContainText('"Acceptance task 1" will be permanently deleted.');
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Task title', exact: true })).toHaveValue('Acceptance task 1');
});

test('workspace task creation shortcut remains available on the board', async ({ page }, testInfo) => {
  await boot(page, { theme: testInfo.project.metadata.theme });
  await page.keyboard.press('n');
  await expect(page.getByRole('textbox', { name: 'Task title', exact: true })).toHaveValue('New Task');
});
