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

test.describe('keysDbValidate (the bindIdField validate() contract, generalizing _keyHint)', () => {
  async function setupWithKey(page: Page) {
    await page.setViewportSize({ width: 1400, height: 900 });
    await openEditor(page, { gh: new FakeGitHub() });
    await page.evaluate(() => LocalizationKeys.add('core_test_key', 'Core Test English', ''));
  }

  test('returns ok with the English hint when the key exists', async ({ page }) => {
    await setupWithKey(page);
    const result = await page.evaluate(() => keysDbValidate(() => 'core_test_key')());
    expect(result.state).toBe('ok');
    expect(result.hint).toContain('Core Test English');
  });

  test('returns invalid when the key does not exist', async ({ page }) => {
    await setupWithKey(page);
    const result = await page.evaluate(() => keysDbValidate(() => 'no_such_key')());
    expect(result.state).toBe('invalid');
  });

  test('returns unavailable when LocalizationKeys has not loaded any entries', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await openEditor(page, { gh: new FakeGitHub() });
    await page.evaluate(() => { LocalizationKeys.getEntries().length = 0; });
    const result = await page.evaluate(() => keysDbValidate(() => 'anything')());
    expect(result.state).toBe('unavailable');
  });
});

test.describe('Buildings textId/descIdleId/descBuildId migrated onto bindIdField + keysDbValidate', () => {
  async function setup(page: Page) {
    await page.setViewportSize({ width: 1400, height: 900 });
    await openEditor(page, { gh: new FakeGitHub() });
    await page.evaluate(() => LocalizationKeys.add('core_test_key', 'Core Test English', ''));
    await seedBuildings(page, [{ id: 'CoreTest_KeyBld_1', type: 'Ground Building', buildingCategory: 'Standard', canBuild: true, availableTiles: [], spriteName: 'x' }]);
    await page.evaluate(() => App.setMode('buildings'));
    await page.locator('#bld-list .hexdb-list-row', { hasText: /^CoreTest_KeyBld_1$/ }).click();
  }

  test('typing an existing key shows the English hint, trims on blur, and saves', async ({ page }) => {
    await setup(page);
    const input = page.locator('#bld-f-textId');
    await input.fill('  core_test_key  ');
    await input.blur();
    await expect(input).toHaveValue('core_test_key');
    await expect(page.locator('#bld-f-textId + .idfield-hint')).toContainText('Core Test English');
    const rec = await page.evaluate(() => BldDB.getAll().find((b: any) => b.id === 'CoreTest_KeyBld_1'));
    expect(rec.textId).toBe('core_test_key');
  });

  test('typing an unknown key marks the field invalid', async ({ page }) => {
    await setup(page);
    const input = page.locator('#bld-f-descIdleId');
    await input.fill('no_such_key');
    await expect(input).toHaveClass(/idfield-invalid/);
  });
});

test.describe('Actions textId/idDescription: trim + validate against Keys DB (closes the 4 remaining ticketed gaps)', () => {
  async function setup(page: Page) {
    await page.setViewportSize({ width: 1400, height: 900 });
    await openEditor(page, { gh: new FakeGitHub() });
    await page.evaluate(() => LocalizationKeys.add('core_test_key', 'Core Test English', ''));
    await page.evaluate(() => App.setMode('actions'));
    await page.evaluate(() => ActionsDB.add());
  }

  test('textId trims on blur', async ({ page }) => {
    await setup(page);
    const input = page.locator('#act-f-textId');
    await input.fill('  core_test_key  ');
    await input.blur();
    await expect(input).toHaveValue('core_test_key');
    const rec = await page.evaluate(() => ActionsDB.getAll()[0]);
    expect(rec.textId).toBe('core_test_key');
  });

  test('textId flags a non-existent key', async ({ page }) => {
    await setup(page);
    const input = page.locator('#act-f-textId');
    await input.fill('no_such_key');
    await expect(input).toHaveClass(/idfield-invalid/);
  });

  test('idDescription trims on blur', async ({ page }) => {
    await setup(page);
    const input = page.locator('#act-f-idDescription');
    await input.fill('  core_test_key  ');
    await input.blur();
    await expect(input).toHaveValue('core_test_key');
    const rec = await page.evaluate(() => ActionsDB.getAll()[0]);
    expect(rec.idDescription).toBe('core_test_key');
  });

  test('idDescription flags a non-existent key', async ({ page }) => {
    await setup(page);
    const input = page.locator('#act-f-idDescription');
    await input.fill('no_such_key');
    await expect(input).toHaveClass(/idfield-invalid/);
  });
});

test.describe('Settlements textId / Upgrades descriptionId: trim + validate against Keys DB (un-ticketed, same gap shape)', () => {
  test('Settlements textId trims on blur and flags a non-existent key', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await openEditor(page, { gh: new FakeGitHub() });
    await page.evaluate(() => LocalizationKeys.add('core_test_key', 'Core Test English', ''));
    await page.evaluate(() => App.setMode('settlements'));
    await page.evaluate(() => SttDB.add());

    const input = page.locator('#stt-f-textId');
    await input.fill('  core_test_key  ');
    await input.blur();
    await expect(input).toHaveValue('core_test_key');

    await input.fill('no_such_key');
    await expect(input).toHaveClass(/idfield-invalid/);
  });

  test('Upgrades descriptionId trims on blur and flags a non-existent key', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await openEditor(page, { gh: new FakeGitHub() });
    await page.evaluate(() => LocalizationKeys.add('core_test_key', 'Core Test English', ''));
    await page.evaluate(() => App.setMode('upgrades'));
    await page.evaluate(() => UpgDB.add());

    const input = page.locator('#upg-f-descriptionId');
    await input.fill('  core_test_key  ');
    await input.blur();
    await expect(input).toHaveValue('core_test_key');

    await input.fill('no_such_key');
    await expect(input).toHaveClass(/idfield-invalid/);
  });
});

test.describe('bindTagField (Hex DB Available Tiles field)', () => {
  async function setupTagField(page: Page) {
    await setup(page, [
      { id: 'CoreTag_Known_1', type: 'Plains', biome: 'Summer', filterCategory: 'FilterTerrain', spriteName: 'x', terrainTypeId: -1 },
    ]);
    await page.locator('.hexdb-list-row', { hasText: /^CoreTest_Plain_1$/ }).click();
    await page.locator('.hexdb-section-hdr[data-key="build"]').click();
    const canBuild = page.locator('[data-field="canBuild"]');
    if (!(await canBuild.isChecked())) await canBuild.click();
    return page.locator('[data-tags-field="buildAvailableTiles"]');
  }

  test('trims a value on Enter before adding the chip', async ({ page }) => {
    const container = await setupTagField(page);
    const input = container.locator('.hexdb-tag-input');
    await input.fill('  CoreTag_Known_1  ');
    await input.press('Enter');
    await expect(container.locator('.hexdb-tag', { hasText: 'CoreTag_Known_1' })).toBeVisible();
    const rec = await page.evaluate(() => HexDB.getAll().find((h: any) => h.id === 'CoreTest_Plain_1'));
    expect(rec.buildAvailableTiles).toEqual(['CoreTag_Known_1']);
  });

  test('marks a chip invalid when its id is not in validateAgainst()', async ({ page }) => {
    const container = await setupTagField(page);
    const input = container.locator('.hexdb-tag-input');
    await input.fill('No_Such_Tile');
    await input.press('Enter');
    await expect(container.locator('.hexdb-tag', { hasText: 'No_Such_Tile' })).toHaveClass(/idfield-invalid/);
  });

  test('Hex DB Available Tiles field now has a Pick button', async ({ page }) => {
    const container = await setupTagField(page);
    await expect(container.locator('.hexdb-tag-pick')).toBeVisible();
  });

  test('a tile TYPE (not just an id) is accepted, not flagged invalid', async ({ page }) => {
    const container = await setupTagField(page);
    const input = container.locator('.hexdb-tag-input');
    await input.fill('Plains');
    await input.press('Enter');
    await expect(container.locator('.hexdb-tag', { hasText: 'Plains' })).not.toHaveClass(/idfield-invalid/);
  });

  test('removing the last chip leaves no stale DOM and the Pick modal still opens', async ({ page }) => {
    const container = await setupTagField(page);
    const input = container.locator('.hexdb-tag-input');
    await input.fill('CoreTag_Known_1');
    await input.press('Enter');
    await container.locator('.hexdb-tag-remove').click();
    await expect(container.locator('.hexdb-tag')).toHaveCount(0);
    await container.locator('.hexdb-tag-pick').click();
    await expect(page.locator('#tag-picker-modal')).toBeVisible();
  });
});

test.describe('Un-ticketed single-value gaps: destroyTransformTo (Hex DB, Buildings), Upgrades trigger', () => {
  test('Hex DB destroyTransformTo flags a hex id that does not exist', async ({ page }) => {
    await setup(page);
    await page.locator('.hexdb-list-row', { hasText: /^CoreTest_Plain_1$/ }).click();
    await page.locator('.hexdb-section-hdr[data-key="destroy"]').click();
    const chk = page.locator('[data-field="canDestroy"]');
    if (!(await chk.isChecked())) await chk.click();
    const input = page.locator('[data-field="destroyTransformTo"]');
    await input.fill('No_Such_Hex');
    await expect(input).toHaveClass(/idfield-invalid/);
  });

  test('Buildings destroyTransformTo flags a hex id that does not exist', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await openEditor(page, { gh: new FakeGitHub() });
    await seedBuildings(page, [{ id: 'CoreTest_DestroyBld_1', type: 'Ground Building', buildingCategory: 'Standard', canBuild: true, canDestroy: true, destroyTransformToMode: 'HexID', destroyTransformTo: '', spriteName: 'x' }]);
    await page.evaluate(() => App.setMode('buildings'));
    await page.locator('#bld-list .hexdb-list-row', { hasText: /^CoreTest_DestroyBld_1$/ }).click();
    const body = page.locator('.hexdb-section-body[data-sec="destroy"]');
    if (!(await body.isVisible())) await page.locator('.hexdb-section-hdr[data-sec="destroy"]').click();
    const input = page.locator('#bld-f-destroyTransformTo');
    await input.fill('No_Such_Hex');
    await expect(input).toHaveClass(/idfield-invalid/);
  });

  test('Upgrades trigger flags an upgrade id that does not exist', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await openEditor(page, { gh: new FakeGitHub() });
    await page.evaluate(() => App.setMode('upgrades'));
    await page.evaluate(() => UpgDB.add());
    await page.locator('#upg-f-isGroup').check();
    const input = page.locator('#upg-f-trigger');
    await input.fill('No_Such_Upgrade');
    await expect(input).toHaveClass(/idfield-invalid/);
  });
});
