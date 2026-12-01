import { test, expect } from '@playwright/test';
import { openEditor } from './helpers';

// ClickUp 1an60dzzdmm: the editor's version is currently visible only in the browser tab's tooltip (<title>).
// Make the existing status-bar version label (#version-label, bottom-right, next to the File/map name) copy its
// text on click — a quick-copy affordance where the version is already shown, no new element added.

test('the status bar version label copies its text on click, without changing the active mode', async ({ page }) => {
  await openEditor(page);
  const expected = await page.evaluate(() => (typeof COMMIT !== 'undefined' && COMMIT) ? `${VERSION}.${COMMIT}` : VERSION);

  const label = page.locator('#version-label');
  await expect(label).toContainText(expected);

  await page.evaluate(() => {
    (window as any).__copied = null;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: (s: string) => { (window as any).__copied = s; return Promise.resolve(); } },
    });
  });

  await expect(page.locator('#tab-map')).toHaveClass(/active/);
  await label.click();

  expect(await page.evaluate(() => (window as any).__copied)).toBe(expected);
  await expect(page.locator('#tab-map')).toHaveClass(/active/);
  await expect(page.locator('.toast').last()).toContainText('Copied');
});
