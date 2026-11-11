import { Buffer } from 'node:buffer';
import { test, expect, boot, readDownload, workspace } from './fixtures.js';

const importedBundle = () => ({
  type: 'planner-plan', version: 5,
  plan: { id: 'source-plan', name: 'Imported audit plan', createdAt: '2028-02-15T20:00:00.000Z' },
  buckets: [{ id: 'source-bucket', planId: 'source-plan', name: 'Imported audit bucket', order: 0 }],
  tasks: [{ id: 'source-task', planId: 'source-plan', bucketId: 'source-bucket', title: 'Imported audit task', priority: 'custom-priority', assigneeIds: ['source-assignee'], labelIds: [], checklist: [], meeting: { id: 'source-meeting', subject: 'Transfer meeting', start: '2028-02-29T09:00', durationMinutes: 30, attendeeIds: ['source-guest'] } }],
  members: [{ id: 'source-assignee', name: 'Imported assignee', email: 'assignee@example.test' }, { id: 'source-guest', name: 'Meeting guest', email: 'guest@example.test' }],
  labels: [], priorities: [{ id: 'custom-priority', name: 'Audit blocker', color: '#aa2277', order: 0 }],
});

async function importPlan(page, data) {
  await page.getByLabel('Import plan from file', { exact: true }).setInputFiles({ name: 'plan.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
}

test('a plan export includes meeting-only people and used custom priorities', async ({ page }, testInfo) => {
  const data = workspace(testInfo.project.metadata.theme === 'dark');
  data.state.members['meeting-guest'] = { id: 'meeting-guest', name: 'Meeting-only guest', email: 'guest@example.test', color: '#224466' };
  data.state.tasks['task-1'].meeting.attendeeIds = ['meeting-guest'];
  data.state.priorities.custom = { id: 'custom', name: 'Audit blocker', color: '#aa2277', order: 3 };
  data.state.tasks['task-1'].priority = 'custom';
  await boot(page, { data });
  const pending = page.waitForEvent('download');
  const direct = page.getByRole('button', { name: 'Export plan', exact: true });
  if (!await direct.isVisible()) await page.getByRole('button', { name: 'Board options', exact: true }).click();
  await page.getByRole('button', { name: 'Export plan', exact: true }).click();
  const exported = JSON.parse(await readDownload(await pending));
  expect(exported.members.map(member => member.name)).toContain('Meeting-only guest');
  expect(exported.priorities).toContainEqual(expect.objectContaining({ name: 'Audit blocker', color: '#aa2277' }));
});

test('a plan import retains meeting attendees and priority semantics after reload', async ({ page }, testInfo) => {
  await boot(page, { theme: testInfo.project.metadata.theme });
  await importPlan(page, importedBundle());
  const open = page.getByRole('button', { name: 'Open task: Imported audit task', exact: true });
  await expect(open).toBeVisible();
  await open.click();
  await expect(page.getByRole('button', { name: 'Remove Meeting guest from attendees', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Priority: Audit blocker', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(open).toBeVisible();
  await open.click();
  await expect(page.getByRole('button', { name: 'Remove Meeting guest from attendees', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Priority: Audit blocker', exact: true })).toBeVisible();
});

test('an accepted malformed per-plan file is repaired before task and member controls render', async ({ page }, testInfo) => {
  await boot(page, { theme: testInfo.project.metadata.theme });
  const input = importedBundle();
  input.tasks[0].assigneeIds = 'invalid list';
  input.tasks[0].labelIds = 42;
  input.tasks[0].checklist = [null, { text: 42 }];
  input.members[0].name = 99;
  input.members[0].email = 7;
  await importPlan(page, input);
  await page.getByRole('button', { name: 'Open task: Imported audit task', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Task title', exact: true })).toHaveValue('Imported audit task');
  await page.getByRole('button', { name: 'Assign', exact: true }).click();
  await page.getByRole('combobox', { name: 'Search people', exact: true }).fill('no match');
  await expect(page.getByRole('status').filter({ hasText: /^No people match/ })).toBeVisible();
});
