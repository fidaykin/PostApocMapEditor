import { test, expect, Page } from '@playwright/test';
import { openEditor, reloadEditor, FakeGitHub, quiesceAfterDialog } from './helpers';

// Daily Quests editor (ClickUp 1an60e03hcp): list, Main Info, Settings, file, merge with the server, Publish Common Data.
// The record rules themselves are unit tested in daily-quests-model.spec.ts.

const settings = (extra: Record<string, unknown> = {}) => ({ resetHourUtc: 7, questsPerDay: 1, maxTokens: 100, chests: [{ tokens: 20, rewardPackId: '' }], ...extra });
const rec = (id: string, extra: Record<string, unknown> = {}) =>
  ({ id, idDescription: 'dq_' + id.toLowerCase(), event: 'ExploreTiles', target: 20, tokens: 6, weight: 1, minLevel: 1, spriteName: '', ...extra });
const file = (quests: any[], st: any = settings()) => ({ version: 1, settings: st, quests });
const all = (page: Page) => page.evaluate(() => DailyQuestsDB.getAll());
const sets = (page: Page) => page.evaluate(() => DailyQuestsDB.getSettings());

async function open(page: Page, gh?: FakeGitHub) {
  await openEditor(page, gh ? { gh, pat: true } : {});
  await page.evaluate(() => App.setMode('dq'));
}
async function loadAndSelect(page: Page, f: any) {
  await page.evaluate((x) => DailyQuestsDB.load(JSON.stringify(x)), f);
  await page.locator('#dq-list .hexdb-list-row', { hasText: f.quests[0].id }).first().click();
}
const change = async (page: Page, sel: string, v: string) => { await page.fill(sel, v); await page.press(sel, 'Tab'); };

test.describe('Daily Quests editor', () => {
  test('the tab is in the MORE menu and opens an empty list with the default settings', async ({ page }) => {
    await open(page);
    await expect(page.locator('#tab-dq')).toHaveText('DAILY QUESTS');
    await expect(page.locator('#dq-main')).toBeVisible();
    await expect(page.locator('#dq-count')).toHaveText('0 shown / 0');
    await expect(page.locator('#dq-s-resetHourUtc')).toHaveValue('7');
    await expect(page.locator('#dq-s-questsPerDay')).toHaveValue('6');
    await expect(page.locator('#dq-s-maxTokens')).toHaveValue('100');
    await expect(page.locator('[data-dq-ck="tokens"]')).toHaveCount(5);
  });

  test('the old skeleton rows are gone from the QUESTS tab', async ({ page }) => {
    await open(page);
    await expect(page.locator('body')).not.toContainText('daily_collect_food');
    expect(await page.evaluate(() => document.querySelector('#quests-main')!.innerHTML.includes('Daily'))).toBe(false);
  });

  test('+ Add Quest makes a default quest: ExploreTiles, target 1, tokens 6, weight 1, min level 1', async ({ page }) => {
    await open(page);
    await page.locator('#dq-tools').getByRole('button', { name: '+ Add Quest' }).click();
    await page.evaluate(() => DailyQuestsDB.add());
    expect(await all(page)).toMatchObject([{ id: 'DQ_New_1', event: 'ExploreTiles', target: 1, tokens: 6, weight: 1, minLevel: 1 }, { id: 'DQ_New_2' }]);
    await expect(page.locator('#dq-f-id')).toHaveValue('DQ_New_2');
  });

  test('editing the form changes the quest; numbers are corrected to whole numbers in range', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, file([rec('DQ_A')]));
    await page.selectOption('#dq-f-event', 'SpendGold');
    await change(page, '#dq-f-target', '100000');
    await change(page, '#dq-f-tokens', '9');
    await change(page, '#dq-f-weight', '0');
    await change(page, '#dq-f-minLevel', '3');
    await change(page, '#dq-f-spriteName', ' icon ');
    await change(page, '#dq-f-idDescription', 'dq_spend');
    expect((await all(page))[0]).toEqual({ id: 'DQ_A', idDescription: 'dq_spend', event: 'SpendGold', target: 100000, tokens: 9, weight: 1, minLevel: 3, spriteName: 'icon' });
    await expect(page.locator('#dq-f-weight')).toHaveValue('1');
  });

  test('validation: duplicate id, quests per day above the quest count, chests out of order', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, file([rec('DQ_A'), rec('DQ_B')], settings({ questsPerDay: 2 })));
    await expect(page.locator('#dq-file-problems .dq-problem')).toHaveCount(0);
    await change(page, '#dq-f-id', 'dq_b');
    await expect(page.locator('#dq-problems')).toContainText('already used');
    await expect(page.locator('#dq-list .hexdb-list-row', { hasText: '⚠' })).toHaveCount(2);   // both quests with the id
    await change(page, '#dq-s-questsPerDay', '5');
    await expect(page.locator('#dq-file-problems')).toContainText('only 2 quest');
    await page.locator('#dq-chest-add').click();
    await change(page, '[data-dq-chest="1"][data-dq-ck="tokens"]', '10');
    await expect(page.locator('#dq-file-problems')).toContainText('must be above chest 1');
    await change(page, '#dq-s-maxTokens', '15');
    await expect(page.locator('#dq-file-problems')).toContainText('above Max tokens');
  });

  test('settings: reset hour, quests per day and max tokens are clamped; chests can be added (max 10) and removed', async ({ page }) => {
    await open(page);
    await change(page, '#dq-s-resetHourUtc', '30');
    await change(page, '#dq-s-questsPerDay', '50');
    expect(await sets(page)).toMatchObject({ resetHourUtc: 23, questsPerDay: 20 });
    await change(page, '#dq-s-maxTokens', '0');
    expect((await sets(page)).maxTokens).toBe(1);
    await change(page, '#dq-s-maxTokens', '100');
    for (let i = 0; i < 5; i++) await page.locator('#dq-chest-add').click();
    expect((await sets(page)).chests.length).toBe(10);
    await expect(page.locator('#dq-chest-add')).toBeDisabled();
    await page.locator('[data-dq-chest-del="9"]').click();
    expect((await sets(page)).chests.length).toBe(9);
    await change(page, '[data-dq-chest="0"][data-dq-ck="rewardPackId"]', ' Pack_A ');
    expect((await sets(page)).chests[0]).toEqual({ tokens: 20, rewardPackId: 'Pack_A' });
  });

  test('the list filters by event and by id; Delete removes the quest after a confirmation', async ({ page }) => {
    await open(page);
    await page.evaluate((f) => DailyQuestsDB.load(JSON.stringify(f)), file([rec('DQ_A'), rec('DQ_B', { event: 'WatchAds' }), rec('DQ_C', { event: 'WatchAds' })], settings({ questsPerDay: 1 })));
    await expect(page.locator('#dq-count')).toHaveText('3 shown / 3');
    await page.selectOption('#dq-filter-event', 'WatchAds');
    await expect(page.locator('#dq-count')).toHaveText('2 shown / 3');
    await page.fill('#dq-search', 'dq_c');
    await expect(page.locator('#dq-list .hexdb-list-row')).toHaveText([/DQ_C/]);
    await page.locator('#dq-list .hexdb-list-row').click();
    await page.evaluate(() => { window.confirm = () => true; });
    await page.locator('#dq-main .hexdb-list-footer').getByRole('button', { name: /Delete/ }).click();
    expect((await all(page)).map((q: any) => q.id)).toEqual(['DQ_A', 'DQ_B']);
  });

  test('Copy and Paste duplicate the quest as ID_copy', async ({ page }) => {
    await open(page);
    await loadAndSelect(page, file([rec('DQ_A', { target: 7 })]));
    await page.locator('#dq-right').getByRole('button', { name: 'Copy', exact: true }).click();
    await page.locator('#dq-right').getByRole('button', { name: 'Paste', exact: true }).click();
    await page.locator('#dq-right').getByRole('button', { name: 'Paste', exact: true }).click();
    expect((await all(page)).map((q: any) => q.id)).toEqual(['DQ_A', 'DQ_A_copy', 'DQ_A_copy_copy']);
    expect((await all(page))[1].target).toBe(7);
  });

  test('New file loads the six MVP quests and the default settings', async ({ page }) => {
    await open(page);
    await page.locator('#dq-tools').getByRole('button', { name: /New file/ }).click();
    expect((await all(page)).length).toBe(6);
    await expect(page.locator('#dq-count')).toHaveText('6 shown / 6');
    await expect(page.locator('#dq-file-problems .dq-problem:not(:has-text("empty"))')).toHaveCount(0);
  });

  test('the data survives a reload (autosave)', async ({ page }) => {
    await open(page);
    await page.evaluate((f) => DailyQuestsDB.load(JSON.stringify(f)), file([rec('DQ_A')], settings({ resetHourUtc: 3 })));
    await reloadEditor(page);
    expect((await all(page)).map((q: any) => q.id)).toEqual(['DQ_A']);
    expect((await sets(page)).resetHourUtc).toBe(3);
  });
});

test.describe('Daily Quests: file', () => {
  test('Save downloads daily_quests.json with a fixed layout (golden)', async ({ page }) => {
    await open(page);
    await page.evaluate((f) => DailyQuestsDB.load(JSON.stringify(f)), file([rec('DQ_A', { event: 'WatchAds', target: 3, spriteName: 'ad' })],
      settings({ chests: [{ tokens: 20, rewardPackId: 'P1' }, { tokens: 100, rewardPackId: '' }] })));
    const dl = page.waitForEvent('download');
    await page.locator('#dq-tools').getByRole('button', { name: /Save Daily Quests/ }).click();
    const d = await dl;
    expect(d.suggestedFilename()).toBe('daily_quests.json');
    const text = (await require('fs').promises.readFile(await d.path(), 'utf8')) as string;
    expect(text).toBe(JSON.stringify({
      version: 1,
      settings: { resetHourUtc: 7, questsPerDay: 1, maxTokens: 100, chests: [{ tokens: 20, rewardPackId: 'P1' }, { tokens: 100, rewardPackId: '' }] },
      quests: [{ id: 'DQ_A', idDescription: 'dq_dq_a', event: 'WatchAds', target: 3, tokens: 6, weight: 1, minLevel: 1, spriteName: 'ad' }],
    }, null, 2));
  });

  test('Load reads a file chosen in the dialog and replaces the data', async ({ page }) => {
    await open(page);
    await page.evaluate((f) => DailyQuestsDB.load(JSON.stringify(f)), file([rec('DQ_OLD')]));
    await page.setInputFiles('#dq-file-input', { name: 'daily_quests.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file([rec('DQ_N1'), rec('DQ_N2', { event: 'SpendGold' })], settings({ questsPerDay: 2, resetHourUtc: 0 })))) });
    await expect(page.locator('#dq-count')).toHaveText('2 shown / 2');
    expect((await all(page)).map((q: any) => q.id)).toEqual(['DQ_N1', 'DQ_N2']);
    expect((await sets(page)).resetHourUtc).toBe(0);
  });

  test('a bad file is refused with a message and leaves the data alone', async ({ page }) => {
    await open(page);
    await page.evaluate((f) => DailyQuestsDB.load(JSON.stringify(f)), file([rec('DQ_A')]));
    await page.evaluate(() => DailyQuestsDB.load('{oops'));
    await page.evaluate(() => DailyQuestsDB.load('[]'));
    expect((await all(page)).map((q: any) => q.id)).toEqual(['DQ_A']);
  });

  test('getJson / load round trip', async ({ page }) => {
    await open(page);
    await page.evaluate(() => DailyQuestsDB.newFile());
    const text = await page.evaluate(() => DailyQuestsDB.getJson());
    await page.evaluate(() => { DailyQuestsDB.getAll().length = 0; });
    await page.evaluate((t) => DailyQuestsDB.load(t), text);
    expect(await page.evaluate(() => DailyQuestsDB.getJson())).toBe(text);
  });
});

test.describe('Daily Quests: server', () => {
  test('the published file is merged in; a local edit of a quest and of the settings is kept', async ({ page }) => {
    await open(page);
    const base = file([rec('DQ_1'), rec('DQ_2')], settings({ questsPerDay: 2 }));
    await page.evaluate((f) => DailyQuestsDB.load(JSON.stringify(f)), base);
    await page.evaluate((f) => DailyQuestsDB.rebaseTo(f), base);
    await page.evaluate(() => { DailyQuestsDB.getAll()[0].target = 9; });   // a local edit of DQ_1
    await change(page, '#dq-s-resetHourUtc', '4');                          // and of the settings
    const r = await page.evaluate((f) => DailyQuestsDB.mergeFromServer(f),
      file([rec('DQ_1', { target: 7 }), rec('DQ_2', { target: 3 }), rec('DQ_3')], settings({ questsPerDay: 2, resetHourUtc: 1, maxTokens: 200 })));
    expect(r).toMatchObject({ kept: 1, fromServer: 2, settingsKept: true });
    const byId = Object.fromEntries((await all(page)).map((q: any) => [q.id, q]));
    expect(byId.DQ_1.target).toBe(9);   // kept
    expect(byId.DQ_2.target).toBe(3);   // untouched here: the server's
    expect(byId.DQ_3).toBeTruthy();     // new on the server
    expect((await sets(page)).resetHourUtc).toBe(4);   // kept
  });

  test('settings untouched here take the server value', async ({ page }) => {
    await open(page);
    await page.evaluate(() => DailyQuestsDB.mergeFromServer({ version: 1, settings: { resetHourUtc: 2, questsPerDay: 3, maxTokens: 50, chests: [{ tokens: 10, rewardPackId: 'X' }] }, quests: [] }));
    expect(await sets(page)).toEqual({ resetHourUtc: 2, questsPerDay: 3, maxTokens: 50, chests: [{ tokens: 10, rewardPackId: 'X' }] });
  });

  test('Publish Common Data writes daily_quests.json once there is a quest, and a later server change is merged on reload', async ({ page }) => {
    const gh = new FakeGitHub();
    await open(page, gh);
    await page.evaluate((f) => DailyQuestsDB.load(JSON.stringify(f)), file([rec('DQ_1')]));
    await page.evaluate(() => { void GitHubSync.publishCommon(); });
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect.poll(() => gh.putPaths()).toContain('daily_quests.json');
    await quiesceAfterDialog(page);
    expect(gh.json('daily_quests.json')).toMatchObject({ version: 1, settings: { resetHourUtc: 7, questsPerDay: 1, maxTokens: 100 }, quests: [{ id: 'DQ_1', target: 20 }] });
    gh.setJson('daily_quests.json', file([rec('DQ_1', { target: 8 })]));
    await reloadEditor(page);
    await expect.poll(async () => (await all(page))[0]?.target).toBe(8);
  });

  test('with no quest the Publish Common Data dialog does not offer daily_quests.json', async ({ page }) => {
    const gh = new FakeGitHub();
    await open(page, gh);
    await page.evaluate(() => { void GitHubSync.publishCommon(); });
    await expect(page.locator('body')).not.toContainText('daily_quests.json: changed');
  });
});
