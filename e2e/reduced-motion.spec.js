import { test, expect, boot, openOptions } from './fixtures.js';
import { measureContrast } from './contrast.js';

test('reduced-motion dialogs and notifications stay readable without animation progress', async ({ page }, testInfo) => {
  await boot(page, { theme: testInfo.project.metadata.theme });
  // Model an animation timeline which has not advanced. Reduced-motion users
  // must receive the final readable presentation without depending on a fade.
  await page.addStyleTag({ content: '*, *::before, *::after { animation-play-state: paused !important; }' });
  const results = [];
  await openOptions(page, 'Manage labels');
  const panel = page.getByRole('dialog', { name: 'Labels', exact: true });
  results.push({ label: 'management dialog', ...await measureContrast(panel.getByRole('heading', { name: 'Labels', exact: true })) });
  await panel.getByRole('button', { name: 'Delete Available label', exact: true }).click();
  const confirmation = page.getByRole('dialog', { name: 'Delete label?', exact: true });
  results.push({ label: 'confirmation', ...await measureContrast(confirmation.getByRole('button', { name: 'Cancel', exact: true })) });
  await confirmation.getByRole('button', { name: 'Delete', exact: true }).click();
  const toast = page.getByText('Label deleted', { exact: true });
  await expect(toast).toBeVisible();
  results.push({ label: 'notification', ...await measureContrast(toast) });
  await testInfo.attach('reduced-motion-presentation', { body: JSON.stringify(results, null, 2), contentType: 'application/json' });
  for (const result of results) {
    expect.soft(result.ratio, `${result.label}: ${JSON.stringify(result)}`).toBeGreaterThanOrEqual(4.5);
    expect.soft(result.opacity, `${result.label}: fully opaque without animation progress`).toBe(1);
  }
  await panel.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await page.getByRole('button', { name: 'Dismiss notification', exact: true }).click();
  await expect(toast).toHaveCount(0);
  // The media override is scoped: ordinary-motion entry animation remains.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await openOptions(page, 'Manage labels');
  expect(await panel.evaluate(el => getComputedStyle(el).animationName)).toBe('fadeIn');
  expect(await panel.evaluate(el => parseFloat(getComputedStyle(el).animationDuration))).toBeGreaterThan(0);
});
