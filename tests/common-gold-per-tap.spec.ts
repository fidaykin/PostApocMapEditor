import { test, expect } from '@playwright/test';
import { openEditor, FakeGitHub, quiesceAfterDialog } from './helpers';

// ClickUp 1an60e011qy: 💰/tap was shown twice (Hex and Buildings tabs) with values that could differ.
// It is one Common setting: one field, published with Publish Common Data (common_settings.json).

test.describe('Common 💰/tap is one field published as Common (1an60e011qy)', () => {
  test('the editor has exactly one 💰/tap input, on the Hex tab', async ({ page }) => {
    await openEditor(page, {});
    expect(await page.locator('#common-gold-per-tap').count()).toBe(1);
    expect(await page.locator('#bld-common-gold-per-tap').count()).toBe(0);
    expect(await page.locator('input[title*="Gold cost per tap"]').count()).toBe(1);
  });

  test('CommonDB.export carries goldPerTap equal to the field', async ({ page }) => {
    await openEditor(page, {});
    await page.evaluate(() => HexDB.setCommonGoldPerTap(100));
    const out = await page.evaluate(() => JSON.parse(CommonDB.export()));
    expect(out.goldPerTap).toBe(100);
  });

  test('a value loaded with the hex database shows in the field and in Common data', async ({ page }) => {
    await openEditor(page, {});
    await page.evaluate(() => HexDB.loadFromObject({ version: 1, common: { goldPerTap: 40 }, hexes: [] }));
    expect(await page.locator('#common-gold-per-tap').inputValue()).toBe('40');
    expect(await page.evaluate(() => JSON.parse(CommonDB.export()).goldPerTap)).toBe(40);
  });

  test('Publish Common Data writes goldPerTap into common_settings.json', async ({ page }) => {
    const gh = new FakeGitHub();
    await openEditor(page, { gh, pat: true });
    await page.evaluate(() => HexDB.setCommonGoldPerTap(100));
    await page.evaluate(() => { void GitHubSync.publishCommon(); });
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect.poll(() => gh.putPaths()).toContain('common_settings.json');
    await quiesceAfterDialog(page);
    const put = gh.puts.find(p => p.path === 'common_settings.json')!;
    expect(JSON.parse(put.text).goldPerTap).toBe(100);
  });

  test('the tooltip says it is published with Publish Common Data', async ({ page }) => {
    await openEditor(page, {});
    const t = await page.locator('#common-gold-per-tap').getAttribute('title');
    expect(t).toContain('Publish Common Data');
  });
});
