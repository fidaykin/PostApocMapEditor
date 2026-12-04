import { test, expect, Page } from '@playwright/test';
import { openEditor, FakeGitHub, seedHexes, seedBuildings } from './helpers';

// ClickUp 869fnynpr (Buildings > Build > Tiles Type value is validated), 869e2pd4r + 1an60e00288 (Buildings >
// Destroy > Transform to: hint, Pick), 1an60e0029u + 1an60e002a8 (the same for Hex DB).
const HEX = (id: string, type: string, extra: object = {}) =>
  ({ id, type, biome: 'Summer', filterCategory: 'FilterTerrain', spriteName: id, terrainTypeId: -1, ...extra });
const BLD = {
  id: 'PickTest_1', type: 'Ground Building', buildingCategory: 'Standard', canBuild: true, canDestroy: true,
  destroyTransformToMode: 'HexID', destroyTransformTo: '', availableTiles: [] as string[], additionalBuildCondition: true,
  tilesTypeMode: 'HexID', tilesTypeValue: '', price: [{ type: 'Gold', amount: 5 }], spriteName: 'PickTest_1',
};
const HEXES = [HEX('PickHex_Plain_1', 'Plains', { canDestroy: true, destroyTransformTo: '' }), HEX('PickHex_Lake_1', 'Water')];

async function boot(page: Page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openEditor(page, { gh: new FakeGitHub() });
  await seedHexes(page, HEXES.map(h => ({ ...h })));
}
async function openBuilding(page: Page, extra: Partial<typeof BLD> = {}) {
  await boot(page);
  await seedBuildings(page, [{ ...BLD, ...extra }]);
  await page.evaluate(() => App.setMode('buildings'));
  await page.locator('#bld-list .hexdb-list-row', { hasText: /^PickTest_1$/ }).click();
  for (const sec of ['destroy', 'build']) {
    const body = page.locator(`.hexdb-section-body[data-sec="${sec}"]`);
    if (!(await body.isVisible())) await page.locator(`.hexdb-section-hdr[data-sec="${sec}"]`).click();
  }
}
const bld = (page: Page) => page.evaluate(() => BldDB.getAll().find((b: any) => b.id === 'PickTest_1'));
const hex = (page: Page) => page.evaluate(() => HexDB.getAll().find((h: any) => h.id === 'PickHex_Plain_1'));
async function pick(page: Page, modal: 'value' | 'tag', id: string) {
  await page.locator(`#${modal}-picker-body input[data-id="${id}"]`).check();
  await page.locator(`#${modal}-picker-modal button`, { hasText: 'Apply' }).click();
}
const INVALID = /idfield-invalid/;

test.describe('Buildings: Tiles Type value is validated', () => {
  test('HexID: an unknown or edited id is red, Enter trims and confirms a known one', async ({ page }) => {
    await openBuilding(page);
    const f = page.locator('#bld-f-tilesTypeValue');
    await expect(f).toHaveAttribute('placeholder', 'Tile ID+Enter');
    await expect(f).not.toHaveClass(INVALID);
    await f.fill('PickHex_Plain_1_FAIL');
    await expect(f).toHaveClass(INVALID);
    await f.fill('  PickHex_Plain_1  ');
    await f.press('Enter');
    await expect(f).toHaveValue('PickHex_Plain_1');
    await expect(f).not.toHaveClass(INVALID);
    expect((await bld(page)).tilesTypeValue).toBe('PickHex_Plain_1');
    await f.fill('Plains'); // a type is not an id
    await expect(f).toHaveClass(INVALID);
  });

  test('Type: only a tile type is accepted', async ({ page }) => {
    await openBuilding(page, { tilesTypeMode: 'Type', tilesTypeValue: 'NoSuchType' });
    const f = page.locator('#bld-f-tilesTypeValue');
    await expect(f).toHaveAttribute('placeholder', 'Type+Enter');
    await expect(f).toHaveClass(INVALID); // stored bad value is flagged on open
    await f.fill('PickHex_Plain_1');
    await expect(f).toHaveClass(INVALID);
    await f.fill('Water');
    await expect(f).not.toHaveClass(INVALID);
  });

  test('picking from the list clears the red frame', async ({ page }) => {
    await openBuilding(page, { tilesTypeValue: 'NoSuchId' });
    await page.locator('#bld-tilesType-pick').click();
    await pick(page, 'value', 'PickHex_Lake_1');
    await expect(page.locator('#bld-f-tilesTypeValue')).not.toHaveClass(INVALID);
    expect((await bld(page)).tilesTypeValue).toBe('PickHex_Lake_1');
  });
});

test.describe('Buildings: Destroy > Transform to', () => {
  test('hint, Pick lists tiles and buildings (single choice), the choice is saved and not red', async ({ page }) => {
    await openBuilding(page, { destroyTransformTo: 'NoSuchId' });
    const f = page.locator('#bld-f-destroyTransformTo');
    await expect(f).toHaveAttribute('placeholder', 'Tile or Building ID+Enter');
    await expect(f).toHaveClass(INVALID);
    await page.locator('#bld-destroyTransformTo-pick').click();
    await expect(page.locator('#tag-picker-body input[data-id="PickTest_1"]')).toHaveCount(1);
    await expect(page.locator('#tag-picker-body input[data-id="Plains"]')).toHaveCount(0);
    await pick(page, 'tag', 'PickHex_Lake_1');
    await expect(f).toHaveValue('PickHex_Lake_1');
    await expect(f).not.toHaveClass(INVALID);
    expect((await bld(page)).destroyTransformTo).toBe('PickHex_Lake_1');
  });

  test('Parents mode hides the Pick button', async ({ page }) => {
    await openBuilding(page, { destroyTransformToMode: 'Parents' });
    await expect(page.locator('#bld-destroyTransformTo-pick')).toBeHidden();
  });
});

test.describe('Hex DB: Destroy > Transform to', () => {
  async function openHex(page: Page) {
    await boot(page);
    await page.evaluate(() => App.setMode('hexdb'));
    await page.fill('#hexdb-search', 'PickHex_Plain_1');
    await page.locator('.hexdb-list-row', { hasText: /^PickHex_Plain_1$/ }).click();
    const f = page.locator('#hexdb-destroyTransformTo');
    if (!(await f.isVisible())) await page.locator('.hexdb-section-hdr[data-key="destroy"]').click();
    return f;
  }

  test('hint "Hex ID", Pick lists tiles only, the choice is saved and not red', async ({ page }) => {
    const f = await openHex(page);
    await expect(f).toHaveAttribute('placeholder', 'Hex ID');
    await f.fill('NoSuchId');
    await expect(f).toHaveClass(INVALID);
    await page.locator('#hexdb-destroyTransformTo-pick').click();
    await expect(page.locator('#tag-picker-body input[data-id="Plains"]')).toHaveCount(0);
    await pick(page, 'tag', 'PickHex_Lake_1');
    await expect(f).toHaveValue('PickHex_Lake_1');
    await expect(f).not.toHaveClass(INVALID);
    expect((await hex(page)).destroyTransformTo).toBe('PickHex_Lake_1');
  });
});
