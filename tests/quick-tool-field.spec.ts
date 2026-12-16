import { test, expect, Page } from '@playwright/test';
import { openEditor } from './helpers';

// "Quick tool" field of Buildings and Actions (ClickUp 1an60e030h9, stage 2): Off / On / On + highlight, stored only when it differs
// from the default (roads and bridges On + highlight, everything else On).

async function newBuilding(page: Page) {
  await page.evaluate(() => App.setMode('buildings'));
  await page.evaluate(() => BldDB.add());
  await expect(page.locator('#bld-f-id')).toBeVisible();
}
const lastBld = (page: Page) => page.evaluate(() => { const a = BldDB.getAll(); return a[a.length - 1]; });

test.describe('Quick tool field', () => {
  test('a plain building shows On and stores nothing; Off and On + highlight are stored; going back to On removes the field', async ({ page }) => {
    await openEditor(page);
    await newBuilding(page);
    await expect(page.locator('#bld-f-quickTool')).toHaveValue('On');
    expect((await lastBld(page)).quickTool).toBeUndefined();
    await page.selectOption('#bld-f-quickTool', 'Off');
    expect((await lastBld(page)).quickTool).toBe('Off');
    await page.selectOption('#bld-f-quickTool', 'Highlight');
    expect((await lastBld(page)).quickTool).toBe('Highlight');
    await page.selectOption('#bld-f-quickTool', 'On');
    expect((await lastBld(page)).quickTool).toBeUndefined();
  });

  test('a road shows On + highlight by default, and so does a bridge; the option text is readable', async ({ page }) => {
    await openEditor(page);
    await newBuilding(page);
    await page.locator('#bld-f-isRoad').check();
    await expect(page.locator('#bld-f-quickTool')).toHaveValue('Highlight');
    await expect(page.locator('#bld-f-quickTool option:checked')).toHaveText('On + highlight');
    expect((await lastBld(page)).quickTool).toBeUndefined();
    await page.locator('#bld-f-isRoad').uncheck();
    await expect(page.locator('#bld-f-quickTool')).toHaveValue('On');
    await page.selectOption('#bld-f-buildingCategory', 'Bridge');
    await expect(page.locator('#bld-f-quickTool')).toHaveValue('Highlight');
  });

  test('a road set to Off keeps Off; On on a road is stored (it differs from the road default)', async ({ page }) => {
    await openEditor(page);
    await newBuilding(page);
    await page.locator('#bld-f-isRoad').check();
    await page.selectOption('#bld-f-quickTool', 'Off');
    expect((await lastBld(page)).quickTool).toBe('Off');
    await page.selectOption('#bld-f-quickTool', 'On');
    expect((await lastBld(page)).quickTool).toBe('On');
  });

  test('older data without the field loads and shows the default; a stored value is kept on load', async ({ page }) => {
    await openEditor(page);
    await page.evaluate(() => BldDB.load(JSON.stringify({ buildings: [
      { id: 'Farm_Old', package: 'postapoc' }, { id: 'Road_Old', package: 'postapoc', isRoad: true }, { id: 'Mill_Off', package: 'postapoc', quickTool: 'Off' }] })));
    const q = await page.evaluate(() => Object.fromEntries(BldDB.getAll().map((b: any) => [b.id, b.quickTool])));
    expect(q).toEqual({ Farm_Old: undefined, Road_Old: undefined, Mill_Off: 'Off' });
  });

  test('an action shows On, and Off / On + highlight are stored on it', async ({ page }) => {
    await openEditor(page);
    await page.evaluate(() => App.setMode('actions'));
    await page.evaluate(() => ActionsDB.add());
    await expect(page.locator('#act-f-quickTool')).toHaveValue('On');
    await page.selectOption('#act-f-quickTool', 'Highlight');
    expect((await page.evaluate(() => { const a = ActionsDB.getAll(); return a[a.length - 1].quickTool; }))).toBe('Highlight');
    await page.selectOption('#act-f-quickTool', 'On');
    expect((await page.evaluate(() => { const a = ActionsDB.getAll(); return a[a.length - 1].quickTool; }))).toBeUndefined();
  });

  test('the field is written into the saved building file', async ({ page }) => {
    await openEditor(page);
    await newBuilding(page);
    await page.selectOption('#bld-f-quickTool', 'Off');
    const json = await page.evaluate(() => BldDB.getJson());
    expect(JSON.parse(json).buildings.at(-1).quickTool).toBe('Off');
  });
});
