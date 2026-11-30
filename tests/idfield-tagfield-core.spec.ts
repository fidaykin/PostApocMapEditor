import { test, expect, Page } from '@playwright/test';
import { openEditor, FakeGitHub, seedHexes, seedBuildings } from './helpers';

// Shared ID/reference-field validation component (docs/superpowers/specs/2026-11-30-shared-id-field-validation-design.md).
// This file tests bindIdField/bindTagField themselves, independent of which tab is using them; per-tab regressions
// stay in that tab's own existing spec file (building-form-validation.spec.ts, actions-db.spec.ts, ...).

const HEX = { id: 'CoreTest_Plain_1', type: 'Plains', biome: 'Summer', filterCategory: 'FilterTerrain', spriteName: 'CoreTest_Plain_1', terrainTypeId: -1 };

async function setup(page: Page, extraHexes: object[] = []) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openEditor(page, { gh: new FakeGitHub() });
  await seedHexes(page, [HEX, ...extraHexes]);
  await page.evaluate(() => App.setMode('hexdb'));
}

test.describe('bindIdField (Hex DB id field)', () => {
  test('trims on blur and resyncs the input value', async ({ page }) => {
    await setup(page);
    await page.locator('.hexdb-list-row', { hasText: /^CoreTest_Plain_1$/ }).click();
    const input = page.locator('#hexdb-id');
    await input.fill('  CoreTest_Plain_9  ');
    await input.blur();
    await expect(input).toHaveValue('CoreTest_Plain_9');
    const rec = await page.evaluate(() => HexDB.getAll().find((h: any) => h.id === 'CoreTest_Plain_9'));
    expect(rec).toBeTruthy();
  });

  test('an already-duplicate id shows invalid immediately on render, before any edit', async ({ page }) => {
    // Two hexes sharing the same id+package: a real authoring mistake per the existing _isDuplicate rule.
    await setup(page);
    // getAll() returns HexDB's live array; addEntries would merge same-id+package records instead of
    // duplicating them, so a true duplicate (the real-world authoring mistake this check guards against)
    // is injected directly, then the list is re-rendered by cycling the mode.
    await page.evaluate(h => { HexDB.getAll().push(h); }, { ...HEX });
    await page.evaluate(() => App.setMode('map'));
    await page.evaluate(() => App.setMode('hexdb'));
    await page.fill('#hexdb-search', 'CoreTest_Plain_1');
    await page.locator('.hexdb-list-row', { hasText: /^CoreTest_Plain_1$/ }).nth(1).click();
    await expect(page.locator('#hexdb-id')).toHaveClass(/idfield-invalid/);
  });

  test('a non-duplicate id does not show invalid', async ({ page }) => {
    await setup(page);
    await page.locator('.hexdb-list-row', { hasText: /^CoreTest_Plain_1$/ }).click();
    await expect(page.locator('#hexdb-id')).not.toHaveClass(/idfield-invalid/);
  });
});

test.describe('bindIdField: plain id fields trim on blur and resync the input (ticket: Actions ID field trim)', () => {
  test('Buildings #bld-f-id', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await openEditor(page, { gh: new FakeGitHub() });
    await seedBuildings(page, [{ id: 'CoreTest_Bld_1', type: 'Ground Building', buildingCategory: 'Standard', canBuild: true, availableTiles: [], spriteName: 'x' }]);
    await page.evaluate(() => App.setMode('buildings'));
    await page.locator('#bld-list .hexdb-list-row', { hasText: /^CoreTest_Bld_1$/ }).click();
    const input = page.locator('#bld-f-id');
    await input.fill('  CoreTest_Bld_9  ');
    await input.blur();
    await expect(input).toHaveValue('CoreTest_Bld_9');
  });

  test('Settlements #stt-f-id', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await openEditor(page, { gh: new FakeGitHub() });
    await page.evaluate(() => App.setMode('settlements'));
    await page.evaluate(() => SttDB.add());
    const input = page.locator('#stt-f-id');
    await input.fill('  CoreTest_Stt_1  ');
    await input.blur();
    await expect(input).toHaveValue('CoreTest_Stt_1');
  });

  test('Upgrades #upg-f-id', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await openEditor(page, { gh: new FakeGitHub() });
    await page.evaluate(() => App.setMode('upgrades'));
    await page.evaluate(() => UpgDB.add());
    const input = page.locator('#upg-f-id');
    await input.fill('  CoreTest_Upg_1  ');
    await input.blur();
    await expect(input).toHaveValue('CoreTest_Upg_1');
  });

  test('Actions #act-f-id (the ticketed bug: model trims but the visible input never resynced)', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await openEditor(page, { gh: new FakeGitHub() });
    await page.evaluate(() => App.setMode('actions'));
    await page.evaluate(() => ActionsDB.add());
    const input = page.locator('#act-f-id');
    await input.fill('  CoreTest_Act_1  ');
    await input.blur();
    await expect(input).toHaveValue('CoreTest_Act_1');
    const rec = await page.evaluate(() => ActionsDB.getAll().find((a: any) => a.id === 'CoreTest_Act_1'));
    expect(rec).toBeTruthy();
  });
});
