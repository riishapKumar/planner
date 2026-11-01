import { test, expect, boot } from './fixtures.js';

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
}
