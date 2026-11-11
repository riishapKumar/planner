import { test, expect, boot, workspace, openOptions } from './fixtures.js';

async function openNavigation(page, name) {
  const menu = page.getByRole('button', { name: 'Open menu', exact: true });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole('button', { name, exact: true }).click();
}

test('touch users can discover and select cards before any hover or keyboard focus', async ({ page, isMobile }, testInfo) => {
  test.skip(!isMobile, 'The touch discoverability reproduction uses an emulated touch context.');
  await boot(page, { theme: testInfo.project.metadata.theme });
  const selection = page.getByRole('button', { name: 'Select Acceptance task 1', exact: true });
  const opacityBeforeTouch = await selection.evaluate(el => getComputedStyle(el).opacity);
  await selection.tap();
  await expect(page.getByText('1 selected', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Deselect Acceptance task 1', exact: true })).toBeVisible();
  await testInfo.attach('first-touch-selection', { body: JSON.stringify({ opacityBeforeTouch, selectionWorked: true }, null, 2), contentType: 'application/json' });
  expect(opacityBeforeTouch, 'A touch-only user needs a visible entry point before selecting').toBe('1');
});

test('touch bulk action controls remain inside the viewport and complete can be undone', async ({ page, isMobile }, testInfo) => {
  test.skip(!isMobile, 'This regression checks the narrow touch bulk-action bar.');
  await page.setViewportSize({ width: 320, height: 844 });
  await boot(page, { theme: testInfo.project.metadata.theme });
  await page.getByRole('button', { name: 'Select Acceptance task 1', exact: true }).tap();
  await page.getByRole('button', { name: 'Select Acceptance task 2', exact: true }).tap();
  await expect(page.getByText('2 selected', { exact: true })).toBeVisible();
  const controls = [
    page.getByRole('button', { name: 'Complete', exact: true }),
    page.getByRole('button', { name: 'Archive', exact: true }),
    page.getByRole('combobox', { name: 'Move selected tasks to bucket', exact: true }),
    page.getByRole('button', { name: 'Delete', exact: true }),
    page.getByRole('button', { name: 'Clear selection', exact: true }),
  ];
  const bounds = [];
  for (const control of controls) {
    const box = await control.boundingBox();
    bounds.push({ name: await control.getAttribute('aria-label') || await control.textContent(), ...box });
  }
  await testInfo.attach('touch-bulk-control-bounds', { body: JSON.stringify(bounds, null, 2), contentType: 'application/json' });
  for (const box of bounds) {
    expect(box.x, `${box.name} must not be clipped at the left edge`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, `${box.name} must not be clipped at the right edge`).toBeLessThanOrEqual(320);
  }
  await controls[0].tap();
  await expect(page.getByText('2 selected', { exact: true })).toHaveCount(0);
  await openOptions(page, 'Undo');
  await page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true }).tap();
  await expect(page.getByRole('button', { name: 'Mark task complete', exact: true })).toBeVisible();
});

test('Escape dismisses the header overflow and returns focus to its trigger', async ({ page }, testInfo) => {
  await boot(page, { theme: testInfo.project.metadata.theme });
  const trigger = page.getByRole('button', { name: 'More options', exact: true });
  await trigger.click();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();
});

test('management dialogs opened from overflow restore the stable header trigger', async ({ page }, testInfo) => {
  await boot(page, { theme: testInfo.project.metadata.theme });
  const trigger = page.getByRole('button', { name: 'More options', exact: true });
  await openOptions(page, 'Manage labels');
  const dialog = page.getByRole('dialog', { name: 'Labels', exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await expect(trigger).toBeFocused();
});

test('Escape dismisses the mobile navigation drawer', async ({ page, isMobile }, testInfo) => {
  test.skip(!isMobile, 'The mobile drawer is not present on desktop.');
  await boot(page, { theme: testInfo.project.metadata.theme });
  const trigger = page.getByRole('button', { name: 'Open menu', exact: true });
  await trigger.tap();
  await expect(page.getByRole('dialog', { name: 'Plans navigation', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Plans navigation', exact: true })).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('resizing an open mobile drawer to desktop removes its modal focus trap', async ({ page, isMobile }, testInfo) => {
  test.skip(isMobile, 'Desktop window resizing tests the breakpoint transition.');
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page, { theme: testInfo.project.metadata.theme });
  await page.getByRole('button', { name: 'Open menu', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Plans navigation', exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(page.getByRole('dialog', { name: 'Plans navigation', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Schedule', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Month calendar', exact: true })).toBeVisible();
});

test('My Tasks exposes completed tasks beyond the first twenty', async ({ page }, testInfo) => {
  const data = workspace(testInfo.project.metadata.theme === 'dark');
  const prototype = data.state.tasks['task-1'];
  data.state.tasks = Object.fromEntries(Array.from({ length: 25 }, (_, index) => {
    const number = index + 1;
    const task = { ...prototype, id: `completed-${number}`, title: `Completed audit task ${number}`, completed: true, order: index,
      updatedAt: `2028-02-${String(26 - number).padStart(2, '0')}T20:00:00.000Z` };
    return [task.id, task];
  }));
  await boot(page, { theme: testInfo.project.metadata.theme, data });
  await openNavigation(page, 'My Tasks');
  await expect(page.getByRole('button', { name: 'Open task: Completed audit task 25', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Show.*completed tasks/ })).toBeVisible();
  await page.getByRole('button', { name: /Show.*completed tasks/ }).click();
  await page.getByRole('button', { name: 'Open task: Completed audit task 25', exact: true }).click();
  await expect(page.getByLabel('Task title', { exact: true })).toHaveValue('Completed audit task 25');
});

test('My Tasks distinguishes filtered results from an empty workspace', async ({ page }, testInfo) => {
  await boot(page, { theme: testInfo.project.metadata.theme });
  await openNavigation(page, 'My Tasks');
  await page.getByRole('textbox', { name: 'Search tasks', exact: true }).fill('unmatchable audit search');
  await expect(page.getByRole('heading', { name: 'No tasks match your filters', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true })).toBeVisible();
});

test('search shortcut stays inside an open dialog and still focuses search on the board', async ({ page }, testInfo) => {
  await boot(page, { theme: testInfo.project.metadata.theme });
  await page.keyboard.press('Control+/');
  await expect(page.getByRole('textbox', { name: 'Search tasks', exact: true })).toBeFocused();
  await openOptions(page, 'Manage labels');
  const dialog = page.getByRole('dialog', { name: 'Labels', exact: true });
  const name = dialog.getByRole('textbox', { name: 'Label name', exact: true });
  await name.click();
  await page.keyboard.press('Control+/');
  await expect(name).toBeFocused();
});

test('Escape dismisses nested Board pickers, filters and mobile options one layer at a time', async ({ page, isMobile }, testInfo) => {
  await boot(page, { theme: testInfo.project.metadata.theme });
  const filter = page.getByRole('button', { name: /^Filter(?: \d+)?$/ });
  await filter.click();
  await expect(page.getByRole('button', { name: 'Close filters', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'From: none selected', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Choose from', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Choose from', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Close filters', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Close filters', exact: true })).toHaveCount(0);
  await expect(filter).toBeFocused();
  if (isMobile) {
    const options = page.getByRole('button', { name: 'Board options', exact: true });
    await options.tap();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Escape');
    await expect(options).toHaveAttribute('aria-expanded', 'false');
    await expect(options).toBeFocused();
  }
});

test('tablet touch can discover management edit actions without hover', async ({ page, isMobile }, testInfo) => {
  test.skip(!isMobile, 'The audit uses an emulated tablet touch context.');
  await page.setViewportSize({ width: 768, height: 1024 });
  await boot(page, { theme: testInfo.project.metadata.theme });
  const observations = [];
  for (const [panel, action, edit, field] of [
    ['Labels', 'Manage labels', 'Edit Acceptance label', 'Label name'],
    ['Priorities', 'Manage priorities', 'Edit Urgent', 'Priority name'],
    ['Team Members', null, 'Edit Alex Reviewer', 'Member full name'],
  ]) {
    if (action) await openOptions(page, action);
    else await page.getByRole('button', { name: 'Team members', exact: true }).tap();
    const dialog = page.getByRole('dialog', { name: panel, exact: true });
    const control = dialog.getByRole('button', { name: edit, exact: true });
    const effectiveOpacity = () => control.evaluate(el => {
      let value = 1;
      for (let node = el; node; node = node.parentElement) value *= Number(getComputedStyle(node).opacity);
      return value;
    });
    // Wait for the dialog's entry animation before measuring its controls.
    // The pre-fix hover-only wrapper remains at zero after that animation.
    await expect.poll(effectiveOpacity, { message: `${panel} edit must be discoverable without hover` }).toBe(1);
    const opacity = await effectiveOpacity();
    await control.tap();
    await expect(dialog.getByRole('textbox', { name: field, exact: true })).not.toHaveValue('');
    observations.push({ panel, opacity, touchEditingWorked: true });
    await dialog.getByRole('button', { name: 'Close dialog', exact: true }).tap();
  }
  await testInfo.attach('tablet-management-actions', { body: JSON.stringify(observations, null, 2), contentType: 'application/json' });
  for (const observation of observations) expect(observation.opacity, `${observation.panel} edit must be discoverable without hover`).toBe(1);
});
