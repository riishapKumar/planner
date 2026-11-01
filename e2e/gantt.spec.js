import { test, expect, boot, tabTo, workspace } from './fixtures.js';

const taskName = number => `Open task: Acceptance task ${number}`;
const barName = number => new RegExp(`^Open timeline task: Acceptance task ${number}(?:,|$)`);

test('Gantt contains scrolling, aligns rows, and keeps compact names and controls usable', async ({ page, isMobile, browserName }, testInfo) => {
  const data = workspace(testInfo.project.metadata.theme === 'dark');
  for (let number = 6; number <= 25; number++) {
    data.state.tasks[`task-${number}`] = {
      ...data.state.tasks['task-1'], id: `task-${number}`, title: `Extra timeline task ${number}`, order: number - 1,
    };
  }
  await boot(page, { view: 'gantt', data });
  const chart = page.getByRole('region', { name: 'Gantt timeline' });
  const name = page.getByRole('button', { name: taskName(1), exact: true });
  await expect(name).toBeVisible();
  await expect.poll(async () => (await name.boundingBox())?.width ?? 0).toBe(isMobile ? 128 : 240);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize().width);

  if (isMobile) {
    await page.getByRole('button', { name: 'Collapse task column' }).tap();
    await expect.poll(async () => (await name.boundingBox())?.width ?? 0).toBe(44);
    await expect(name).toHaveAccessibleName(taskName(1));
    await page.getByRole('button', { name: 'Expand task column' }).tap();
    await expect.poll(async () => (await name.boundingBox())?.width ?? 0).toBe(128);
    await name.tap();
    await expect(page.getByRole('dialog', { name: 'Task: Acceptance task 1', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Close task details', exact: true }).tap();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }

  const before = await chart.evaluate(element => ({ top: element.scrollTop, left: element.scrollLeft }));
  if (browserName === 'webkit' && isMobile) {
    // Playwright does not expose mouse.wheel for mobile WebKit. Exercise the
    // viewport's native keyboard scrolling instead; Chromium touch has its own test.
    await chart.focus();
    await page.keyboard.press('PageDown');
    await page.keyboard.press('ArrowRight');
  } else {
    await chart.hover();
    await page.mouse.wheel(200, 300);
  }
  await expect.poll(() => chart.evaluate(element => element.scrollTop)).toBeGreaterThan(before.top);
  await expect.poll(() => chart.evaluate(element => element.scrollLeft)).toBeGreaterThan(before.left);
  const alignment = await page.locator('[data-gantt-task="task-10"]').evaluate(element => {
    const name = element.children[0].getBoundingClientRect();
    const timeline = element.children[1].getBoundingClientRect();
    const chart = element.closest('[role="region"]').getBoundingClientRect();
    return { difference: Math.abs(name.y - timeline.y), nameLeft: name.x, chartLeft: chart.x };
  });
  expect(alignment.difference).toBeLessThan(1);
  expect(Math.abs(alignment.nameLeft - alignment.chartLeft)).toBeLessThan(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize().width);

  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Week', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Quarter', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Quarter', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Collapse bucket: Acceptance bucket' }).click();
  await expect(page.getByRole('button', { name: taskName(1), exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: barName(1) })).toHaveCount(0);
  await page.getByRole('button', { name: 'Expand bucket: Acceptance bucket' }).click();
  await expect(page.getByRole('button', { name: taskName(1), exact: true })).toBeVisible();
});

test('real Tab, Enter and Space activate dated bars and due-only milestones once', async ({ page }, testInfo) => {
  await boot(page, { view: 'gantt', theme: testInfo.project.metadata.theme });
  for (const number of [1, 2]) {
    const bar = page.getByRole('button', { name: barName(number) });
    await tabTo(page, bar);
    await expect(bar).toBeFocused();
    const outline = await bar.evaluate(element => {
      const style = getComputedStyle(element);
      return { width: parseFloat(style.outlineWidth), style: style.outlineStyle };
    });
    expect(outline.width).toBeGreaterThanOrEqual(2);
    expect(outline.style).not.toBe('none');
    for (const key of ['Enter', 'Space']) {
      await page.keyboard.press(key);
      const drawer = page.getByRole('dialog', { name: `Task: Acceptance task ${number}`, exact: true });
      await expect(drawer).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(1);
      await expect(drawer.getByLabel('Task title', { exact: true })).toHaveValue(`Acceptance task ${number}`);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(bar).toBeFocused();
    }
  }
});

test('mouse drag changes local dates and pointer cancellation leaves them unchanged', async ({ page, isMobile }, testInfo) => {
  test.skip(isMobile, 'Touch dates are edited through the existing editor; dragging is mouse-only.');
  await boot(page, { view: 'gantt', theme: testInfo.project.metadata.theme });
  const bar = page.getByRole('button', { name: barName(1) });
  let box = await bar.boundingBox();
  await page.mouse.move(box.x + 30, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 96, box.y + box.height / 2, { steps: 5 });
  // Cancellation is injected into a real captured mouse gesture. Browser
  // pointercancel has no corresponding Playwright mouse API.
  await bar.dispatchEvent('pointercancel', { pointerId: 1, pointerType: 'mouse', isPrimary: true });
  await page.mouse.up();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: taskName(1), exact: true }).click();
  await expect(page.getByRole('button', { name: 'Start date: 13 February 2028', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Due date: 29 February 2028', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  box = await bar.boundingBox();
  await page.mouse.move(box.x + 30, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 74, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: taskName(1), exact: true }).click();
  await expect(page.getByRole('button', { name: 'Start date: 15 February 2028', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Due date: 2 March 2028', exact: true })).toBeVisible();
});

test('the existing editor changes a local due date without dragging', async ({ page }, testInfo) => {
  await boot(page, { view: 'gantt', theme: testInfo.project.metadata.theme });
  const name = page.getByRole('button', { name: taskName(2), exact: true });
  await tabTo(page, name);
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Due date: 29 February 2028', exact: true }).click();
  await expect(page.getByRole('gridcell', { name: 'Tuesday, 29 February 2028' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Due date: 1 March 2028', exact: true })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Task: Acceptance task 2', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /^Open timeline task: Acceptance task 2, due 2028-03-01$/ })).toBeVisible();
  await name.click();
  await expect(page.getByRole('button', { name: 'Due date: 1 March 2028', exact: true })).toBeVisible();
});

test('a real Chromium touch pan scrolls the timeline without rescheduling', async ({ page, context, browserName, isMobile }, testInfo) => {
  test.skip(browserName !== 'chromium' || !isMobile, 'CDP touch input is available for emulated Chromium phones.');
  await boot(page, { view: 'gantt', theme: testInfo.project.metadata.theme });
  const chart = page.getByRole('region', { name: 'Gantt timeline' });
  const bar = page.getByRole('button', { name: barName(1) });
  const box = await bar.boundingBox();
  const x = Math.min(page.viewportSize().width - 30, box.x + 40);
  const y = box.y + box.height / 2;
  const before = await chart.evaluate(element => element.scrollLeft);
  const client = await context.newCDPSession(page);
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let step = 1; step <= 6; step++) {
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - step * 18, y }] });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => chart.evaluate(element => element.scrollLeft)).toBeGreaterThan(before);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await client.detach();
  // Read the dates through the editor with keyboard activation. An immediate
  // touch tap can be consumed by native scroll momentum rather than activating.
  await tabTo(page, page.getByRole('button', { name: taskName(1), exact: true }));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Start date: 13 February 2028', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Due date: 29 February 2028', exact: true })).toBeVisible();
});

test('actual progress layers retain AA for extreme custom colors in default and hover states', async ({ page }, testInfo) => {
  const dark = testInfo.project.metadata.theme === 'dark';
  const data = workspace(dark);
  data.state.priorities.urgent.color = dark ? '#ffffff' : '#000000';
  data.state.tasks['task-1'].checklist[0].completed = true;
  await boot(page, { view: 'gantt', data });
  const bar = page.getByRole('button', { name: barName(1) });
  const measure = (target = bar) => target.evaluate(element => {
    const rgba = value => {
      const values = value.match(/[\d.]+/g)?.map(Number) || [0, 0, 0, 0];
      return { r: values[0], g: values[1], b: values[2], a: values[3] ?? 1 };
    };
    const over = (front, back) => {
      const a = front.a + back.a * (1 - front.a);
      if (!a) return { r: 0, g: 0, b: 0, a: 0 };
      return Object.fromEntries(['r', 'g', 'b'].map(key => [key, (front[key] * front.a + back[key] * back.a * (1 - front.a)) / a]).concat([['a', a]]));
    };
    const text = element.querySelector('span');
    const progress = element.querySelector('[data-gantt-progress]');
    let foreground = rgba(getComputedStyle(text).color);
    let background = { r: 0, g: 0, b: 0, a: 0 };
    for (let node = text; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (node === element) {
        const fillStyle = getComputedStyle(progress);
        const fill = rgba(fillStyle.backgroundColor);
        fill.a *= Number(fillStyle.opacity);
        foreground = over(foreground, fill);
        background = over(background, fill);
      }
      const layer = rgba(style.backgroundColor);
      foreground = over(foreground, layer);
      background = over(background, layer);
      foreground.a *= Number(style.opacity);
      background.a *= Number(style.opacity);
    }
    const white = { r: 255, g: 255, b: 255, a: 1 };
    foreground = over(foreground, white);
    background = over(background, white);
    const luminance = color => ['r', 'g', 'b'].map(key => color[key] / 255)
      .map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
      .reduce((sum, channel, i) => sum + channel * [0.2126, 0.7152, 0.0722][i], 0);
    const a = luminance(foreground), b = luminance(background);
    return { foreground, background, ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
  });
  const normal = await measure();
  expect(normal.ratio).toBeGreaterThanOrEqual(4.5);
  await bar.hover();
  const hover = await measure();
  expect(hover.ratio).toBeGreaterThanOrEqual(4.5);
  const completed = await measure(page.getByRole('button', { name: 'Open timeline task: Acceptance task 3, completed', exact: true }));
  expect(completed.ratio).toBeGreaterThanOrEqual(4.5);
  await testInfo.attach('gantt-progress-contrast', { body: JSON.stringify({ normal, hover, completed }, null, 2), contentType: 'application/json' });
});
