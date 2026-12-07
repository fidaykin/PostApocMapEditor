import { test, expect, Page } from '@playwright/test';
import { openEditor, FakeGitHub, seedHexes, seedBuildings, bldRec } from './helpers';

// Actions MVP (журнал рішень D-47): the Actions tab's form, previously untested by Playwright
// (ClickUp tasks 1/5: "Playwright-тести вкладки Actions у редакторі — не знайдено").

async function openActionsTab(page: Page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openEditor(page, { gh: new FakeGitHub() });
  await page.evaluate(() => App.setMode('actions'));
}

async function addAction(page: Page) {
  await page.locator('#actions-main button', { hasText: '+ Add Action' }).first().click();
}

const rec = (page: Page) => page.evaluate(() => {
  const all = ActionsDB.getAll();
  return all[all.length - 1];
});

const setField = async (page: Page, id: string, v: string) => {
  const f = page.locator('#' + id);
  await f.fill(v);
  await f.dispatchEvent('change');
  return f;
};

test.describe('Actions tab: empty state and Add', () => {
  test('starts empty with the "No actions yet" placeholder', async ({ page }) => {
    await openActionsTab(page);
    await expect(page.locator('#act-right')).toContainText('No actions yet');
    await expect(page.locator('#act-count')).toHaveText('0 shown / 0');
  });

  test('+ Add Action creates a record with MVP defaults and selects it', async ({ page }) => {
    await openActionsTab(page);
    await addAction(page);

    const a = await rec(page);
    expect(a).toMatchObject({
      type: 'Actions', logic: 'Destroy', spriteName: '', availableTiles: [], premiumPrice: 0,
      forcedTransformTo: '', radius: 0, additionalConditions: [], minLevel: 0,
    });
    expect(a.price).toEqual([{ type: 'Gold', amount: 10 }]);
    await expect(page.locator('#act-f-id')).toHaveValue(a.id);
    await expect(page.locator('#act-count')).toHaveText('1 shown / 1');
  });
});

test.describe('Actions tab: form fields', () => {
  async function openSections(page: Page) {
    for (const sec of ['action', 'special']) {
      const body = page.locator(`.hexdb-section-body[data-sec="${sec}"]`);
      if (!(await body.isVisible())) await page.locator(`.hexdb-section-hdr[data-sec="${sec}"]`).click();
    }
  }

  test('editing ID, Text ID and Sprite Name updates the record live', async ({ page }) => {
    await openActionsTab(page);
    await addAction(page);
    await setField(page, 'act-f-id', 'action_test_one');
    await setField(page, 'act-f-textId', 'loc.action.test');
    await setField(page, 'act-f-spriteName', 'icon_test.png');

    const a = await rec(page);
    expect(a).toMatchObject({ id: 'action_test_one', textId: 'loc.action.test', spriteName: 'icon_test.png' });
    await expect(page.locator('#act-list .hexdb-list-id')).toHaveText('action_test_one');
  });

  test('switching Logic to Forced Transform To reveals its row (mode defaults to Parents); switching back hides it', async ({ page }) => {
    await openActionsTab(page);
    await addAction(page);
    await openSections(page);
    await expect(page.locator('#act-row-forcedTransformTo')).toBeHidden();

    await page.locator('#act-f-logic').selectOption('ForcedTransformTo');
    await expect(page.locator('#act-row-forcedTransformTo')).toBeVisible();
    expect((await rec(page)).logic).toBe('ForcedTransformTo');
    expect((await rec(page)).forcedTransformToMode).toBe('Parents');
    await expect(page.locator('#act-f-forcedTransformTo')).toBeHidden();

    await page.locator('#act-f-forcedTransformToMode').selectOption('HexID');
    await expect(page.locator('#act-f-forcedTransformTo')).toBeVisible();
    await setField(page, 'act-f-forcedTransformTo', 'Plain_1');
    expect((await rec(page)).forcedTransformTo).toBe('Plain_1');

    await page.locator('#act-f-logic').selectOption('Destroy');
    await expect(page.locator('#act-row-forcedTransformTo')).toBeHidden();
    expect((await rec(page)).logic).toBe('Destroy');
  });

  test('Forced Transform To: Parents mode never flags the HexID field invalid, even with a stale value (hidden field is ignored)', async ({ page }) => {
    await openActionsTab(page);
    await addAction(page);
    await openSections(page);

    await page.locator('#act-f-logic').selectOption('ForcedTransformTo');
    await page.locator('#act-f-forcedTransformToMode').selectOption('HexID');
    await setField(page, 'act-f-forcedTransformTo', 'No_Such_Tile');
    await expect(page.locator('#act-f-forcedTransformTo')).toHaveClass(/idfield-invalid/);

    await page.locator('#act-f-forcedTransformToMode').selectOption('Parents');
    const field = page.locator('#act-f-forcedTransformTo');
    await expect(field).toBeHidden();
    await expect(field).not.toHaveClass(/idfield-invalid/);
    expect((await rec(page)).forcedTransformToMode).toBe('Parents');
  });

  test('Forced Transform To: a Pick button opens the same ids-and-types modal as Available Tiles, hidden in Parents mode', async ({ page }) => {
    await openActionsTab(page);
    await seedHexes(page, [{ id: 'ActFTT_Hex_1', type: 'Plains', biome: 'Summer', filterCategory: 'FilterTerrain', spriteName: 'x', terrainTypeId: -1 }]);
    await addAction(page);
    await openSections(page);

    const pick = page.locator('#act-forcedTransformTo-pick');
    await expect(pick).toBeHidden(); // Parents mode: field and its Pick button are both hidden

    await page.locator('#act-f-logic').selectOption('ForcedTransformTo');
    await page.locator('#act-f-forcedTransformToMode').selectOption('HexID');
    await expect(pick).toBeVisible();

    await pick.click();
    await expect(page.locator('#tag-picker-body')).toBeVisible();
    await expect(page.locator('#tag-picker-body input[data-id="Plains"]')).toHaveCount(1);
    await page.locator('#tag-picker-body input[data-id="ActFTT_Hex_1"]').check();
    await page.locator('#tag-picker-modal button', { hasText: 'Apply' }).click();

    await expect(page.locator('#act-f-forcedTransformTo')).toHaveValue('ActFTT_Hex_1');
    expect((await rec(page)).forcedTransformTo).toBe('ActFTT_Hex_1');
  });

  test('Forced Transform To: the Pick modal is single-select — picking a second id replaces the first', async ({ page }) => {
    await openActionsTab(page);
    await seedHexes(page, [
      { id: 'ActFTT_Hex_1', type: 'Plains', biome: 'Summer', filterCategory: 'FilterTerrain', spriteName: 'x', terrainTypeId: -1 },
      { id: 'ActFTT_Hex_2', type: 'Plains', biome: 'Summer', filterCategory: 'FilterTerrain', spriteName: 'x', terrainTypeId: -1 },
    ]);
    await addAction(page);
    await openSections(page);
    await page.locator('#act-f-logic').selectOption('ForcedTransformTo');
    await page.locator('#act-f-forcedTransformToMode').selectOption('HexID');

    await page.locator('#act-forcedTransformTo-pick').click();
    await page.locator('#tag-picker-body input[data-id="ActFTT_Hex_1"]').check();
    await page.locator('#tag-picker-body input[data-id="ActFTT_Hex_2"]').check();
    await expect(page.locator('#tag-picker-body input[data-id="ActFTT_Hex_1"]')).not.toBeChecked();
    await page.locator('#tag-picker-modal button', { hasText: 'Apply' }).click();

    expect((await rec(page)).forcedTransformTo).toBe('ActFTT_Hex_2');
  });

  test('Probability: defaults to 1, clamps to [0,1], empty resets to 1', async ({ page }) => {
    await openActionsTab(page);
    await addAction(page);
    await openSections(page);
    expect((await rec(page)).probability).toBe(1);

    await setField(page, 'act-f-probability', '0.3');
    expect((await rec(page)).probability).toBe(0.3);

    await setField(page, 'act-f-probability', '5');
    expect((await rec(page)).probability).toBe(1);

    await setField(page, 'act-f-probability', '-2');
    expect((await rec(page)).probability).toBe(0);

    await setField(page, 'act-f-probability', '');
    expect((await rec(page)).probability).toBe(1);
  });

  test('Time (turns): defaults to 0, fractions round, negative clamps to 0', async ({ page }) => {
    await openActionsTab(page);
    await addAction(page);
    await openSections(page);
    expect((await rec(page)).time).toBe(0);

    await setField(page, 'act-f-time', '3.6');
    expect((await rec(page)).time).toBe(4);

    await setField(page, 'act-f-time', '-5');
    expect((await rec(page)).time).toBe(0);
  });

  test('Radius and Min Level: fractions and empty are cleaned (in the record), negative clamps to 0', async ({ page }) => {
    await openActionsTab(page);
    await addAction(page);
    await openSections(page);

    for (const id of ['act-f-radius', 'act-f-minLevel']) await setField(page, id, '3.9');
    expect(await rec(page)).toMatchObject({ radius: 4, minLevel: 4 }); // Math.round(3.9) = 4

    for (const id of ['act-f-radius', 'act-f-minLevel']) await setField(page, id, '-5');
    expect(await rec(page)).toMatchObject({ radius: 0, minLevel: 0 });

    await setField(page, 'act-f-radius', '7');
    await setField(page, 'act-f-minLevel', '7');
    for (const id of ['act-f-radius', 'act-f-minLevel']) await setField(page, id, '');
    expect(await rec(page)).toMatchObject({ radius: 0, minLevel: 0 });
  });

  test('Premium Price: fractions and negatives are cleaned the same way (in the record)', async ({ page }) => {
    await openActionsTab(page);
    await addAction(page);
    await openSections(page);
    await setField(page, 'act-f-premiumPrice', '12.7');
    expect((await rec(page)).premiumPrice).toBe(13); // Math.round(12.7) = 13
    await setField(page, 'act-f-premiumPrice', '-3');
    expect((await rec(page)).premiumPrice).toBe(0);
  });

  test('Premium Price: the field itself is rewritten to the cleaned value, not just the record', async ({ page }) => {
    await openActionsTab(page);
    await addAction(page);
    await openSections(page);
    const f = await setField(page, 'act-f-premiumPrice', '12.7');
    await expect(f).toHaveValue('13');
  });

  test('Premium Price: the keys . e + - , are blocked while typing', async ({ page }) => {
    await openActionsTab(page);
    await addAction(page);
    await openSections(page);
    const f = page.locator('#act-f-premiumPrice');
    await f.fill('');
    for (const k of ['.', 'e', '+', '-', ',']) await f.press(k);
    await f.press('4');
    await expect(f).toHaveValue('4');
  });

  test('Price rows: + Add Resource appends a row, remove deletes it (never below one row)', async ({ page }) => {
    await openActionsTab(page);
    await addAction(page);
    await openSections(page);

    await page.locator('.hexdb-res-add:not([data-tags-add])').click();
    expect((await rec(page)).price.length).toBe(2);

    await page.locator('[data-price-idx="1"].hexdb-res-remove').click();
    expect((await rec(page)).price.length).toBe(1);
    await page.locator('[data-price-idx="0"].hexdb-res-remove').click();
    expect((await rec(page)).price).toEqual([{ type: 'Gold', amount: 0 }]);
  });

  test('Price rows: + Add Resource picks the next type not already in the list, skipping duplicates', async ({ page }) => {
    await openActionsTab(page);
    await addAction(page);
    await openSections(page);

    // Starts as [{ type: 'Gold', amount: 10 }]; Gold is taken, so the next row should be Food (Gems is not offered, 1an60e00246).
    await page.locator('.hexdb-res-add:not([data-tags-add])').click();
    expect((await rec(page)).price.map((r: any) => r.type)).toEqual(['Gold', 'Food']);

    // Gold and Food both taken now; the next row should be Lumber.
    await page.locator('.hexdb-res-add:not([data-tags-add])').click();
    expect((await rec(page)).price.map((r: any) => r.type)).toEqual(['Gold', 'Food', 'Lumber']);
  });

  test('Price rows: a type already used by another row is disabled in every row\'s dropdown', async ({ page }) => {
    await openActionsTab(page);
    await addAction(page);
    await openSections(page);
    await page.locator('.hexdb-res-add:not([data-tags-add])').click(); // now [Gold, Food]

    const row0 = page.locator('select[data-price-idx="0"]');
    const row1 = page.locator('select[data-price-idx="1"]');
    // Row 0 is on Gold: its own option stays enabled, but Food (used by row 1) is disabled.
    await expect(row0.locator('option', { hasText: 'Gold' })).toBeEnabled();
    await expect(row0.locator('option', { hasText: 'Food' })).toBeDisabled();
    // Row 1 is on Food: its own option stays enabled, but Gold (used by row 0) is disabled.
    await expect(row1.locator('option', { hasText: 'Gold' })).toBeDisabled();
    await expect(row1.locator('option', { hasText: 'Food' })).toBeEnabled();
    // A type nobody uses yet is free in both.
    await expect(row0.locator('option', { hasText: 'Lumber' })).toBeEnabled();
    await expect(row1.locator('option', { hasText: 'Lumber' })).toBeEnabled();
  });

  test('Price rows: changing a row\'s type frees it up for the other row to pick', async ({ page }) => {
    await openActionsTab(page);
    await addAction(page);
    await openSections(page);
    await page.locator('.hexdb-res-add:not([data-tags-add])').click(); // now [Gold, Food]

    await page.locator('select[data-price-idx="1"]').selectOption('Lumber');
    expect((await rec(page)).price.map((r: any) => r.type)).toEqual(['Gold', 'Lumber']);
    // Food is free again, so row 0's dropdown no longer disables it.
    await expect(page.locator('select[data-price-idx="0"] option', { hasText: 'Food' })).toBeEnabled();
  });

  test('Price amount: fractions/negatives are cleaned in both the record and the field, and invalid keys are blocked', async ({ page }) => {
    await openActionsTab(page);
    await addAction(page);
    await openSections(page);
    const amount = page.locator('input[data-price-idx="0"][data-price-key="amount"]');

    await amount.fill('12.7');
    await amount.dispatchEvent('change');
    await expect(amount).toHaveValue('13');
    expect((await rec(page)).price[0].amount).toBe(13);

    await amount.fill('-3');
    await amount.dispatchEvent('change');
    await expect(amount).toHaveValue('0');
    expect((await rec(page)).price[0].amount).toBe(0);

    await amount.fill('');
    for (const k of ['.', 'e', '+', '-', ',']) await amount.press(k);
    await amount.press('5');
    await expect(amount).toHaveValue('5');
  });

  test('Available Tiles and Additional Actions Conditions: Enter adds a tag, the × button removes it', async ({ page }) => {
    await openActionsTab(page);
    await addAction(page);
    await openSections(page);

    const availInput = page.locator('.hexdb-tag-input[data-tags-field="availableTiles"]');
    await availInput.fill('Forests');
    await availInput.press('Enter');
    expect((await rec(page)).availableTiles).toEqual(['Forests']);

    const condInput = page.locator('.hexdb-tag-input[data-tags-field="additionalConditions"]');
    await condInput.fill('Settlement_Blocker');
    await condInput.press('Enter');
    expect((await rec(page)).additionalConditions).toEqual(['Settlement_Blocker']);

    await page.locator('.hexdb-tag-remove[data-tags-field="availableTiles"]').click();
    expect((await rec(page)).availableTiles).toEqual([]);
  });

  test('an unknown id in Available Tiles is flagged, a known one is not', async ({ page }) => {
    await openActionsTab(page);
    await seedHexes(page, [{ id: 'ActCoreTest_Hex_1', type: 'Plains', biome: 'Summer', filterCategory: 'FilterTerrain', spriteName: 'x', terrainTypeId: -1 }]);
    await addAction(page);
    await openSections(page);

    const availInput = page.locator('.hexdb-tag-input[data-tags-field="availableTiles"]');
    await availInput.fill('ActCoreTest_Hex_1');
    await availInput.press('Enter');
    await availInput.fill('No_Such_Tile');
    await availInput.press('Enter');

    const flagged = await page.evaluate(() => [...document.querySelectorAll('.hexdb-tags[data-tags-field="availableTiles"] .hexdb-tag')]
      .filter(t => t.classList.contains('idfield-invalid')).map(t => t.firstChild!.textContent));
    expect(flagged).toEqual(['No_Such_Tile']);
  });

  test('Actions availableTiles now has a Pick button opening the shared modal', async ({ page }) => {
    await openActionsTab(page);
    await seedHexes(page, [{ id: 'ActCoreTest_Hex_1', type: 'Plains', biome: 'Summer', filterCategory: 'FilterTerrain', spriteName: 'x', terrainTypeId: -1 }]);
    await addAction(page);
    await openSections(page);

    await page.locator('button.hexdb-tag-pick[data-tags-field="availableTiles"]').click();
    await expect(page.locator('#tag-picker-body')).toBeVisible();
    await page.locator('#tag-picker-body input[data-id="ActCoreTest_Hex_1"]').check();
    await page.locator('#tag-picker-modal button', { hasText: 'Apply' }).click();
    expect((await rec(page)).availableTiles).toEqual(['ActCoreTest_Hex_1']);
  });

  test('Available Tiles offers Ground Building / Water Building / Artefact as pickable types, and accepts them without flagging invalid', async ({ page }) => {
    await openActionsTab(page);
    await seedBuildings(page, [
      bldRec('ActCoreTest_Bld_1', 'postapoc', { type: 'Ground Building' }),
      bldRec('ActCoreTest_Bld_2', 'postapoc', { type: 'Water Building' }),
      bldRec('ActCoreTest_Bld_3', 'postapoc', { type: 'Artefact' }),
    ]);
    await addAction(page);
    await openSections(page);

    await page.locator('button.hexdb-tag-pick[data-tags-field="availableTiles"]').click();
    await expect(page.locator('#tag-picker-body')).toBeVisible();
    for (const t of ['Ground Building', 'Water Building', 'Artefact'])
      await expect(page.locator(`#tag-picker-body input[data-id="${t}"]`)).toHaveCount(1);
    await page.locator('#tag-picker-body input[data-id="Water Building"]').check();
    await page.locator('#tag-picker-modal button', { hasText: 'Apply' }).click();

    expect((await rec(page)).availableTiles).toEqual(['Water Building']);
    const flagged = await page.evaluate(() => [...document.querySelectorAll('.hexdb-tags[data-tags-field="availableTiles"] .hexdb-tag')]
      .filter(t => t.classList.contains('idfield-invalid')).map(t => t.firstChild!.textContent));
    expect(flagged).toEqual([]);
  });

  test('Additional Actions Conditions Pick modal offers only ids, never a tile type it would then flag invalid', async ({ page }) => {
    await openActionsTab(page);
    await seedHexes(page, [{ id: 'ActCoreTest_Hex_1', type: 'Plains', biome: 'Summer', filterCategory: 'FilterTerrain', spriteName: 'x', terrainTypeId: -1 }]);
    await addAction(page);
    await openSections(page);

    await page.locator('button.hexdb-tag-pick[data-tags-field="additionalConditions"]').click();
    await expect(page.locator('#tag-picker-body')).toBeVisible();
    await expect(page.locator('#tag-picker-body input[data-id="Plains"]')).toHaveCount(0);
    await page.locator('#tag-picker-body input[data-id="ActCoreTest_Hex_1"]').check();
    await page.locator('#tag-picker-modal button', { hasText: 'Apply' }).click();
    expect((await rec(page)).additionalConditions).toEqual(['ActCoreTest_Hex_1']);
  });

  test('ActionsDB.pickSprite() opens the shared picker scoped to the actions sprite folder (Actions are Common, no per-package folder)', async ({ page }) => {
    await openActionsTab(page);
    await page.evaluate(() => { (window as any).__opts = null; UI.showSpritePicker = (_cb: any, o: any) => { (window as any).__opts = o; }; });
    await addAction(page);
    await setField(page, 'act-f-spriteName', 'icon_existing.png');
    await page.evaluate(() => ActionsDB.pickSprite());
    const o = await page.evaluate(() => ({ ...(window as any).__opts, sprites: (window as any).__opts.getSprites() }));
    expect(o.folder).toBe('packages/postapoc/sprites/actions');
    expect(o.sprites).toContain('icon_existing.png');
  });

  test('Sprite Name has a Pick button that opens the picker and writes the chosen name back into the record', async ({ page }) => {
    await openActionsTab(page);
    await page.evaluate(() => {
      UI.showSpritePicker = (cb: any) => { cb('picked_icon'); };
    });
    await addAction(page);
    await openSections(page);
    await page.locator('button[title="Pick sprite from actions folder"]').click();
    expect((await rec(page)).spriteName).toBe('picked_icon');
    await expect(page.locator('#act-f-spriteName')).toHaveValue('picked_icon');
  });
});

test.describe('Actions tab: delete and persistence', () => {
  test('Delete removes the selected action after confirmation', async ({ page }) => {
    await openActionsTab(page);
    await addAction(page);
    await setField(page, 'act-f-id', 'action_to_delete');

    await page.locator('.hexdb-actions button', { hasText: 'Delete' }).click();
    await expect(page.locator('#confirm-title')).toHaveText('Delete Action');
    await page.locator('#confirm-ok').click();

    await expect(page.locator('#act-count')).toHaveText('0 shown / 0');
    expect(await page.evaluate(() => ActionsDB.getAll().length)).toBe(0);
  });

  test('ActionsDB.getJson() round-trips minLevel, probability, time and forcedTransformToMode/Id', async ({ page }) => {
    await openActionsTab(page);
    await addAction(page);
    await setField(page, 'act-f-id', 'action_roundtrip');
    await setField(page, 'act-f-minLevel', '5');
    await page.locator('#act-f-logic').selectOption('ForcedTransformTo');
    await page.locator('#act-f-forcedTransformToMode').selectOption('HexID');
    await setField(page, 'act-f-forcedTransformTo', 'Plain_1');
    await setField(page, 'act-f-probability', '0.5');
    await setField(page, 'act-f-time', '3');

    const parsed = await page.evaluate(() => JSON.parse(ActionsDB.getJson()));
    const a = parsed.actions.find((x: any) => x.id === 'action_roundtrip');
    expect(a.minLevel).toBe(5);
    expect(a.forcedTransformToMode).toBe('HexID');
    expect(a.forcedTransformTo).toBe('Plain_1');
    expect(a.probability).toBe(0.5);
    expect(a.time).toBe(3);

    await page.evaluate(json => ActionsDB.load(json), JSON.stringify(parsed));
    const reloaded = await page.evaluate(() => ActionsDB.getAll().find((x: any) => x.id === 'action_roundtrip'));
    expect(reloaded.minLevel).toBe(5);
  });
});
