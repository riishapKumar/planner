import { test, expect, boot, workspace, tabTo } from './fixtures.js';

test('Tab exposes an old Gantt task instead of hiding its focused bar behind the sticky names', async ({ page }, testInfo) => {
  const data = workspace(testInfo.project.metadata.theme === 'dark');
  data.state.tasks['task-1'].startDate = '2027-12-01';
  data.state.tasks['task-1'].dueDate = '2027-12-01';
  await boot(page, { view: 'gantt', data });
  const chart = page.getByRole('region', { name: 'Gantt timeline' });
  await expect.poll(() => chart.evaluate(element => element.scrollLeft)).toBeGreaterThan(500);
  const bar = page.getByRole('button', { name: 'Open timeline task: Acceptance task 1', exact: true });
  await tabTo(page, bar);
  await expect(bar).toBeFocused();
  const geometry = await bar.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    const row = element.closest('[data-gantt-task]');
    const names = row.children[0].getBoundingClientRect();
    const chart = element.closest('[aria-label="Gantt timeline"]').getBoundingClientRect();
    const center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    const hit = document.elementFromPoint(center.x, center.y);
    return {
      left: bounds.left, right: bounds.right, namesRight: names.right,
      top: bounds.top, bottom: bounds.bottom, chartTop: chart.top, chartRight: chart.right,
      centerUnobscured: hit === element || element.contains(hit),
      hitLabel: hit?.closest('button')?.getAttribute('aria-label'),
    };
  });
  await testInfo.attach('gantt-focused-task-hit-test', { body: JSON.stringify(geometry, null, 2), contentType: 'application/json' });
  expect(geometry.left, 'The focused task bar must clear the sticky task-name column').toBeGreaterThanOrEqual(geometry.namesRight);
  expect(geometry.right).toBeLessThanOrEqual(geometry.chartRight);
  expect(geometry.centerUnobscured, 'A keyboard-focused bar must actually be visible above the sticky cells').toBe(true);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Task: Acceptance task 1', exact: true })).toBeVisible();
});

test('Schedule keeps keyboard focus in the active task list after archiving its opener', async ({ page, isMobile }, testInfo) => {
  const data = workspace(testInfo.project.metadata.theme === 'dark');
  delete data.state.tasks['task-5'];
  await boot(page, { view: 'schedule', data });
  let surface;
  if (isMobile) {
    surface = page.getByRole('region', { name: 'Schedule agenda', exact: true });
  } else {
    await page.getByRole('button', { name: '1 more tasks for February 29, 2028', exact: true }).click();
    surface = page.getByRole('dialog', { name: 'Tasks for February 29, 2028', exact: true });
  }
  const task = surface.getByRole('button', { name: 'Open task: Acceptance task 4, Medium priority', exact: true });
  await tabTo(page, task);
  await page.keyboard.press('Enter');
  const drawer = page.getByRole('dialog', { name: 'Task: Acceptance task 4', exact: true });
  await expect(drawer).toBeVisible();
  await drawer.getByRole('button', { name: 'Archive task', exact: true }).click();
  await expect(drawer).toHaveCount(0);
  await expect(surface).toBeVisible();
  await expect(task).toHaveCount(0);
  const focus = await surface.evaluate(element => ({
    contained: element.contains(document.activeElement),
    activeTag: document.activeElement.tagName,
    activeLabel: document.activeElement.getAttribute('aria-label'),
  }));
  await testInfo.attach('schedule-focus-after-archiving-opener', { body: JSON.stringify(focus, null, 2), contentType: 'application/json' });
  expect(focus.contained, 'Removing the task opener must return focus to the remaining agenda or overflow controls').toBe(true);
  if (!isMobile) {
    // Archiving leaves three tasks, so the +more opener itself also disappears.
    await page.keyboard.press('Escape');
    await expect(surface).toHaveCount(0);
    const calendar = page.getByRole('region', { name: 'Month calendar' });
    expect(await calendar.evaluate(element => element.contains(document.activeElement))).toBe(true);
  }
});

test('Gantt distinguishes filtered scheduled tasks and offers the same filter recovery as Board', async ({ page }, testInfo) => {
  await boot(page, { view: 'gantt', theme: testInfo.project.metadata.theme });
  await page.getByRole('textbox', { name: 'Search tasks', exact: true }).fill('does not match any scheduled task');
  await expect(page.getByRole('heading', { name: 'No matching scheduled tasks', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Search tasks', exact: true })).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Gantt timeline' })).toBeVisible();
});

test('archiving the last scheduled task gives empty-month navigation a reachable focus target', async ({ page }, testInfo) => {
  const data = workspace(testInfo.project.metadata.theme === 'dark');
  data.state.tasks = { 'task-1': data.state.tasks['task-1'] };
  await boot(page, { view: 'schedule', data });
  const task = page.getByRole('button', { name: 'Open task: Acceptance task 1, Urgent priority', exact: true });
  await tabTo(page, task);
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Archive task', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'No scheduled tasks this month', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Today', exact: true })).toBeFocused();
});

test('Gantt returns keyboard focus to surviving timeline controls when an edited task is archived', async ({ page }, testInfo) => {
  await boot(page, { view: 'gantt', theme: testInfo.project.metadata.theme });
  const bar = page.getByRole('button', { name: 'Open timeline task: Acceptance task 1', exact: true });
  await tabTo(page, bar);
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Archive task', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Task: Acceptance task 1', exact: true })).toHaveCount(0);
  const chart = page.getByRole('region', { name: 'Gantt timeline' });
  await expect(chart).toBeVisible();
  expect(await chart.evaluate(element => element.contains(document.activeElement)), 'Archiving the opener must keep keyboard focus in the remaining timeline').toBe(true);
  await page.getByRole('textbox', { name: 'Search tasks', exact: true }).fill('Acceptance task 2');
  await expect(page.getByRole('button', { name: /^Open task: Acceptance task 3/ })).toHaveCount(0);
  await tabTo(page, page.getByRole('button', { name: /^Open timeline task: Acceptance task 2,/ }));
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Archive task', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'No matching scheduled tasks', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Month', exact: true })).toBeFocused();
});

test('Escape cancels a captured Gantt mouse drag before its dates can be saved', async ({ page }, testInfo) => {
  await boot(page, { view: 'gantt', theme: testInfo.project.metadata.theme });
  const bar = page.getByRole('button', { name: 'Open timeline task: Acceptance task 1', exact: true });
  const bounds = await bar.boundingBox();
  await page.mouse.move(bounds.x + 12, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 56, bounds.y + bounds.height / 2, { steps: 5 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Start date: 13 February 2028', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Due date: 29 February 2028', exact: true })).toBeVisible();
});

test('a bucket ID named constructor starts expanded and can collapse normally', async ({ page }, testInfo) => {
  const data = workspace(testInfo.project.metadata.theme === 'dark');
  data.state.buckets = { constructor: { ...data.state.buckets['bucket-1'], id: 'constructor' } };
  for (const task of Object.values(data.state.tasks)) task.bucketId = 'constructor';
  await boot(page, { view: 'gantt', data });
  await expect(page.getByRole('button', { name: 'Collapse bucket: Acceptance bucket', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Collapse bucket: Acceptance bucket', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Expand bucket: Acceptance bucket', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true })).toBeVisible();
});
