import { test, expect, Page } from '@playwright/test';
import { openEditor, reloadEditor, FakeGitHub, quiesceAfterDialog } from './helpers';

// Settlements editor (ClickUp 1an60dzyx9t, D-52..D-57): Main Info + Levels (price, footprint, type change, special), delete guards,
// settlements.json (Common) published and merged like Actions.

const rec = (id: string, type = 'Settlement', extra: Record<string, unknown> = {}) => ({
  id, textId: '', package: 'postapoc', type, biome: 'Summer', startLevel: 1, maxLevel: 3,
  levels: [{ level: 1, price: [{ type: 'Gold', amount: 1000 }], occupiedOffsets: [] }], ...extra,
});
const file = (...settlements: any[]) => ({ version: 1, settlements });

const all = (page: Page) => page.evaluate(() => SttDB.getAll());
const cur = async (page: Page, id: string) => (await all(page)).find((s: any) => s.id === id);
async function open(page: Page, gh?: FakeGitHub) {
  await openEditor(page, gh ? { gh, pat: true } : {});
  await page.evaluate(() => App.setMode('settlements'));
}
async function loadAndSelect(page: Page, ...settlements: any[]) {
  await page.evaluate((f) => SttDB.load(JSON.stringify(f)), file(...settlements));
  await page.locator('#stt-list .hexdb-list-row', { hasText: settlements[0].id }).first().click();
}

test.describe('Settlements editor: record', () => {
  test('+ Add Settlement makes NewSettlement_N: type Settlements, Max Level 1, one level at 1000 Gold', async ({ page }) => {
    await open(page);
    await page.evaluate(() => SttDB.add());
    await page.evaluate(() => SttDB.add());
    const ids = (await all(page)).map((s: any) => s.id);
    expect(ids).toEqual(['NewSettlement_1', 'NewSettlement_2']);
    const s = await cur(page, 'NewSettlement_2');
    expect(s).toMatchObject({ type: 'Settlement', maxLevel: 1, startLevel: 1, filterCategory: 'FilterSettlement' });
    expect(s.levels[0].price).toEqual([{ type: 'Gold', amount: 1000 }]);
    await expect(page.locator('#stt-f-id')).toHaveValue('NewSettlement_2');
  });

  test('Type changes the Filter; a second Main is flagged', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('M1', 'Main'), rec('S1'));
    await page.locator('#stt-list .hexdb-list-row', { hasText: 'S1' }).click();
    await page.locator('#stt-f-type').selectOption('Main');
    expect((await cur(page, 'S1')).filterCategory).toBe('FilterMainSettlement');
    await expect(page.locator('#stt-right')).toContainText('Only one Main Settlement');
    await page.locator('#stt-f-type').selectOption('MegaCity');
    expect((await cur(page, 'S1')).filterCategory).toBe('FilterMegaCity');
    await expect(page.locator('#stt-right')).not.toContainText('Only one Main Settlement');
  });

  test('Add Level copies the previous price and stops at Max Level', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('S1', 'Settlement', { maxLevel: 2 }));
    await page.locator('[data-act="level-add"]').click();
    expect((await cur(page, 'S1')).levels.map((l: any) => l.level)).toEqual([1, 2]);
    expect((await cur(page, 'S1')).levels[1].price).toEqual([{ type: 'Gold', amount: 1000 }]);
    await expect(page.locator('[data-act="level-add"]')).toBeDisabled();
  });

  test('raising Max Level keeps the levels; lowering it below the level count is refused', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('S1', 'Settlement', { maxLevel: 3 }));
    await page.locator('[data-act="level-add"]').click();
    await page.locator('[data-act="level-add"]').click();
    await page.locator('#stt-f-maxLevel').fill('2');
    await page.locator('#stt-f-maxLevel').blur();
    expect((await cur(page, 'S1')).maxLevel).toBe(3);
    await expect(page.locator('#stt-f-maxLevel')).toHaveValue('3');
    await page.locator('#stt-f-maxLevel').fill('9');
    await page.locator('#stt-f-maxLevel').blur();
    expect((await cur(page, 'S1')).maxLevel).toBe(9);
    expect((await cur(page, 'S1')).levels).toHaveLength(3);
  });
});

test.describe('Settlements editor: level price', () => {
  test('+ Add Resource starts on the next unused type, the dropdowns disable the used ones, the amount is saved', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('S1'));
    await page.locator('[data-act="price-add"][data-lv="0"]').click();
    expect((await cur(page, 'S1')).levels[0].price.map((r: any) => r.type)).toEqual(['Gold', 'Food']);
    const row0 = page.locator('select[data-lv="0"][data-pi="0"]');
    await expect(row0.locator('option', { hasText: /^Food$/ })).toBeDisabled();
    await expect(page.locator('select[data-pk="type"] option', { hasText: /^Gems$/ })).toHaveCount(0);   // 1an60e01gkh
    await page.locator('input[data-lv="0"][data-pi="1"][data-pk="amount"]').fill('5');
    expect((await cur(page, 'S1')).levels[0].price[1].amount).toBe(5);
    await page.locator('[data-act="price-del"][data-lv="0"][data-pi="0"]').click();
    expect((await cur(page, 'S1')).levels[0].price).toEqual([{ type: 'Food', amount: 5 }]);
  });
});

// 1an60e01gpx: the price is a whole number; what is typed or pasted is corrected when the field is left.
test.describe('Settlements editor: level price input is corrected', () => {
  const cases: [string, number][] = [
    ['007', 7], ['  1 500 ', 1500], ['12.4', 12], ['12,5', 13], ['1,000', 1000], ['-25', 25],
    ['5$%a', 5], ['abc', 0], ['', 0], ['000', 0], ['99999999999', 2147483647],
  ];
  test('integers only: spaces, leading zeros and symbols are removed, empty becomes 0', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('S1'));
    const field = page.locator('input[data-lv="0"][data-pi="0"][data-pk="amount"]');
    for (const [typed, expected] of cases) {
      await field.fill('1');
      await field.fill(typed);
      await field.blur();
      await expect(field, `typed "${typed}"`).toHaveValue(String(expected));
      expect((await cur(page, 'S1')).levels[0].price[0].amount, `typed "${typed}"`).toBe(expected);
    }
  });
});

test.describe('Settlements editor: footprint, type change, special', () => {
  const three = rec('S1', 'Settlement', { maxLevel: 3, levels: [{ price: [], occupiedOffsets: ['N'] }, { price: [] }, { price: [] }] });

  test('level 1 holds the base footprint; later levels inherit it until Change Footprint is ticked', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, three);
    await page.locator('button[data-fp="S"][data-lv="0"]').click();
    expect((await cur(page, 'S1')).levels[0].occupiedOffsets).toEqual(['N', 'S']);
    expect(await page.locator('button[data-fp][data-lv="1"]').count()).toBe(0);            // inherited: read only
    await page.locator('input[data-f="changeFootprint"][data-lv="1"]').check();
    expect((await cur(page, 'S1')).levels[1]).toMatchObject({ changeFootprint: true, occupiedOffsets: ['N', 'S'] });   // starts from the inherited one
    await page.locator('button[data-fp="NE"][data-lv="1"]').click();
    expect((await cur(page, 'S1')).levels[1].occupiedOffsets).toEqual(['N', 'S', 'NE']);
    expect((await cur(page, 'S1')).levels[0].occupiedOffsets).toEqual(['N', 'S']);        // the base is untouched
    await page.locator('input[data-f="changeFootprint"][data-lv="1"]').uncheck();
    expect((await cur(page, 'S1')).levels[1]).toMatchObject({ changeFootprint: false, occupiedOffsets: [] });
  });

  test('Change Type is enabled only with Change Footprint, and only a Settlement has it', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, three);
    const sel = page.locator('select[data-f="changeType"][data-lv="1"]');
    await expect(sel).toBeDisabled();
    await page.locator('input[data-f="changeFootprint"][data-lv="1"]').check();
    await expect(sel).toBeEnabled();
    await sel.selectOption('MegaCity');
    expect((await cur(page, 'S1')).levels[1].changeType).toBe('MegaCity');
    await page.locator('#stt-f-type').selectOption('MegaCity');
    await expect(page.locator('select[data-f="changeType"]')).toHaveCount(0);
    expect((await cur(page, 'S1')).levels[1].changeType).toBe('');
  });

  test('Special holds Level Up Quest ids for Main and Settlement; only quests of the right Category are offered; MegaCity has none', async ({ page }) => {
    await open(page);
    await page.evaluate(() => QuestsDB.load(JSON.stringify({ version: 1, quests: [
      { id: 'Q_All', idDescription: 'a', type: 'Local', logic: 'Maps', category: 'Universal' },
      { id: 'Q_Main', idDescription: 'b', type: 'Local', logic: 'Maps', category: 'Main' },
      { id: 'Q_Stt', idDescription: 'c', type: 'Local', logic: 'Maps', category: 'Settlements' },
      { id: 'Q_Mega', idDescription: 'd', type: 'Local', logic: 'Maps', category: 'Mega' }] })));
    await loadAndSelect(page, rec('M1', 'Main', { maxLevel: 2, levels: [{ price: [] }, { price: [] }] }));
    const offered = () => page.evaluate(() => [...document.querySelectorAll('#stt-quest-list option')].map(o => (o as HTMLOptionElement).value));
    expect(await offered()).toEqual(['Q_All', 'Q_Main']);
    const input = page.locator('[data-tags-field="special"][data-lv="1"] input.hexdb-tag-input');
    await input.fill('Q_Main'); await input.press('Enter');
    await page.locator('[data-tags-field="special"][data-lv="1"] input.hexdb-tag-input').fill('Q_All');
    await page.locator('[data-tags-field="special"][data-lv="1"] input.hexdb-tag-input').press('Enter');
    expect((await cur(page, 'M1')).levels[1].special).toEqual(['Q_Main', 'Q_All']);
    await page.locator('#stt-f-type').selectOption('Settlement');
    expect(await offered()).toEqual(['Q_All', 'Q_Stt']);
    expect((await cur(page, 'M1')).levels[1].special).toEqual(['Q_Main', 'Q_All']);   // kept; the unknown-for-this-kind one is shown as invalid
    await expect(page.locator('[data-tags-field="special"][data-lv="1"] .idfield-invalid')).toHaveCount(1);
    await page.locator('[data-tags-field="special"][data-lv="1"] .hexdb-tag-remove[data-value="Q_Main"]').click();
    expect((await cur(page, 'M1')).levels[1].special).toEqual(['Q_All']);
    await page.locator('#stt-f-type').selectOption('MegaCity');
    await expect(page.locator('[data-tags-field="special"]')).toHaveCount(0);
    expect((await cur(page, 'M1')).levels[1].special).toEqual([]);
  });

  test('an old settlements.json with Special as a single string is read as a one-quest list', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('M1', 'Main', { maxLevel: 2, levels: [{ price: [] }, { price: [], special: 'Q_Old' }] }));
    expect((await cur(page, 'M1')).levels[1].special).toEqual(['Q_Old']);
  });

  test('a level lists the Buildings and Actions whose Min Level equals it (information only)', async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      BldDB.getAll().push({ id: 'Info_Mine_1', package: 'postapoc', minLevel: 3 } as any);
      ActionsDB.getAll().push({ id: 'Info_Chop', minLevel: 3 } as any);
    });
    await loadAndSelect(page, { ...three, type: 'Main' });
    const lvl3 = page.locator('.level-card', { hasText: 'Level 3' });
    await expect(lvl3).toContainText('Info_Mine_1');
    await expect(lvl3).toContainText('Info_Chop');
    await expect(page.locator('.level-card', { hasText: 'Level 2' })).not.toContainText('Info_Mine_1');
  });

  // 1an60e01gp8: only the Main city's levels unlock anything.
  test('only Main shows Unlock Buildings, Unlock Actions and the package filter; Settlements and MegaCity have none of them', async ({ page }) => {
    await open(page);
    await page.evaluate(() => { BldDB.getAll().push({ id: 'Info_Mine_1', package: 'postapoc', minLevel: 3 } as any); ActionsDB.getAll().push({ id: 'Info_Chop', minLevel: 3 } as any); });
    await loadAndSelect(page, three);
    const lvl3 = page.locator('.level-card', { hasText: 'Level 3' });
    for (const type of ['Settlement', 'MegaCity', 'Main', 'Settlement']) {
      await page.locator('#stt-f-type').selectOption(type);
      const main = type === 'Main';
      await expect(page.locator('#stt-unlock-pkg')).toHaveCount(main ? 1 : 0);
      for (const text of ['Unlock Buildings', 'Unlock Actions', 'Info_Mine_1', 'Info_Chop']) {
        if (main) await expect(lvl3).toContainText(text);
        else await expect(lvl3).not.toContainText(text);
      }
    }
  });
});

// 1an60e01gm2: the Gem price that skips the conditions set in Special; it sits with Special, so Main only.
test.describe('Settlements editor: Premium Price', () => {
  const main = rec('M1', 'Main', { maxLevel: 2, levels: [{ price: [] }, { price: [] }] });
  const field = (page: Page, lv = 1) => page.locator(`input[data-f="premiumPrice"][data-lv="${lv}"]`);

  test('a Main level has Premium Price after Special: a whole number of Gems, 0 by default, published with the record', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, main);
    await expect(field(page)).toHaveValue('0');
    const labels = await page.locator('.level-card', { hasText: 'Level 2' }).locator('.hexdb-label').allInnerTexts();
    const at = labels.findIndex(t => t.startsWith('Special'));
    expect(labels[at + 1]).toContain('Premium Price');
    for (const [typed, expected] of [['050', 50], [' 1 200 ', 1200], ['abc', 0], ['5000000', 1000000], ['75', 75]] as [string, number][]) {
      await field(page).fill(typed);
      await field(page).blur();
      await expect(field(page), `typed "${typed}"`).toHaveValue(String(expected));
      expect((await cur(page, 'M1')).levels[1].premiumPrice).toBe(expected);
    }
    expect(await page.evaluate(() => SettlementsModel.toFile(SttDB.getAll()).settlements[0].levels[1].premiumPrice)).toBe(75);
  });

  test('MegaCity has no Premium Price (a Settlement does, D-69), and switching to MegaCity clears it', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, main);
    await field(page).fill('30');
    await field(page).blur();
    await page.locator('#stt-f-type').selectOption('Settlement');
    await expect(page.locator('input[data-f="premiumPrice"]').first()).toBeVisible();
    expect((await cur(page, 'M1')).levels[1].premiumPrice).toBe(30);
    await page.locator('#stt-f-type').selectOption('MegaCity');
    await expect(page.locator('input[data-f="premiumPrice"]')).toHaveCount(0);
    expect((await cur(page, 'M1')).levels[1].premiumPrice).toBe(0);
  });

  test('Add Level does not copy the Premium Price of the previous level', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('M1', 'Main', { maxLevel: 2, levels: [{ price: [], premiumPrice: 40 }] }));
    await page.locator('[data-act="level-add"]').click();
    expect((await cur(page, 'M1')).levels.map((l: any) => l.premiumPrice)).toEqual([40, 0]);
  });
});

// 1an60e01gmd: tap meter and economy of a level, for every type.
test.describe('Settlements editor: tap and income fields of a level', () => {
  const LISTS = ['incomePerTap', 'incomePerTurn', 'spendConstant'] as const;
  const num = (page: Page, f: string, lv = 0) => page.locator(`input[data-f="${f}"][data-lv="${lv}"]`);
  const amount = (page: Page, list: string, pi = 0, lv = 0) => page.locator(`input[data-list="${list}"][data-pk="amount"][data-lv="${lv}"][data-pi="${pi}"]`);

  test('every type has Tap Capacity and Tap Regeneration: whole numbers, 0 by default', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('S1'));
    for (const type of ['Settlement', 'MegaCity', 'Main']) {
      await page.locator('#stt-f-type').selectOption(type);
      await expect(num(page, 'tapCapacity')).toHaveValue('0');
      await expect(num(page, 'tapRegen')).toHaveValue('0');
    }
    for (const f of ['tapCapacity', 'tapRegen']) {
      for (const [typed, expected] of [['007', 7], [' 1 500 ', 1500], ['5$%', 5], ['', 0], ['25', 25]] as [string, number][]) {
        await num(page, f).fill(typed);
        await num(page, f).blur();
        await expect(num(page, f), `${f} "${typed}"`).toHaveValue(String(expected));
        expect((await cur(page, 'S1')).levels[0][f]).toBe(expected);
      }
    }
  });

  test('Income per Tap, Income Per Turn and Spend Constant: own resource rows, no Gems, no repeats, corrected, removable', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('S1'));
    for (const list of LISTS) {
      expect((await cur(page, 'S1')).levels[0][list]).toEqual([]);
      const add = page.locator(`[data-act="${list}-add"][data-lv="0"]`);
      await add.click();
      await add.click();
      const selects = page.locator(`select[data-list="${list}"][data-lv="0"]`);
      await expect(selects).toHaveCount(2);
      await expect(selects.first().locator('option', { hasText: /^Gems$/ })).toHaveCount(0);
      const types = (await cur(page, 'S1')).levels[0][list].map((r: any) => r.type);
      expect(new Set(types).size).toBe(2);
      await expect(selects.first().locator('option', { hasText: new RegExp(`^${types[1]}$`) })).toBeDisabled();
      await amount(page, list, 1).fill(' 012 ');
      await amount(page, list, 1).blur();
      await expect(amount(page, list, 1)).toHaveValue('12');
      await page.locator(`[data-act="${list}-del"][data-lv="0"][data-pi="0"]`).click();
      expect((await cur(page, 'S1')).levels[0][list]).toEqual([{ type: types[1], amount: 12 }]);
    }
    expect((await cur(page, 'S1')).levels[0].price).toEqual([{ type: 'Gold', amount: 1000 }]);   // the price is a list of its own
    const out = await page.evaluate(() => SettlementsModel.toFile(SttDB.getAll()).settlements[0].levels[0]);
    expect(out.incomePerTap.length + out.incomePerTurn.length + out.spendConstant.length).toBe(3);
  });

  test('Add Level copies the five fields; editing the copy leaves the previous level alone', async ({ page }) => {
    await open(page);
    const filled = { price: [], tapCapacity: 10, tapRegen: 2, incomePerTap: [{ type: 'Gold', amount: 1 }], incomePerTurn: [{ type: 'Food', amount: 3 }], spendConstant: [{ type: 'Oil', amount: 4 }] };
    await loadAndSelect(page, rec('S1', 'Settlement', { maxLevel: 2, levels: [filled] }));
    await page.locator('[data-act="level-add"]').click();
    const { price, ...five } = filled;
    expect((await cur(page, 'S1')).levels[1]).toMatchObject(five);
    await amount(page, 'incomePerTurn', 0, 1).fill('9');
    expect((await cur(page, 'S1')).levels[0].incomePerTurn).toEqual([{ type: 'Food', amount: 3 }]);
  });
});

// Alexander's answers (2026-12-10): Upgrades get a Min Level like Buildings and Actions; a MegaCity has no footprint settings.
test.describe('Settlements editor: Unlock Upgrades and MegaCity footprint', () => {
  test('an Upgrade has Min Level: whole number, 0 (no level) by default', async ({ page }) => {
    await openEditor(page);
    await page.evaluate(() => App.setMode('upgrades'));
    await page.evaluate(() => UpgDB.add());
    const field = page.locator('#upg-f-minLevel');
    await expect(field).toHaveValue('0');
    const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('upgdb_autosave')!).upgrades[0].minLevel);
    for (const [typed, expected] of [['3', 3], ['007', 7], ['2.6', 3], ['-4', 0], ['5000', 1000], ['', 0]] as [string, number][]) {
      await field.fill(typed);
      await field.blur();
      await expect(field, `typed "${typed}"`).toHaveValue(String(expected));
      expect(await stored(), `typed "${typed}"`).toBe(expected);
    }
  });

  test('a Main level lists the Upgrades whose Min Level equals it; other types do not', async ({ page }) => {
    await open(page);
    await page.evaluate(() => { UpgDB.getAll().push({ id: 'Info_Upg', minLevel: 3 } as any, { id: 'Info_Never' } as any); });   // as Buildings and Actions are seeded above
    await loadAndSelect(page, rec('M1', 'Main', { maxLevel: 3, levels: [{ price: [] }, { price: [] }, { price: [] }] }));
    const card = (n: number) => page.locator('.level-card').nth(n - 1);
    await expect(card(3).locator('.hexdb-row', { hasText: 'Unlock Upgrades' })).toContainText('1 upgrade');
    await expect(card(3)).toContainText('Info_Upg');
    await expect(card(2)).not.toContainText('Info_Upg');
    await expect(card(1)).not.toContainText('Info_Never');
    await page.locator('#stt-f-type').selectOption('Settlement');
    await expect(card(3)).not.toContainText('Unlock Upgrades');
  });

  test('MegaCity has no Footprint and no Change Footprint; Main keeps both', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('G1', 'MegaCity', { maxLevel: 2, levels: [{ price: [], occupiedOffsets: ['N'] }, { price: [], changeFootprint: true, occupiedOffsets: ['S'] }] }));
    await expect(page.locator('button[data-fp]')).toHaveCount(0);
    await expect(page.locator('input[data-f="changeFootprint"]')).toHaveCount(0);
    await expect(page.locator('.level-card').first()).not.toContainText('Footprint');
    const out = await page.evaluate(() => SettlementsModel.toFile(SttDB.getAll()).settlements[0].levels);
    expect(out.map((l: any) => [l.changeFootprint, l.occupiedOffsets])).toEqual([[false, []], [false, []]]);
    await page.locator('#stt-f-type').selectOption('Main');
    await expect(page.locator('button[data-fp][data-lv="0"]').first()).toBeVisible();
    await expect(page.locator('input[data-f="changeFootprint"][data-lv="1"]')).toBeVisible();
  });
});

test.describe('Settlements editor: delete guards', () => {
  test('the only Main Settlement and the only Settlement record cannot be deleted', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('M1', 'Main'), rec('S1'), rec('G1', 'MegaCity'));
    await page.locator('#stt-list .hexdb-list-row', { hasText: 'M1' }).click();
    await page.evaluate(() => SttDB.deleteSelected());
    await page.locator('#stt-list .hexdb-list-row', { hasText: 'S1' }).click();
    await page.evaluate(() => SttDB.deleteSelected());
    expect((await all(page)).map((s: any) => s.id).sort()).toEqual(['G1', 'M1', 'S1']);
  });

  test('a MegaCity can be deleted after the confirmation', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('G1', 'MegaCity'), rec('M1', 'Main'), rec('S1'));
    await page.locator('#stt-list .hexdb-list-row', { hasText: 'G1' }).click();
    await page.evaluate(() => SttDB.deleteSelected());
    await page.getByRole('button', { name: /^(OK|Delete|Yes)$/ }).first().click();
    expect((await all(page)).map((s: any) => s.id).sort()).toEqual(['M1', 'S1']);
  });
});

test.describe('Settlements editor: files', () => {
  test('a legacy settlement_database.json loads in the new format', async ({ page }) => {
    await open(page);
    await page.evaluate(() => SttDB.load(JSON.stringify({ version: 1, settlements: [{
      id: 'Old', textId: 'old', spriteName: 'x', settlementType: 'Main Settlement', biome: 'Summer', filterCategory: 'FilterSettlement',
      startLevel: 1, maxLevel: 2, buildCostGold: 5, buildCostGems: 0,
      levels: [{ level: 1, upgradePriceGold: 400, upgradePriceGems: 0 }, { level: 2, upgradePriceGold: 900, upgradePriceGems: 2 }],
    }] })));
    const s = await cur(page, 'Old');
    expect(s.type).toBe('Main');
    expect(s.levels[1].price).toEqual([{ type: 'Gold', amount: 900 }, { type: 'Gems', amount: 2 }]);
    expect(JSON.parse(await page.evaluate(() => SttDB.getJson())).settlements[0]).not.toHaveProperty('spriteName');
  });

  test('the type filter narrows the list and the counter names every type', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('M1', 'Main'), rec('S1'), rec('S2'), rec('G1', 'MegaCity'));
    await page.locator('#stt-filter-type').selectOption('Settlement');
    await expect(page.locator('#stt-list .hexdb-list-row')).toHaveCount(2);
    await expect(page.locator('#stt-count')).toContainText('Main 1');
    await expect(page.locator('#stt-count')).toContainText('MegaCity 1');
  });
});

test.describe('Settlements editor: settlements.json on the server', () => {
  test('startup merges: an unpublished local edit is kept, an untouched record takes the server update, a new server record arrives', async ({ page }) => {
    const gh = new FakeGitHub();
    gh.setJson('settlements.json', file(rec('M1', 'Main'), rec('S1')));
    await open(page, gh);
    await expect.poll(async () => (await all(page)).length).toBe(2);
    await page.locator('#stt-list .hexdb-list-row', { hasText: 'S1' }).click();
    await page.locator('#stt-f-maxLevel').fill('7');
    await page.locator('#stt-f-maxLevel').blur();            // S1 edited here, not published
    gh.setJson('settlements.json', file(rec('M1', 'Main', { maxLevel: 9 }), rec('S1'), rec('G1', 'MegaCity')));
    await reloadEditor(page);
    await expect.poll(async () => (await all(page)).map((s: any) => s.id).sort()).toEqual(['G1', 'M1', 'S1']);
    expect((await cur(page, 'M1')).maxLevel).toBe(9);                                   // untouched: the server's update
    expect((await cur(page, 'S1')).maxLevel).toBe(7);                                   // edited here: kept
  });

  test('a local edit wins over a server change of the same record (kept, not lost)', async ({ page }) => {
    const gh = new FakeGitHub();
    gh.setJson('settlements.json', file(rec('S1')));
    await open(page, gh);
    await expect.poll(async () => (await all(page)).length).toBe(1);
    await page.locator('#stt-list .hexdb-list-row').first().click();
    await page.locator('#stt-f-maxLevel').fill('8');
    await page.locator('#stt-f-maxLevel').blur();
    gh.setJson('settlements.json', file(rec('S1', 'Settlement', { maxLevel: 5 })));
    await reloadEditor(page);
    await page.waitForTimeout(500);
    expect((await cur(page, 'S1')).maxLevel).toBe(8);
  });

  test('Publish Common Data writes settlements.json, and the published copy becomes the merge base', async ({ page }) => {
    const gh = new FakeGitHub();
    await open(page, gh);
    await page.evaluate(() => SttDB.add());
    await page.evaluate(() => { void GitHubSync.publishCommon(); });
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect.poll(() => gh.putPaths()).toContain('settlements.json');
    await quiesceAfterDialog(page);
    const pub = gh.json('settlements.json');
    expect(pub.settlements.map((s: any) => s.id)).toEqual(['NewSettlement_1']);
    expect(pub.version).toBe(1);
    gh.setJson('settlements.json', file(rec('NewSettlement_1', 'Settlement', { maxLevel: 6 })));
    await reloadEditor(page);
    await expect.poll(async () => (await cur(page, 'NewSettlement_1'))?.maxLevel).toBe(6);   // someone else's later change is applied
  });

  test('with no Settlement the Publish Common Data dialog does not offer settlements.json', async ({ page }) => {
    const gh = new FakeGitHub();
    await open(page, gh);
    await page.evaluate(() => { void GitHubSync.publishCommon(); });
    await expect(page.locator('body')).not.toContainText('settlements.json: changed');
  });
});

// 1an60e01gm6: the tab had its own Publish Common Data next to the one in the top panel.
test('the Settlements tab has no Publish Common Data button of its own, only the top panel one', async ({ page }) => {
  await open(page);
  await expect(page.locator('#sts-panel')).toBeVisible();
  await expect(page.locator('button', { hasText: 'Publish Common Data' })).toHaveCount(1);
});

test('the Level Up Price tooltip says the price leads from this level to the next one', async ({ page }) => {
  await open(page);
  await loadAndSelect(page, rec('S1'));
  const title = await page.locator('.level-card', { hasText: 'Level 1' }).locator('.hexdb-label', { hasText: 'Level Up Price' }).getAttribute('title');
  expect(title).toContain('from this level to the next');
  expect(title).not.toContain('to this level.');
});

test.describe('Settlements editor: unlock lists (filter, fold, search)', () => {
  const seed = (page: Page) => page.evaluate(() => {
    BldDB.getAll().push({ id: 'Pa_One', package: 'postapoc', minLevel: 2 } as any, { id: 'Pa_Two', package: 'postapoc', minLevel: 2 } as any,
                        { id: 'Hs_One', package: 'hs', minLevel: 2 } as any);
    ActionsDB.getAll().push({ id: 'Act_One', minLevel: 2 } as any);
  });
  const two = rec('S1', 'Main', { maxLevel: 3, levels: [{ price: [] }, { price: [] }, { price: [] }] });
  const card2 = (page: Page) => page.locator('.level-card', { hasText: 'Level 2' });

  test('buildings of the active package only by default, folded behind a count', async ({ page }) => {
    await open(page);
    await seed(page);
    await loadAndSelect(page, two);
    await expect(card2(page).locator('summary', { hasText: '2 buildings' })).toBeVisible();
    await expect(card2(page)).not.toContainText('Hs_One');
    expect(await card2(page).locator('details[data-unlock="b2"]').evaluate((d: HTMLDetailsElement) => d.open)).toBe(false);
  });

  test('the package filter switches to another package or to all', async ({ page }) => {
    await open(page);
    await seed(page);
    await loadAndSelect(page, two);
    await page.locator('#stt-unlock-pkg').selectOption('hs');
    await expect(card2(page).locator('summary', { hasText: '1 building' })).toBeVisible();
    await expect(card2(page)).toContainText('Hs_One');
    await page.locator('#stt-unlock-pkg').selectOption('');
    await expect(card2(page).locator('summary', { hasText: '3 buildings' })).toBeVisible();
  });

  test('a level with nothing to unlock for the package says none', async ({ page }) => {
    await open(page);
    await seed(page);
    await loadAndSelect(page, two);
    await expect(page.locator('.level-card', { hasText: 'Level 3' }).locator('.hexdb-row', { hasText: 'Unlock Buildings' })).toContainText('none');
  });

  test('the search box hides the ids that do not match', async ({ page }) => {
    await open(page);
    await seed(page);
    await loadAndSelect(page, two);
    await card2(page).locator('summary', { hasText: 'buildings' }).click();
    await card2(page).locator('input[data-unlock-search="b2"]').fill('two');
    await expect(card2(page).locator('.hexdb-tag', { hasText: 'Pa_Two' })).toBeVisible();
    await expect(card2(page).locator('.hexdb-tag', { hasText: 'Pa_One' })).toBeHidden();
  });

  test('an unfolded list stays unfolded after the card is re-rendered, and the filter survives a reload', async ({ page }) => {
    await open(page);
    await seed(page);
    await loadAndSelect(page, two);
    await card2(page).locator('summary', { hasText: 'buildings' }).click();
    await page.evaluate(() => new Promise(r => setTimeout(r, 50)));     // the details 'toggle' event is queued after the click
    await page.locator('#stt-f-maxLevel').fill('5');
    await page.locator('#stt-f-maxLevel').blur();          // re-renders the record
    expect(await card2(page).locator('details[data-unlock="b2"]').evaluate((d: HTMLDetailsElement) => d.open)).toBe(true);
    await page.locator('#stt-unlock-pkg').selectOption('');
    await reloadEditor(page);
    await page.evaluate(() => App.setMode('settlements'));
    expect(await page.evaluate(() => localStorage.getItem('sttdb-unlock-pkg'))).toBe('');
  });
});

test.describe('Publish Common Data: the author sees that it worked', () => {
  test('the success message names the files and stays long enough to be read (not the default 2 s)', async ({ page }) => {
    const gh = new FakeGitHub();
    await open(page, gh);
    await page.evaluate(() => SttDB.add());
    await page.evaluate(() => { void GitHubSync.publishCommon(); });
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    const toast = page.locator('.toast', { hasText: 'Published:' });
    await expect(toast).toContainText('settlements.json');
    await expect(toast).toContainText('GitHub Pages can take a few minutes');
    await page.waitForTimeout(3500);                       // past the old 2 s lifetime
    await expect(toast).toBeVisible();
  });

  test('when every file already matches the server a message says so instead of closing silently', async ({ page }) => {
    const gh = new FakeGitHub();
    await open(page, gh);
    await page.evaluate(() => SttDB.add());
    await page.evaluate(() => { void GitHubSync.publishCommon(); });
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect(page.locator('.toast', { hasText: 'Published:' })).toBeVisible();
    await quiesceAfterDialog(page);
    await page.evaluate(() => { void GitHubSync.publishCommon(); });
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.locator('.toast', { hasText: 'nothing to publish' })).toBeVisible();
  });
});

test.describe('Settlements editor: folding', () => {
  const two = () => rec('S1', 'Settlement', { maxLevel: 2, levels: [{ price: [] }, { price: [] }] });
  const price = (page: Page, n: number) => page.locator('.level-card').nth(n).locator('.level-body');

  test('the sprites block folds by its title and stays folded after a reload', async ({ page }) => {
    await open(page);
    const title = page.locator('#sts-panel h2');
    await expect(page.locator('#sts-panel .sts-cols').first()).toBeVisible();
    await title.click();
    await expect(page.locator('#sts-panel .sts-cols').first()).toBeHidden();
    await expect(title).toBeVisible();
    await reloadEditor(page);
    await page.evaluate(() => App.setMode('settlements'));
    await expect(page.locator('#sts-panel .sts-cols').first()).toBeHidden();
    await title.click();
    await expect(page.locator('#sts-panel .sts-cols').first()).toBeVisible();
  });

  test('a level folds by its header and stays folded when the record is redrawn', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, two());
    await page.locator('.level-hdr').first().click();
    await expect(price(page, 0)).toBeHidden();
    await expect(price(page, 1)).toBeVisible();
    await page.locator('#stt-f-type').selectOption('MegaCity');
    await expect(price(page, 0)).toBeHidden();
  });

  test('Collapse all folds the sprites, Main Info and every level; Expand all opens them again', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, two());
    const parts = [page.locator('#sts-panel .sts-cols').first(), page.locator('#stt-f-id'), price(page, 0), price(page, 1)];
    await page.getByRole('button', { name: 'Collapse all' }).click();
    for (const part of parts) await expect(part).toBeHidden();
    await expect(page.locator('.level-hdr').first()).toBeVisible();   // the list of levels stays
    await page.getByRole('button', { name: 'Expand all' }).click();
    for (const part of parts) await expect(part).toBeVisible();
  });
});
