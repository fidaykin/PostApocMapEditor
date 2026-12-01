import { test, expect } from '@playwright/test';
import { openEditor } from './helpers';

// ClickUp 1an60dzzdmm: the editor's version is currently visible only in the browser tab's tooltip (<title>).
// Add a quick-copy affordance to the Top Panel (#toolbar), positioned so it never interferes with mode-tab
// navigation (pinned to the panel's right edge, independent of the mode tabs and the per-mode tool groups).

test('the toolbar shows a version chip with VERSION.COMMIT, and clicking it copies that text without changing the active mode', async ({ page }) => {
  await openEditor(page);
  const expected = await page.evaluate(() => (typeof COMMIT !== 'undefined' && COMMIT) ? `${VERSION}.${COMMIT}` : VERSION);

  const chip = page.locator('#toolbar-version-copy');
  await expect(chip).toContainText(expected);

  await page.evaluate(() => {
    (window as any).__copied = null;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: (s: string) => { (window as any).__copied = s; return Promise.resolve(); } },
    });
  });

  await expect(page.locator('#tab-map')).toHaveClass(/active/);
  await chip.click();

  expect(await page.evaluate(() => (window as any).__copied)).toBe(expected);
  await expect(page.locator('#tab-map')).toHaveClass(/active/);   // the click never calls App.setMode
});

test('copying the version shows a confirmation toast', async ({ page }) => {
  await openEditor(page);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.resolve() } });
  });
  await page.locator('#toolbar-version-copy').click();
  await expect(page.locator('.toast').last()).toContainText('Copied');
});
