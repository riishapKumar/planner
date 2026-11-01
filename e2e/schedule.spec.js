import { test, expect, boot, workspace, LONG_TITLE, tabTo } from './fixtures.js';
import { measureContrast } from './contrast.js';

const labelFor = (task, priorities) =>
  `Open task: ${task.title}${task.completed ? ', completed' : ''}, ${priorities[task.priority].name} priority`;

test('Schedule presents the selected month with accessible task controls', async ({ page }, testInfo) => {
  const theme = testInfo.project.metadata.theme;
  await boot(page, { theme, view: 'schedule' });
  await expect(page.getByText('February 2028', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Previous month', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next month', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Today', exact: true })).toBeVisible();

  if (page.viewportSize().width < 768) {
    const agenda = page.getByRole('region', { name: 'Schedule agenda' });
    await expect(agenda).toBeVisible();
    await expect(page.getByRole('region', { name: 'Month calendar' })).toHaveCount(0);
    await expect(agenda.getByRole('heading', { name: 'Tuesday, February 29' })).toBeVisible();
    await expect(agenda.getByRole('button', { name: /^Open task:/ })).toHaveCount(5);
    await expect(agenda.getByText('Completed', { exact: true })).toBeVisible();
    await expect(agenda.getByText('Urgent', { exact: true })).toBeVisible();
    await expect(agenda.getByText('Medium', { exact: true })).toHaveCount(4);
    const longTask = agenda.getByRole('button', { name: `Open task: ${LONG_TITLE}, Medium priority`, exact: true });
    await expect(longTask).toBeVisible();
    await expect(longTask).toContainText(LONG_TITLE);
    // All title text fits its task control rather than being clipped to a
    // single calendar-cell line on a phone.
    expect(await longTask.locator('span').first().evaluate(el => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
    await longTask.click();
    await expect(page.getByLabel('Task title', { exact: true })).toHaveValue(LONG_TITLE);
    await page.keyboard.press('Escape');
    await expect(longTask).toBeFocused();
  } else {
    const calendar = page.getByRole('region', { name: 'Month calendar' });
    await expect(calendar).toBeVisible();
    await expect(calendar.getByRole('button', { name: /^Open task:/ })).toHaveCount(3);
    await expect(page.getByRole('button', { name: '2 more tasks for February 29, 2028', exact: true })).toBeVisible();
  }
  const completed = page.getByRole('button', { name: 'Open task: Acceptance task 3, completed, Medium priority', exact: true });
  const completedTitle = page.viewportSize().width < 768 ? completed.locator('span').first() : completed;
  const contrast = await measureContrast(completedTitle);
  expect(contrast.ratio).toBeGreaterThanOrEqual(4.5);
  await testInfo.attach('schedule-completed-contrast', { body: JSON.stringify(contrast, null, 2), contentType: 'application/json' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('Schedule overflow supports real Tab navigation and every task with nested Escape and focus return', async ({ page }, testInfo) => {
  test.skip(page.viewportSize().width < 768, 'The phone agenda already exposes every task without overflow.');
  const data = workspace(testInfo.project.metadata.theme === 'dark');
  await boot(page, { theme: testInfo.project.metadata.theme, view: 'schedule', data });
  const trigger = page.getByRole('button', { name: '2 more tasks for February 29, 2028', exact: true });
  await tabTo(page, trigger);
  await expect(trigger).toBeFocused();
  const focus = await trigger.evaluate(el => {
    const style = getComputedStyle(el);
    return { width: parseFloat(style.outlineWidth), style: style.outlineStyle };
  });
  expect(focus.width).toBeGreaterThanOrEqual(2);
  expect(focus.style).not.toBe('none');
  await page.keyboard.press('Enter');
  const list = page.getByRole('dialog', { name: 'Tasks for February 29, 2028', exact: true });
  await expect(list).toBeVisible();
  await expect(list.getByRole('button', { name: /^Open task:/ })).toHaveCount(5);
  for (const task of Object.values(data.state.tasks)) {
    const control = list.getByRole('button', { name: labelFor(task, data.state.priorities), exact: true });
    await control.click();
    await expect(page.getByLabel('Task title', { exact: true })).toHaveValue(task.title);
    await page.keyboard.press('Escape');
    await expect(page.getByLabel('Task title', { exact: true })).toHaveCount(0);
    await expect(list).toBeVisible();
    await expect(control).toBeFocused();
  }
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(trigger).toBeFocused();
  // Space and a pointer press use the same native button behavior.
  await page.keyboard.press('Space');
  await expect(list).toBeVisible();
  await list.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(list).toBeVisible();
});

test('Schedule distinguishes filtered tasks from an empty selected month and restores search results', async ({ page }, testInfo) => {
  await boot(page, { theme: testInfo.project.metadata.theme, view: 'schedule' });
  await page.getByRole('textbox', { name: 'Search tasks', exact: true }).fill('no matching acceptance task');
  await expect(page.getByRole('heading', { name: 'No matching scheduled tasks', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Next month', exact: true }).click();
  await expect(page.getByText('March 2028', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No scheduled tasks this month', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'No matching scheduled tasks', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Clear search', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'No matching scheduled tasks', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Open task: Acceptance task 1,/ })).toBeVisible();
});

test('Schedule keeps local dates through leap-day and December January navigation', async ({ page }, testInfo) => {
  const data = workspace(testInfo.project.metadata.theme === 'dark');
  data.state.tasks['task-1'].dueDate = '2027-12-31';
  data.state.tasks['task-2'].dueDate = '2028-01-01';
  data.state.tasks['task-4'].dueDate = '2028-03-01';
  await boot(page, { theme: testInfo.project.metadata.theme, view: 'schedule', data });
  await expect(page.getByRole('button', { name: /^Open task: Acceptance task 3, completed/ })).toBeVisible();
  await page.getByRole('button', { name: 'Previous month', exact: true }).click();
  await expect(page.getByText('January 2028', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Open task: Acceptance task 2,/ })).toBeVisible();
  await page.getByRole('button', { name: 'Previous month', exact: true }).click();
  await expect(page.getByText('December 2027', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Open task: Acceptance task 1,/ })).toBeVisible();
  await page.getByRole('button', { name: 'Next month', exact: true }).click();
  await expect(page.getByText('January 2028', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await expect(page.getByText('February 2028', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Next month', exact: true }).click();
  await expect(page.getByText('March 2028', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Open task: Acceptance task 4,/ })).toBeVisible();
  if (page.viewportSize().width < 768) {
    await expect(page.getByRole('button', { name: /^Open task: Acceptance task 3,/ })).toHaveCount(0);
  }
});
