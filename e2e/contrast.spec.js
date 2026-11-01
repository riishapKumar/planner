import { test, expect, boot, openOptions, tabTo, workspace } from './fixtures.js';
import { measureContrast } from './contrast.js';

async function passing(locator, minimum, results, label) {
  await expect(locator).toBeVisible();
  await expect.poll(async () => (await measureContrast(locator)).ratio, { message: `${label}: computed contrast after transitions` }).toBeGreaterThanOrEqual(minimum);
  const result = await measureContrast(locator);
  results.push({ label, ...result });
  expect(result.images, `${label}: unsupported background image`).toEqual([]);
  expect(result.ratio, `${label}: ${JSON.stringify(result)}`).toBeGreaterThanOrEqual(minimum);
}

test('computed contrast and Tab visibility across the accepted interaction surfaces', async ({ page }, testInfo) => {
  const theme = testInfo.project.metadata.theme;
  await boot(page, { theme });
  const results = [];
  const completed = page.getByRole('button', { name: 'Open task: Acceptance task 3', exact: true });
  await passing(completed.locator('p').first(), 4.5, results, 'completed Board title');
  await passing(completed.getByText('Acceptance label', { exact: true }), 4.5, results, 'user yellow label');
  await passing(page.getByRole('button', { name: 'Team members', exact: true }).locator('svg'), 3, results, 'members icon default');
  await passing(page.getByRole('button', { name: /Switch to .* mode/ }).locator('svg'), 3, results, 'theme icon default');

  // Start at the search input, then use actual Tab events to reach an action
  // which is transparent at rest on desktop. focus() is not an acceptance test.
  await page.getByRole('textbox', { name: 'Search tasks', exact: true }).click();
  const selection = page.getByRole('button', { name: 'Select Acceptance task 1', exact: true });
  await tabTo(page, selection);
  await expect(selection).toBeFocused();
  await expect.poll(async () => (await measureContrast(selection)).opacity).toBe(1);
  const focusStyle = await selection.evaluate(el => ({ outline: getComputedStyle(el).outlineStyle, width: getComputedStyle(el).outlineWidth, visible: el.matches(':focus-visible') }));
  expect(focusStyle).toMatchObject({ outline: 'solid', width: '2px', visible: true });
  await passing(selection.locator('svg'), 3, results, 'Tab-revealed selection icon');

  await page.getByRole('textbox', { name: 'Search tasks', exact: true }).fill('Acceptance');
  await passing(page.getByRole('button', { name: 'Clear search', exact: true }).locator('svg'), 3, results, 'search-clear icon');
  await page.getByRole('button', { name: 'Clear search', exact: true }).click();
  await page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true }).click();
  const task = page.getByRole('dialog', { name: 'Task: Acceptance task 1', exact: true });
  const join = task.getByRole('link', { name: 'Join Teams', exact: true });
  await passing(join, 4.5, results, 'conditional Join default');
  await join.hover();
  await passing(join, 4.5, results, 'conditional Join hover');
  await page.mouse.move(0, 0);
  await passing(task.getByRole('button', { name: 'Close task details', exact: true }).locator('svg'), 3, results, 'task close icon');
  await passing(task.getByRole('button', { name: '+ Available label', exact: true }), 4.5, results, 'available-label control');

  const deleteCheck = task.getByRole('button', { name: 'Delete checklist item "Review acceptance criteria"', exact: true });
  await tabTo(page, deleteCheck);
  await expect.poll(async () => (await measureContrast(deleteCheck)).opacity).toBe(1);
  await passing(deleteCheck.locator('svg'), 3, results, 'Tab-revealed checklist delete');
  const editNote = task.getByRole('button', { name: 'Edit note', exact: true });
  await tabTo(page, editNote);
  await expect.poll(async () => (await measureContrast(editNote)).opacity).toBe(1);
  await passing(editNote.locator('svg'), 3, results, 'Tab-revealed note edit');
  await passing(task.getByText('Acceptance note', { exact: true }), 4.5, results, 'note body');
  await task.getByRole('button', { name: /^Due date:/ }).click();
  const picker = page.getByRole('dialog', { name: 'Choose due date', exact: true });
  await passing(picker.getByRole('button', { name: /February 2028\. Choose/ }), 4.5, results, 'DatePicker month');
  await passing(picker.getByRole('button', { name: /^Previous month/ }).locator('svg'), 3, results, 'DatePicker previous icon');
  await page.keyboard.press('Escape');
  await expect(task).toBeVisible();
  await task.getByRole('button', { name: 'Close task details', exact: true }).click();

  await page.getByRole('button', { name: 'Team members', exact: true }).click();
  let panel = page.getByRole('dialog', { name: 'Team Members', exact: true });
  await passing(panel.getByText('Alex Reviewer', { exact: true }), 4.5, results, 'member name');
  await tabTo(page, panel.getByRole('button', { name: 'Edit Alex Reviewer', exact: true }));
  await passing(panel.getByRole('button', { name: 'Edit Alex Reviewer', exact: true }).locator('svg'), 3, results, 'member edit default');
  await panel.getByRole('button', { name: 'Close dialog', exact: true }).click();

  await openOptions(page, 'Manage labels');
  panel = page.getByRole('dialog', { name: 'Labels', exact: true });
  await tabTo(page, panel.getByRole('button', { name: 'Edit Acceptance label', exact: true }));
  await passing(panel.getByRole('button', { name: 'Edit Acceptance label', exact: true }).locator('svg'), 3, results, 'label edit default');
  await panel.getByRole('button', { name: 'Delete Available label', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete label?', exact: true });
  await passing(confirm.getByRole('button', { name: 'Cancel', exact: true }), 4.5, results, 'confirm cancel');
  await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
  await passing(page.getByText('Label deleted', { exact: true }), 4.5, results, 'toast text');
  await passing(page.getByRole('button', { name: 'Dismiss notification', exact: true }).locator('svg'), 3, results, 'toast dismiss default');
  await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: 'Close dialog', exact: true }).click();

  await openOptions(page, 'Manage priorities');
  panel = page.getByRole('dialog', { name: 'Priorities', exact: true });
  await tabTo(page, panel.getByRole('button', { name: 'Edit Urgent', exact: true }));
  await passing(panel.getByRole('button', { name: 'Edit Urgent', exact: true }).locator('svg'), 3, results, 'priority edit default');
  await panel.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await testInfo.attach('computed-contrast', { body: JSON.stringify(results, null, 2), contentType: 'application/json' });
});

test('malformed imported colours and extreme custom colours keep text readable', async ({ page }, testInfo) => {
  const data = workspace(testInfo.project.metadata.theme === 'dark');
  data.state.labels['label-1'].color = 'not-a-colour';
  data.state.priorities.urgent.color = '#ffffff';
  data.state.members['member-1'].color = '#000000';
  await boot(page, { data });
  const card = page.getByRole('button', { name: 'Open task: Acceptance task 1', exact: true });
  const results = [];
  await passing(card.getByText('Acceptance label', { exact: true }), 4.5, results, 'malformed label fallback');
  await passing(card.getByText('Urgent', { exact: true }), 4.5, results, 'white custom priority badge');
  await passing(card.locator('[title="Alex Reviewer"]').last(), 4.5, results, 'black custom avatar');
  await testInfo.attach('computed-contrast-imports', { body: JSON.stringify(results, null, 2), contentType: 'application/json' });
});

test('colour-choice boundaries and selected markers retain computed non-text contrast', async ({ page }, testInfo) => {
  await boot(page, { theme: testInfo.project.metadata.theme });
  await page.getByRole('button', { name: 'Team members', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Team Members', exact: true });
  const swatches = panel.locator('button[aria-pressed]');
  await expect(swatches).toHaveCount(12);
  const results = [];
  for (const swatch of await swatches.all()) {
    await expect.poll(async () => (await measureContrast(swatch)).opacity).toBe(1);
    // A transparent border paints the swatch fill at its outer edge. Compare
    // that actual edge with the painted surrounding panel, not with the fill
    // inside the button. The yellow fill alone used to measure only 1.84:1.
    const surrounding = (await measureContrast(swatch.locator('..'))).background;
    const result = await swatch.evaluate((element, surrounding) => {
      const numbers = value => value.match(/[\d.]+/g).map(Number);
      const style = getComputedStyle(element);
      const fill = numbers(style.backgroundColor), border = numbers(style.borderTopColor);
      const alpha = border[3] ?? 1;
      const edge = border.slice(0, 3).map((value, i) => value * alpha + fill[i] * (1 - alpha));
      const luminance = rgb => rgb.map(value => value / 255)
        .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
        .reduce((sum, value, i) => sum + value * [.2126, .7152, .0722][i], 0);
      const a = luminance(edge), b = luminance([surrounding.r, surrounding.g, surrounding.b]);
      return { name: element.getAttribute('aria-label'), border: style.borderTopColor, fill: style.backgroundColor, surrounding, width: parseFloat(style.borderTopWidth), ratio: (Math.max(a, b) + .05) / (Math.min(a, b) + .05) };
    }, surrounding);
    results.push(result);
    expect(result.width).toBeGreaterThanOrEqual(2);
    expect(result.ratio, `${result.name}: ${JSON.stringify(result)}`).toBeGreaterThanOrEqual(3);
  }
  const yellow = panel.getByRole('button', { name: 'Yellow', exact: true });
  await yellow.click();
  await expect(yellow).toHaveAttribute('aria-pressed', 'true');
  await passing(yellow.locator('svg'), 3, results, 'selected yellow checkmark');
  await tabTo(page, yellow);
  await expect(yellow).toBeFocused();
  expect(await yellow.evaluate(el => el.matches(':focus-visible') && getComputedStyle(el).boxShadow !== 'none')).toBe(true);
  await testInfo.attach('swatch-boundaries', { body: JSON.stringify(results, null, 2), contentType: 'application/json' });
});
