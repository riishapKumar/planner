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
  await boot(page, { view: 'schedule', theme: testInfo.project.metadata.theme });
  let surface;
  if (isMobile) {
    surface = page.getByRole('region', { name: 'Schedule agenda', exact: true });
  } else {
    await page.getByRole('button', { name: '2 more tasks for February 29, 2028', exact: true }).click();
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
