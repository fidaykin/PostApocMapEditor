import { test, expect, Page } from '@playwright/test';
import { openEditor } from './helpers';

// "Quick tool" field of Buildings, Actions and buildable hexes (ClickUp 1an60e030h9, 1an60e037b3): Off / On, stored only when Off.
// The old "On + highlight" value is gone (the green tint was removed from the game); a stored Highlight reads as On.

async function newBuilding(page: Page) {
  await page.evaluate(() => App.setMode('buildings'));
  await page.evaluate(() => BldDB.add());
  await expect(page.locator('#bld-f-id')).toBeVisible();
}
const lastBld = (page: Page) => page.evaluate(() => { const a = BldDB.getAll(); return a[a.length - 1]; });
const lastAct = (page: Page) => page.evaluate(() => { const a = ActionsDB.getAll(); return a[a.length - 1]; });

async function openHex(page: Page, rec: object) {
  await page.evaluate(r => HexDB.addEntries([r]), rec);
  await page.evaluate(() => App.setMode('hexdb'));
  await page.locator('#hexdb-list .hexdb-list-row', { hasText: new RegExp('^' + (rec as any).id + '$') }).first().click();
  const build = page.locator('#hexdb-right .hexdb-section-hdr[data-key="build"]');
  if (await page.locator('#hexdb-right .hexdb-section.collapsed .hexdb-section-hdr[data-key="build"]').count()) await build.click();   // BUILD starts folded
}
const hexRec = (page: Page, id: string) => page.evaluate(i => HexDB.getAll().find((h: any) => h.id === i), id);

test.describe('Quick tool field', () => {
  test('a plain building shows On and stores nothing; Off is stored; going back to On removes the field; there is no third option', async ({ page }) => {
    await openEditor(page);
    await newBuilding(page);
    await expect(page.locator('#bld-f-quickTool')).toHaveValue('On');
    await expect(page.locator('#bld-f-quickTool option')).toHaveText(['Off', 'On']);
    expect((await lastBld(page)).quickTool).toBeUndefined();
    await page.selectOption('#bld-f-quickTool', 'Off');
    expect((await lastBld(page)).quickTool).toBe('Off');
    await page.selectOption('#bld-f-quickTool', 'On');
    expect((await lastBld(page)).quickTool).toBeUndefined();
  });

  test('a road and a bridge show On as well (no road default any more)', async ({ page }) => {
    await openEditor(page);
    await newBuilding(page);
    await page.locator('#bld-f-isRoad').check();
    await expect(page.locator('#bld-f-quickTool')).toHaveValue('On');
    await page.selectOption('#bld-f-quickTool', 'Off');
    expect((await lastBld(page)).quickTool).toBe('Off');
    await page.locator('#bld-f-isRoad').uncheck();
    await page.selectOption('#bld-f-buildingCategory', 'Bridge');
    await expect(page.locator('#bld-f-quickTool')).toHaveValue('Off');
  });

  test('older data without the field loads and shows On; Off is kept; a stored Highlight reads as On and is dropped on the next save', async ({ page }) => {
    await openEditor(page);
    await page.evaluate(() => BldDB.load(JSON.stringify({ buildings: [
      { id: 'Farm_Old', package: 'postapoc' }, { id: 'Road_Old', package: 'postapoc', isRoad: true, quickTool: 'Highlight' }, { id: 'Mill_Off', package: 'postapoc', quickTool: 'Off' }] })));
    const q = await page.evaluate(() => Object.fromEntries(BldDB.getAll().map((b: any) => [b.id, b.quickTool])));
    expect(q).toEqual({ Farm_Old: undefined, Road_Old: 'Highlight', Mill_Off: 'Off' });
    await page.evaluate(() => App.setMode('buildings'));
    await page.locator('#bld-list .hexdb-list-row', { hasText: /^Road_Old$/ }).first().click();
    await expect(page.locator('#bld-f-quickTool')).toHaveValue('On');
    await page.selectOption('#bld-f-quickTool', 'Off');
    await page.selectOption('#bld-f-quickTool', 'On');
    expect((await page.evaluate(() => BldDB.getAll().find((b: any) => b.id === 'Road_Old').quickTool))).toBeUndefined();
  });

  test('an action shows On, and Off is stored on it', async ({ page }) => {
    await openEditor(page);
    await page.evaluate(() => App.setMode('actions'));
    await page.evaluate(() => ActionsDB.add());
    await expect(page.locator('#act-f-quickTool')).toHaveValue('On');
    await expect(page.locator('#act-f-quickTool option')).toHaveText(['Off', 'On']);
    await page.selectOption('#act-f-quickTool', 'Off');
    expect((await lastAct(page)).quickTool).toBe('Off');
    await page.selectOption('#act-f-quickTool', 'On');
    expect((await lastAct(page)).quickTool).toBeUndefined();
  });

  test('the field is written into the saved building file', async ({ page }) => {
    await openEditor(page);
    await newBuilding(page);
    await page.selectOption('#bld-f-quickTool', 'Off');
    const json = await page.evaluate(() => BldDB.getJson());
    expect(JSON.parse(json).buildings.at(-1).quickTool).toBe('Off');
  });

  test('HEX DB: a buildable hex shows On, Off is stored in the record and back to On removes it', async ({ page }) => {
    await openEditor(page);
    await openHex(page, { id: 'Pp_Forest_1', package: 'pp', type: 'Plains', canBuild: true });
    await expect(page.locator('#hexdb-quickTool')).toBeEnabled();
    await expect(page.locator('#hexdb-quickTool')).toHaveValue('On');
    expect((await hexRec(page, 'Pp_Forest_1')).quickTool).toBeUndefined();
    await page.selectOption('#hexdb-quickTool', 'Off');
    expect((await hexRec(page, 'Pp_Forest_1')).quickTool).toBe('Off');
    await page.selectOption('#hexdb-quickTool', 'On');
    expect((await hexRec(page, 'Pp_Forest_1')).quickTool).toBeUndefined();
  });

  test('HEX DB: the field is disabled while "hex can be built" is off, a stored Off survives a reload of the record, other fields do not write it', async ({ page }) => {
    await openEditor(page);
    await openHex(page, { id: 'Pp_Rock_1', package: 'pp', type: 'Plains', canBuild: false, quickTool: 'Off' });
    await expect(page.locator('#hexdb-quickTool')).toBeDisabled();
    await expect(page.locator('#hexdb-quickTool')).toHaveValue('Off');
    await page.locator('#hexdb-right [data-field="canBuild"]').check();
    await expect(page.locator('#hexdb-quickTool')).toBeEnabled();
    await expect(page.locator('#hexdb-quickTool')).toHaveValue('Off');
    expect((await hexRec(page, 'Pp_Rock_1')).quickTool).toBe('Off');
  });

  test('HEX DB: a hex with a stored Highlight reads as On', async ({ page }) => {
    await openEditor(page);
    await openHex(page, { id: 'Pp_Old_1', package: 'pp', type: 'Plains', canBuild: true, quickTool: 'Highlight' });
    await expect(page.locator('#hexdb-quickTool')).toHaveValue('On');
  });
});
