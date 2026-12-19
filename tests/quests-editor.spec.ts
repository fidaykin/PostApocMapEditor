import { test, expect, Page } from '@playwright/test';
import { openEditor, reloadEditor, FakeGitHub, quiesceAfterDialog } from './helpers';

// Level Up Quests editor (ClickUp 1an60e01vt5, D-67..D-72): list, Main Info, Conditions (Local / Global · Maps), file, merge with the
// server, Publish Common Data. The record rules themselves are unit tested in quests-model.spec.ts.

const rec = (id: string, extra: Record<string, unknown> = {}) => ({
  id, idDescription: 'quest_' + id.toLowerCase(), type: 'Local', logic: 'Maps', category: 'Universal', spriteName: '',
  count: 5, radius: 2, availableTiles: ['Forests'], negativeConditions: [], ...extra,
});
const file = (...quests: any[]) => ({ version: 1, quests });
const all = (page: Page) => page.evaluate(() => QuestsDB.getAll());

async function open(page: Page, gh?: FakeGitHub) {
  await openEditor(page, gh ? { gh, pat: true } : {});
  await page.evaluate(() => App.setMode('luq'));
}
async function loadAndSelect(page: Page, ...quests: any[]) {
  await page.evaluate((f) => QuestsDB.load(JSON.stringify(f)), file(...quests));
  await page.locator('#luq-list .hexdb-list-row', { hasText: quests[0].id }).first().click();
}

test.describe('Level Up Quests editor', () => {
  test('the tab is in the MORE menu and opens an empty list', async ({ page }) => {
    await open(page);
    await expect(page.locator('#tab-luq')).toHaveText('LEVEL UP QUESTS');
    await expect(page.locator('#luq-main')).toBeVisible();
    await expect(page.locator('#luq-count')).toHaveText('0 shown / 0');
  });

  test('+ Add Quest makes NewQuest_N: Local, Maps, Count 1, Radius 1', async ({ page }) => {
    await open(page);
    await page.evaluate(() => { QuestsDB.add(); QuestsDB.add(); });
    expect((await all(page)).map((q: any) => q.id)).toEqual(['NewQuest_1', 'NewQuest_2']);
    expect((await all(page))[1]).toMatchObject({ type: 'Local', logic: 'Maps', category: 'Universal', count: 1, radius: 1 });
    await expect(page.locator('#luq-f-id')).toHaveValue('NewQuest_2');
  });

  test('Local shows Count and Radius; Global shows Is Percent and a locked Max radius', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('Q_1'));
    await expect(page.locator('#luq-f-count')).toHaveValue('5');
    await expect(page.locator('#luq-f-radius')).toHaveValue('2');
    await page.selectOption('#luq-f-type', 'Global');
    await expect(page.locator('#luq-f-isPercent')).toBeVisible();
    await expect(page.locator('#luq-f-radius')).toHaveCount(0);
    await expect(page.locator('#luq-cond input[disabled]')).toHaveValue('Max');
    await page.locator('#luq-f-isPercent').check();
    await expect(page.locator('#luq-f-percent')).toBeVisible();
    await expect(page.locator('#luq-f-count')).toHaveCount(0);
    expect((await all(page))[0]).toMatchObject({ type: 'Global', isPercent: true, percent: 1 });
  });

  test('Copy and Paste duplicate the selected quest as ID_copy, again as ID_copy_copy (1an60e0288b)', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('Q_1', { count: 7 }));
    await page.getByRole('button', { name: 'Copy', exact: true }).click();
    await page.getByRole('button', { name: 'Paste', exact: true }).click();
    await expect(page.locator('#luq-f-id')).toHaveValue('Q_1_copy');
    await page.getByRole('button', { name: 'Paste', exact: true }).click();
    const q = await all(page);
    expect(q.map((r: any) => r.id)).toEqual(['Q_1', 'Q_1_copy', 'Q_1_copy_copy']);
    expect(q[1]).toMatchObject({ count: 7, idDescription: 'quest_q_1', availableTiles: ['Forests'] });
    // an independent copy: changing it leaves the original alone
    await page.fill('#luq-f-count', '3'); await page.locator('#luq-f-count').blur();
    expect((await all(page))[0].count).toBe(7);
  });

  test('Copy and Paste sit at the bottom right of the record frame, not in the quest list (1an60e0288b)', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('Q_1'));
    await expect(page.locator('#luq-left').getByRole('button', { name: 'Copy', exact: true })).toHaveCount(0);
    await expect(page.locator('#luq-left').getByRole('button', { name: 'Paste', exact: true })).toHaveCount(0);
    const paste = page.locator('#luq-right').getByRole('button', { name: 'Paste', exact: true });
    await expect(paste).toBeVisible();
    const right = await page.locator('#luq-right').boundingBox(), pb = await paste.boundingBox();
    expect(pb!.x + pb!.width).toBeGreaterThan(right!.x + right!.width - 40);   // against the right edge
    const cond = await page.locator('#luq-cond').boundingBox();
    expect(pb!.y).toBeGreaterThan(cond!.y + cond!.height - 1);                // below the last section
  });

  test('Paste with nothing copied changes nothing', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('Q_1'));
    await page.getByRole('button', { name: 'Paste', exact: true }).click();
    expect((await all(page)).length).toBe(1);
  });

  test('ID_Description shows the English text of its key under the field, like Actions > Text ID (1an60e0284r)', async ({ page }) => {
    await open(page);
    await page.evaluate(() => LocalizationKeys.add('quest_q_1', 'Build three forests', ''));
    await loadAndSelect(page, rec('Q_1', { idDescription: 'quest_q_1' }));
    await expect(page.locator('#luq-f-idDescription + .idfield-hint')).toContainText('Build three forests');
    await page.fill('#luq-f-idDescription', 'no_such_key');
    await expect(page.locator('#luq-f-idDescription + .idfield-hint')).toContainText('Key not found');
    await page.fill('#luq-f-idDescription', '');
    await expect(page.locator('#luq-f-idDescription + .idfield-hint')).toHaveText('');
  });

  test('ID_Description: spaces in front (and after) are cut off the field and the record (1an60e0284h)', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('Q_1'));
    const f = page.locator('#luq-f-idDescription');
    await f.fill('   quest_new  ');
    await f.blur();
    await expect(f).toHaveValue('quest_new');
    expect((await all(page))[0].idDescription).toBe('quest_new');
  });

  test('Count and Radius clean what is typed: whole numbers, empty becomes 1', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('Q_1'));
    await page.fill('#luq-f-count', '25.7');
    await page.locator('#luq-f-count').blur();
    await page.fill('#luq-f-radius', '');
    await page.locator('#luq-f-radius').blur();
    expect((await all(page))[0]).toMatchObject({ count: 26, radius: 1 });
  });

  test('the Logic list follows the Type; a logic without condition fields says so', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('Q_1', { type: 'Global' }));
    await expect(page.locator('#luq-f-logic option')).toHaveText(['Maps', 'Income', 'Resource Store', 'Upgrades', 'Settlements', 'Other']);
    await page.selectOption('#luq-f-logic', 'Upgrades');
    await expect(page.locator('body')).toContainText('not described yet');
    expect((await all(page))[0].logic).toBe('Upgrades');
  });

  test('a duplicate id and a missing key are flagged next to the ID', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('Q_1'), rec('Q_2', { idDescription: '' }));
    await page.locator('#luq-list .hexdb-list-row', { hasText: 'Q_2' }).click();
    await expect(page.locator('#luq-problems')).toContainText('ID_Description is empty');
    await page.fill('#luq-f-id', 'q_1');
    await expect(page.locator('#luq-problems')).toContainText('already used');
  });

  test('the problems box warns about empty Available Tiles and about a quest no level uses, and both go away when fixed', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('Q_W', { availableTiles: [] }));
    await page.evaluate(() => SttDB.load(JSON.stringify({ version: 1, settlements: [{ id: 'M1', type: 'Main', package: 'postapoc', startLevel: 1, maxLevel: 2,
      levels: [{ level: 1, price: [{ type: 'Gold', amount: 1 }] }, { level: 2, price: [] }] }] })));
    await page.locator('#luq-list .hexdb-list-row', { hasText: 'Q_W' }).first().click();   // re-render with the settlements known
    const box = page.locator('#luq-problems');
    await expect(box).toContainText('Available Tiles is empty');
    await expect(box).toContainText('Not used: no Settlement level lists this quest in Special');
    await page.evaluate(() => { const q = QuestsDB.getAll()[0]; q.availableTiles = ['Forests']; const s = SttDB.getAll()[0]; s.levels[0].special = ['Q_W']; });
    await page.locator('#luq-list .hexdb-list-row', { hasText: 'Q_W' }).first().click();
    await expect(box).not.toContainText('Available Tiles is empty');
    await expect(box).not.toContainText('Not used');
  });

  test('Unlocked Tiles tops the Available Tiles picker and Locked Tiles the Negative Conditions one; both are accepted as tags', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('Q_U', { availableTiles: [], negativeConditions: [] }));
    const lists = await page.evaluate(() => ({
      avail: [...document.querySelectorAll('#luq-id-list option')].map(o => (o as HTMLOptionElement).value),
      neg: [...document.querySelectorAll('#luq-neg-id-list option')].map(o => (o as HTMLOptionElement).value),
    }));
    expect(lists.avail[0]).toBe('Unlocked Tiles');
    expect(lists.neg[0]).toBe('Locked Tiles');
    const availInput = page.locator('.hexdb-tag-input[data-tags-field="availableTiles"]');
    await availInput.fill('Unlocked Tiles');
    await availInput.press('Enter');
    const negInput = page.locator('.hexdb-tag-input[data-tags-field="negativeConditions"]');
    await negInput.fill('Locked Tiles');
    await negInput.press('Enter');
    expect(await all(page)).toMatchObject([{ availableTiles: ['Unlocked Tiles'], negativeConditions: ['Locked Tiles'] }]);
    const invalid = await page.evaluate(() => document.querySelectorAll('#luq-right .hexdb-tag.idfield-invalid').length);
    expect(invalid).toBe(0);
  });

  test('Delete warns where the quest is used in Special', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('Q_1'));
    await page.evaluate(() => {
      SttDB.load(JSON.stringify({ version: 1, settlements: [{ id: 'M1', type: 'Main', package: 'postapoc', startLevel: 1, maxLevel: 2,
        levels: [{ level: 1, price: [{ type: 'Gold', amount: 1 }], special: 'Q_1' }, { level: 2, price: [] }] }] }));
      (window as any).__confirmMsg = '';
      window.confirm = (m?: string) => { (window as any).__confirmMsg = m; return false; };
    });
    await page.evaluate(() => QuestsDB.deleteSelected());
    expect(await page.evaluate(() => (window as any).__confirmMsg)).toContain('M1 level 1');
    expect((await all(page)).length).toBe(1);
  });

  test('the list filters by Type, Logic and Category and by id', async ({ page }) => {
    await open(page);
    await page.evaluate((f) => QuestsDB.load(JSON.stringify(f)), file(rec('A_Local'), rec('B_Global', { type: 'Global', category: 'Main' }), rec('C_Global', { type: 'Global', logic: 'Income' })));
    await expect(page.locator('#luq-count')).toHaveText('3 shown / 3');
    await page.selectOption('#luq-filter-type', 'Global');
    await expect(page.locator('#luq-count')).toHaveText('2 shown / 3');
    await page.selectOption('#luq-filter-logic', 'Maps');
    await expect(page.locator('#luq-count')).toHaveText('1 shown / 3');
    await page.selectOption('#luq-filter-type', '');
    await page.selectOption('#luq-filter-logic', '');
    await page.selectOption('#luq-filter-category', 'Main');
    await expect(page.locator('#luq-list .hexdb-list-row')).toHaveText([/B_Global/]);
    await page.selectOption('#luq-filter-category', '');
    await page.fill('#luq-search', 'a_loc');
    await expect(page.locator('#luq-list .hexdb-list-row')).toHaveText([/A_Local/]);
  });

  test('the list survives a reload (autosave)', async ({ page }) => {
    await open(page);
    await page.evaluate((f) => QuestsDB.load(JSON.stringify(f)), file(rec('Q_1')));
    await reloadEditor(page);
    expect((await all(page)).map((q: any) => q.id)).toEqual(['Q_1']);
  });
});

test.describe('Level Up Quests: server', () => {
  test('the published file is merged in and a local edit is kept', async ({ page }) => {
    await open(page);
    await page.evaluate((f) => QuestsDB.load(JSON.stringify(f)), file(rec('Q_1'), rec('Q_2')));
    await page.evaluate((f) => QuestsDB.rebaseTo(f), file(rec('Q_1'), rec('Q_2')));
    await page.evaluate(() => { QuestsDB.getAll()[0].count = 9; });   // a local edit of Q_1
    const r = await page.evaluate((f) => QuestsDB.mergeFromServer(f), file(rec('Q_1', { count: 7 }), rec('Q_2', { count: 3 }), rec('Q_3')));
    expect(r).toMatchObject({ kept: 1, fromServer: 2 });
    const byId = Object.fromEntries((await all(page)).map((q: any) => [q.id, q]));
    expect(byId.Q_1.count).toBe(9);      // kept
    expect(byId.Q_2.count).toBe(3);      // untouched here: the server's
    expect(byId.Q_3).toBeTruthy();       // new on the server
  });

  test('Publish Common Data writes upgrade_quests.json once there is a quest, and a later server change is merged on reload', async ({ page }) => {
    const gh = new FakeGitHub();
    await open(page, gh);
    await page.evaluate((f) => QuestsDB.load(JSON.stringify(f)), file(rec('Q_1')));
    await page.evaluate(() => { void GitHubSync.publishCommon(); });
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect.poll(() => gh.putPaths()).toContain('upgrade_quests.json');
    await quiesceAfterDialog(page);
    expect(gh.json('upgrade_quests.json')).toMatchObject({ version: 1, quests: [{ id: 'Q_1', count: 5 }] });
    gh.setJson('upgrade_quests.json', file(rec('Q_1', { count: 8 })));
    await reloadEditor(page);
    await expect.poll(async () => (await all(page))[0]?.count).toBe(8);   // someone else's later change is applied
  });

  test('with no quest the Publish Common Data dialog does not offer upgrade_quests.json', async ({ page }) => {
    const gh = new FakeGitHub();
    await open(page, gh);
    await page.evaluate(() => { void GitHubSync.publishCommon(); });
    await expect(page.locator('body')).not.toContainText('upgrade_quests.json: changed');
  });

  test('Save writes upgrade_quests.json (a file round trip)', async ({ page }) => {
    await open(page);
    await page.evaluate((f) => QuestsDB.load(JSON.stringify(f)), file(rec('Q_1', { type: 'Global', count: 3 })));
    const text = await page.evaluate(() => QuestsDB.getJson());
    await page.evaluate((t) => QuestsDB.load(t), text);
    expect((await all(page))[0]).toMatchObject({ id: 'Q_1', type: 'Global', count: 3 });
    expect((await all(page))[0].radius).toBeUndefined();
  });

  test('the Available Tiles picker lists Roads, Bridges, Road_1 and Bridge_1; the Settlements counters only for Global', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('Q_R', { availableTiles: [] }));
    const list = () => page.evaluate(() => [...document.querySelectorAll('#luq-id-list option')].map(o => (o as HTMLOptionElement).value));
    expect(await list()).toEqual(expect.arrayContaining(['Roads', 'Bridges', 'Road_1', 'Bridge_1']));
    expect(await list()).not.toContain('Settlements Active');
    await page.selectOption('#luq-f-type', 'Global');
    expect(await list()).toEqual(expect.arrayContaining(['Settlements Unlocked', 'Settlements Active', 'MegaCity Unlocked', 'MegaCity Active']));
    const input = page.locator('.hexdb-tag-input[data-tags-field="availableTiles"]');
    for (const v of ['Roads', 'Bridge_1', 'Settlements Active']) { await input.fill(v); await input.press('Enter'); }
    expect(await all(page)).toMatchObject([{ availableTiles: ['Roads', 'Bridge_1', 'Settlements Active'] }]);
    expect(await page.evaluate(() => document.querySelectorAll('#luq-right .hexdb-tag.idfield-invalid').length)).toBe(0);
  });

  test('Global · Settlements: Levels Total switches Count + Needed level to Total Level Count; no Negative Conditions', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('Q_S', { type: 'Global', logic: 'Settlements', availableTiles: ['All'] }));
    await expect(page.locator('#luq-f-count')).toBeVisible();
    await expect(page.locator('#luq-f-neededLevel')).toBeVisible();
    await expect(page.locator('#luq-f-totalLevelCount')).toHaveCount(0);
    await expect(page.locator('[data-tags-field="negativeConditions"]')).toHaveCount(0);
    await page.fill('#luq-f-neededLevel', '3');
    await page.press('#luq-f-neededLevel', 'Tab');
    await page.selectOption('#luq-f-settlementKind', 'Mega');
    expect(await all(page)).toMatchObject([{ levelsTotal: false, neededLevel: 3, availableTiles: ['Mega'] }]);
    await page.locator('#luq-f-levelsTotal').check();
    await expect(page.locator('#luq-f-totalLevelCount')).toBeVisible();
    await expect(page.locator('#luq-f-count')).toHaveCount(0);
    await expect(page.locator('#luq-f-neededLevel')).toHaveCount(0);
    await page.fill('#luq-f-totalLevelCount', '10');
    await page.press('#luq-f-totalLevelCount', 'Tab');
    expect(await all(page)).toMatchObject([{ levelsTotal: true, totalLevelCount: 10 }]);
  });
});

// Global Income / Resource Store (1an60e03gr9, 1an60e03grb) and Local Settlements (1an60e03gqq); D-76, D-77.
test.describe('Level Up Quests editor: resource and tap-gold conditions', () => {
  test('Income shows the resource block: Gold 0 to start, Gems not offered, Add Res takes the next free resource, one per resource', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('Q_Inc', { type: 'Global', logic: 'Income' }));
    await expect(page.locator('#luq-cond')).toContainText('Target Income per Turn');
    await expect(page.locator('[data-qk="type"]')).toHaveValue('Gold');
    await expect(page.locator('[data-qk="type"] option')).not.toContainText(['Gems']);
    await page.locator('[data-qres-add]').click();
    expect((await all(page))[0].resources).toEqual([{ type: 'Gold', amount: 0 }, { type: 'Food', amount: 0 }]);
    // a resource the other row uses is disabled in this row
    await expect(page.locator('[data-qres="0"][data-qk="type"] option', { hasText: /^Food$/ })).toBeDisabled();
  });

  test('the amount keeps digits only, empty becomes 0, the row can be removed, the quest is saved with the list', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('Q_Sto', { type: 'Global', logic: 'Resource Store' }));
    await expect(page.locator('#luq-cond')).toContainText('Storage Resource');
    await page.fill('[data-qres="0"][data-qk="amount"]', ' 1 5x00 ');
    await page.locator('[data-qres="0"][data-qk="amount"]').blur();
    await expect(page.locator('[data-qres="0"][data-qk="amount"]')).toHaveValue('1500');
    await page.fill('[data-qres="0"][data-qk="amount"]', '');
    await page.locator('[data-qres="0"][data-qk="amount"]').blur();
    await expect(page.locator('[data-qres="0"][data-qk="amount"]')).toHaveValue('0');
    await page.fill('[data-qres="0"][data-qk="amount"]', '800');
    await page.locator('[data-qres="0"][data-qk="amount"]').blur();
    await page.selectOption('[data-qres="0"][data-qk="type"]', 'Lumber');
    const json = JSON.parse(await page.evaluate(() => QuestsDB.getJson()));
    expect(json.quests[0].resources).toEqual([{ type: 'Lumber', amount: 800 }]);
    await page.locator('[data-qres-del="0"]').click();
    expect((await all(page))[0].resources).toEqual([]);
    await expect(page.locator('#luq-problems')).toContainText('no resource');
  });

  test('Local · Settlements: Need Gold, locked Available Tiles All and Radius 0; no Count / Levels fields', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('Q_Tap'));
    await expect(page.locator('#luq-f-logic option')).toHaveText(['Maps', 'Settlements', 'Other']);
    await page.selectOption('#luq-f-logic', 'Settlements');
    await expect(page.locator('#luq-f-needGold')).toHaveValue('0');
    await expect(page.locator('#luq-cond input[disabled]')).toHaveCount(2);
    await expect(page.locator('#luq-cond input[disabled]').nth(0)).toHaveValue('All');
    await expect(page.locator('#luq-cond input[disabled]').nth(1)).toHaveValue('0');
    await expect(page.locator('#luq-f-count, #luq-f-levelsTotal, #luq-f-neededLevel')).toHaveCount(0);
    await page.fill('#luq-f-needGold', ' 2 5#0 ');
    await page.locator('#luq-f-needGold').blur();
    await expect(page.locator('#luq-f-needGold')).toHaveValue('250');
    expect((await all(page))[0]).toMatchObject({ type: 'Local', logic: 'Settlements', needGold: 250 });
  });

  test('Global · Settlements still shows its own fields (Levels Total, Count, Needed Settlements level)', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, rec('Q_GS', { type: 'Global', logic: 'Settlements' }));
    await expect(page.locator('#luq-f-levelsTotal')).toBeVisible();
    await expect(page.locator('#luq-f-needGold')).toHaveCount(0);
  });
});
