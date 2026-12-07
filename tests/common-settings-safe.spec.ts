import { test, expect } from '@playwright/test';
import { openEditor, FakeGitHub, quiesceAfterDialog } from './helpers';

// ClickUp 1an60e011t7. The Common form was never loaded from the server, so Publish Common Data would have written
// its defaults (every baseStorageSettings 0, ...) over the real file and the game applies those over its asset.
// A publish may now only add 💰/tap and what the user actually changed.

const SERVER = { foodSpoilageRate: 0.05, note: 'kept' };
const exportJson = (page: any) => page.evaluate(() => JSON.parse(CommonDB.export()));

test.describe('Publish Common Data never writes Common form defaults (1an60e011t7)', () => {
  test('a server file with only foodSpoilageRate stays that, plus goldPerTap', async ({ page }) => {
    const gh = new FakeGitHub(); gh.setJson('common_settings.json', SERVER);
    await openEditor(page, { gh });
    await page.evaluate(() => HexDB.setCommonGoldPerTap(100));
    const out = await exportJson(page);
    expect(out).toEqual({ foodSpoilageRate: 0.05, note: 'kept', goldPerTap: 100 });
  });

  test('resources from the server survive untouched (baseStorageSettings 8000 is not reset)', async ({ page }) => {
    const gh = new FakeGitHub();
    const resources = [{ type: 'Food', requiresStorage: true, usesFoodFormula: false, baseStorageSettings: 8000 }];
    gh.setJson('common_settings.json', { foodSpoilageRate: 0, baseFoodIncome: 0, resources });
    await openEditor(page, { gh });
    const out = await exportJson(page);
    expect(out.resources.find((r: any) => r.type === 'Food').baseStorageSettings).toBe(8000);
    expect(out.foodSpoilageRate).toBe(0);
  });

  test('with no common_settings.json on the server (404) only goldPerTap is published', async ({ page }) => {
    await openEditor(page, { gh: new FakeGitHub() });
    expect(await exportJson(page)).toEqual({ goldPerTap: 10 });
  });

  test('a value the user changes in the form is published, the rest is not added', async ({ page }) => {
    const gh = new FakeGitHub(); gh.setJson('common_settings.json', SERVER);
    await openEditor(page, { gh });
    await page.evaluate(() => { App.setMode('common'); });
    await page.locator('#common-base-food').fill('7');
    await page.locator('#common-base-food').dispatchEvent('change');
    const out = await exportJson(page);
    expect(out.baseFoodIncome).toBe(7);
    expect(out.resources).toBeUndefined();
    expect(out.storageCapacity).toBeUndefined();
  });

  test('Publish Common Data writes a safe common_settings.json', async ({ page }) => {
    const gh = new FakeGitHub(); gh.setJson('common_settings.json', SERVER);
    await openEditor(page, { gh, pat: true });
    await page.evaluate(() => HexDB.setCommonGoldPerTap(100));
    await page.evaluate(() => { void GitHubSync.publishCommon(); });
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect.poll(() => gh.putPaths()).toContain('common_settings.json');
    await quiesceAfterDialog(page);
    const put = gh.puts.find(p => p.path === 'common_settings.json')!;
    expect(JSON.parse(put.text)).toEqual({ foodSpoilageRate: 0.05, note: 'kept', goldPerTap: 100 });
  });
});
