import { test, expect, boot, tabTo } from './fixtures.js';

const readTask = page => page.evaluate(() => JSON.parse(localStorage.getItem('planner_v1')).state.tasks['task-1']);

test('Schedule uses the shared picker to jump directly to a month and year', async ({ page }, testInfo) => {
  await boot(page, { view: 'schedule', theme: testInfo.project.metadata.theme });
  const before = await readTask(page);
  await page.getByRole('button', { name: 'Schedule month: February 2028', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Choose schedule month', exact: true });
  await expect(picker).toBeVisible();
  await expect(picker.getByRole('button', { name: 'February 2028', exact: true })).toBeFocused();
  const viewport = page.viewportSize();
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ ...viewport, width });
    await expect.poll(async () => {
      const bounds = await picker.boundingBox();
      return bounds.x >= 0 && bounds.x + bounds.width <= width;
    }).toBe(true);
  }
  await page.setViewportSize(viewport);
  await picker.getByRole('button', { name: '2028. Choose a different year', exact: true }).click();
  await picker.getByRole('button', { name: '2030', exact: true }).click();
  await picker.getByRole('button', { name: 'March 2030', exact: true }).click();
  await expect(picker).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Schedule month: March 2030', exact: true })).toBeFocused();
  expect((await readTask(page)).dueDate).toBe(before.dueDate);
  expect((await readTask(page)).startDate).toBe(before.startDate);
  await page.getByRole('button', { name: 'Schedule month: March 2030', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Schedule month: March 2030', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Schedule month: February 2028', exact: true })).toBeVisible();
});

test('Gantt keyboard handles resize each edge independently', async ({ page }, testInfo) => {
  await boot(page, { view: 'gantt', theme: testInfo.project.metadata.theme });
  const start = page.getByRole('button', { name: 'Resize start date: Acceptance task 1', exact: true });
  const end = page.getByRole('button', { name: 'Resize due date: Acceptance task 1', exact: true });
  await tabTo(page, start);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await readTask(page)).startDate).toBe('2028-02-12');
  expect((await readTask(page)).dueDate).toBe('2028-02-29');
  await page.keyboard.press('Tab');
  await expect(end).toBeFocused();
  await expect.poll(async () => {
    const tooltip = await page.getByRole('tooltip').boundingBox();
    return tooltip && tooltip.x >= 0 && tooltip.x + tooltip.width <= page.viewportSize().width;
  }).toBe(true);
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await readTask(page)).dueDate).toBe('2028-03-01');
  expect((await readTask(page)).startDate).toBe('2028-02-12');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('Gantt mouse resizing previews, cancels and persists a duration with one undo', async ({ page, isMobile }, testInfo) => {
  test.skip(isMobile, 'Mouse edge gestures are tested on desktop; keyboard handles work at both widths.');
  await boot(page, { view: 'gantt', theme: testInfo.project.metadata.theme });
  const end = page.getByRole('button', { name: 'Resize due date: Acceptance task 1', exact: true });
  await end.scrollIntoViewIfNeeded();
  let box = await end.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 66, box.y + box.height / 2, { steps: 4 });
  expect((await readTask(page)).dueDate).toBe('2028-02-29');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
  expect((await readTask(page)).dueDate).toBe('2028-02-29');
  box = await end.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 66, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await readTask(page)).dueDate).toBe('2028-03-03');
  expect((await readTask(page)).startDate).toBe('2028-02-13');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(async () => (await readTask(page)).dueDate).toBe('2028-02-29');
});

test('an explicit Gantt edge supports touch resizing without moving the start date', async ({ page, context, isMobile, browserName }, testInfo) => {
  test.skip(!isMobile || browserName !== 'chromium', 'Real touch injection uses Chromium CDP on the phone projects.');
  await boot(page, { view: 'gantt', theme: testInfo.project.metadata.theme });
  const handle = page.getByRole('button', { name: 'Resize due date: Acceptance task 1', exact: true });
  await handle.scrollIntoViewIfNeeded();
  const box = await handle.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - 11, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - 22, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(async () => (await readTask(page)).dueDate).toBe('2028-02-28');
  expect((await readTask(page)).startDate).toBe('2028-02-13');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
