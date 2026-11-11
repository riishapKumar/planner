import { test, expect, boot, workspace, readDownload } from './fixtures.js';

for (const sample of [
  { name: 'Pacific winter', zone: 'America/Los_Angeles', start: '2028-02-29T09:00', utc: '20280229T170000Z', end: '20280229T173000Z' },
  { name: 'Pacific summer', zone: 'America/Los_Angeles', start: '2028-08-12T14:00', utc: '20280812T210000Z', end: '20280812T213000Z' },
  { name: 'India half-hour offset', zone: 'Asia/Kolkata', start: '2028-02-29T09:00', utc: '20280229T033000Z', end: '20280229T040000Z' },
  { name: 'UTC control', zone: 'UTC', start: '2028-02-29T09:00', utc: '20280229T090000Z', end: '20280229T093000Z' },
]) {
  test.describe(sample.name, () => {
    test.use({ timezoneId: sample.zone });
    test('calendar download represents the chosen meeting instant', async ({ page }, testInfo) => {
      const data = workspace(testInfo.project.metadata.theme === 'dark');
      data.state.tasks['task-1'].meeting.start = sample.start;
      await boot(page, { theme: testInfo.project.metadata.theme, data });
      await page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true }).click();
      const downloading = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Add to calendar', exact: true }).click();
      const calendar = await readDownload(await downloading);
      expect(calendar).toContain(`DTSTART:${sample.utc}\r\n`);
      expect(calendar).toContain(`DTEND:${sample.end}\r\n`);
      expect(calendar).toContain('DTSTAMP:20280215T200000Z\r\n');
    });
  });
}

test('clearing a meeting date leaves it unscheduled until a date is chosen', async ({ page }, testInfo) => {
  await boot(page, { theme: testInfo.project.metadata.theme });
  await page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true }).click();
  await page.getByRole('button', { name: 'Clear meeting date', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Meeting date: none selected', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add to calendar', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Meeting time', exact: true })).toBeDisabled();
  await expect(page.getByRole('link', { name: 'Open in Outlook', exact: true })).toHaveCount(0);
  await expect(page.getByText('This meeting has no date yet — pick one to send the invite or add it to a calendar.')).toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('planner_v1')).state.tasks['task-1'].meeting.start)).toBeNull();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Meeting date: none selected', exact: true })).toBeVisible();
});

test('an unknown imported meeting provider cannot crash the task editor', async ({ page }, testInfo) => {
  const data = workspace(testInfo.project.metadata.theme === 'dark');
  data.state.tasks['task-1'].meeting.provider = 'constructor';
  await boot(page, { theme: testInfo.project.metadata.theme, data });
  await page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Task title', exact: true })).toHaveValue('Acceptance task 1');
  await expect(page.getByRole('link', { name: 'Open in Outlook', exact: true })).toBeVisible();
});

test('meeting time supports arrow selection and Escape returns focus to its trigger', async ({ page }, testInfo) => {
  await boot(page, { theme: testInfo.project.metadata.theme });
  await page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true }).click();
  const trigger = page.getByRole('button', { name: 'Meeting time', exact: true });
  await trigger.click();
  const list = page.getByRole('listbox', { name: 'Meeting time', exact: true });
  await expect(list).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(trigger).toHaveText('9:15 AM');
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(list).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(list).toBeFocused();
  await trigger.click();
  await expect(list).toHaveCount(0);
  await trigger.click();
  await expect(list).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(list).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Duration:/ })).toBeFocused();
  await trigger.click();
  await page.keyboard.press('Shift+Tab');
  await expect(list).toHaveCount(0);
  await expect(trigger).toBeFocused();
  if (testInfo.project.use.hasTouch) {
    await trigger.tap();
    await page.getByRole('option', { name: '9:30 AM', exact: true }).tap();
    await expect(trigger).toHaveText('9:30 AM');
    await expect(trigger).toBeFocused();
  }
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('planner_v1')).state.tasks['task-1'].meeting.start)).toBe(testInfo.project.use.hasTouch ? '2028-02-29T09:30' : '2028-02-29T09:15');
});

test('an unexportable imported duration stays editable and can be repaired', async ({ page }, testInfo) => {
  const data = workspace(testInfo.project.metadata.theme === 'dark');
  data.state.tasks['task-1'].meeting.durationMinutes = 1e308;
  await boot(page, { theme: testInfo.project.metadata.theme, data });
  await page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Task title', exact: true })).toHaveValue('Acceptance task 1');
  await expect(page.getByRole('button', { name: 'Add to calendar', exact: true })).toBeDisabled();
  await expect(page.getByRole('link', { name: 'Open in Outlook', exact: true })).toHaveCount(0);
  await expect(page.getByText('This meeting has an invalid date or duration — choose valid values before sending or exporting it.')).toBeVisible();
  await page.getByRole('button', { name: /^Duration:/ }).click();
  await page.getByRole('option', { name: '30 min', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Add to calendar', exact: true })).toBeEnabled();
  await expect(page.getByRole('link', { name: 'Open in Outlook', exact: true })).toBeVisible();
});
