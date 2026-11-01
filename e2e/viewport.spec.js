import { test, expect, boot } from './fixtures.js';
import process from 'node:process';
import { chromium } from '@playwright/test';

async function assertContained(page) {
  const viewport = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }));
  expect(viewport.scroll, 'The document must not develop horizontal overflow').toBeLessThanOrEqual(viewport.width);
  const options = page.getByRole('button', { name: 'More options', exact: true });
  const bounds = await options.boundingBox();
  expect(bounds.x, 'Header actions must not be clipped off the left edge').toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width, 'Header actions must remain inside the visible viewport').toBeLessThanOrEqual(viewport.width);
  await options.click();
  await expect(options).toHaveAttribute('aria-expanded', 'true');
  await options.click();
  await expect(options).toHaveAttribute('aria-expanded', 'false');
}

async function openAndCloseTask(page, control) {
  await control.click();
  const drawer = page.getByRole('dialog', { name: 'Task: Acceptance task 1', exact: true });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByLabel('Task title', { exact: true })).toHaveValue('Acceptance task 1');
  const bounds = await drawer.boundingBox();
  const width = await page.evaluate(() => innerWidth);
  expect(bounds.x).toBeGreaterThanOrEqual(-1);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(width + 1);
  await drawer.getByRole('button', { name: 'Close task details', exact: true }).click();
  await expect(drawer).toHaveCount(0);
}

async function exerciseViews(page, testInfo = null) {
  await page.getByRole('button', { name: 'Board', exact: true }).click();
  await assertContained(page);
  await openAndCloseTask(page, page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true }));
  if (testInfo) await testInfo.attach('board-at-browser-200-percent', { body: await page.screenshot(), contentType: 'image/png' });

  await page.getByRole('button', { name: 'Schedule', exact: true }).click();
  await assertContained(page);
  const width = await page.evaluate(() => innerWidth);
  await expect(page.getByRole('region', { name: width < 768 ? 'Schedule agenda' : 'Month calendar', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Previous month', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next month', exact: true })).toBeVisible();
  await openAndCloseTask(page, page.getByRole('button', { name: 'Open task: Acceptance task 1, Urgent priority', exact: true }));
  if (testInfo) await testInfo.attach('schedule-at-browser-200-percent', { body: await page.screenshot(), contentType: 'image/png' });

  await page.getByRole('button', { name: 'Gantt', exact: true }).click();
  await assertContained(page);
  const timeline = page.getByRole('region', { name: 'Gantt timeline' });
  await expect(timeline).toBeVisible();
  const dimensions = await timeline.evaluate(el => ({ client: el.clientWidth, scroll: el.scrollWidth }));
  expect(dimensions.scroll).toBeGreaterThan(dimensions.client);
  await page.getByRole('button', { name: 'Quarter', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Quarter', exact: true })).toHaveAttribute('aria-pressed', 'true');
  if (width < 768) {
    await page.getByRole('button', { name: 'Collapse task column', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Expand task column', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Expand task column', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Collapse bucket: Acceptance bucket', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Expand bucket: Acceptance bucket', exact: true }).click();
  await openAndCloseTask(page, page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true }));
  if (testInfo) await testInfo.attach('gantt-at-browser-200-percent', { body: await page.screenshot(), contentType: 'image/png' });
}

for (const width of [320, 390, 768, 1440]) {
  test(`Board Schedule and Gantt remain usable at ${width} CSS pixels`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    await boot(page, { theme: testInfo.project.metadata.theme });
    await exerciseViews(page);
  });
}

test.describe('actual desktop browser zoom', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Chrome settings zoom is a Chromium-only acceptance probe.');
  test.skip(({ isMobile }) => isMobile, 'This probe changes the desktop browser setting, not mobile page scale.');

  test('the planner remains usable at browser zoom 200 percent', async ({ browserName: _browserName }, testInfo) => {
    const context = await chromium.launchPersistentContext('', { channel: process.env.ZOOM_CHANNEL || 'chromium', headless: true, baseURL: testInfo.project.use.baseURL, viewport: { width: 1440, height: 1000 }, colorScheme: testInfo.project.metadata.theme, timezoneId: 'America/Los_Angeles', locale: 'en-US', reducedMotion: 'reduce', serviceWorkers: 'block' });
    let page, settings, original;
    const errors = [];
    context.on('page', opened => {
      opened.on('pageerror', error => errors.push(error.message));
      opened.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    });
    try {
      page = await context.newPage();
      await boot(page, { theme: testInfo.project.metadata.theme });
      const baseline = await page.evaluate(() => ({ width: innerWidth, dpr: devicePixelRatio, scale: visualViewport.scale }));
      settings = await context.newPage();
      await settings.goto('chrome://settings/appearance');
      const zoomControl = settings.getByRole('combobox').filter({ has: settings.getByRole('option', { name: '200%', exact: true }) });
      await expect(zoomControl).toBeVisible();
      original = await settings.evaluate(() => new Promise(resolve => window.chrome.settingsPrivate.getDefaultZoom(resolve)));
      await zoomControl.selectOption({ label: '200%' });
      await expect(zoomControl.locator('option:checked')).toHaveText('200%');
      await testInfo.attach('chrome-settings-selected-200-percent', { body: await zoomControl.screenshot(), contentType: 'image/png' });
      const value = await settings.evaluate(() => new Promise(resolve => window.chrome.settingsPrivate.getDefaultZoom(resolve)));
      await page.bringToFront();
      const zoomed = await page.evaluate(() => ({ width: innerWidth, dpr: devicePixelRatio, scale: visualViewport.scale, cssZoom: getComputedStyle(document.documentElement).zoom }));
      await testInfo.attach('actual-browser-zoom', { body: JSON.stringify({ baseline, original, value, zoomed, channel: process.env.ZOOM_CHANNEL || 'chromium', browserVersion: context.browser()?.version() }, null, 2), contentType: 'application/json' });
      expect(value).toBeCloseTo(2, 5);
      expect(zoomed.width).toBeCloseTo(baseline.width / 2, 0);
      expect(zoomed.dpr).toBeCloseTo(baseline.dpr * 2, 5);
      expect(zoomed.scale).toBe(1);
      expect(zoomed.cssZoom).toBe('1');
      await exerciseViews(page, testInfo);
      expect(errors, 'Unexpected errors in the isolated browser zoom acceptance').toEqual([]);
    } catch (error) {
      if (page && !page.isClosed()) await testInfo.attach('browser-zoom-failure', { body: await page.screenshot(), contentType: 'image/png' });
      throw error;
    } finally {
      try {
        if (settings && !settings.isClosed() && original !== undefined) {
          await settings.evaluate(factor => new Promise(resolve => window.chrome.settingsPrivate.setDefaultZoom(factor, resolve)), original);
        }
      } finally { await context.close(); }
    }
  });
});
