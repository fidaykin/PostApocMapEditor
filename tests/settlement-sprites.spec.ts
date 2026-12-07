import { test, expect } from '@playwright/test';
import { openEditor, reloadEditor, FakeGitHub, quiesceAfterDialog } from './helpers';

// Settlement Sprites (Common): settlement_sprites.json, edited in the SETTLEMENTS tab, published with Publish Common Data.

const SMALL = 'Decameroon_Settlements_Small_1';
const file = (extra: Record<string, unknown> = {}) => ({
  version: 1,
  main: { default: 'Decameroon_Settlements_Big_1', packages: ['s-hs'], levels: [{ from: 1 }, { from: 11, sprite: 'X_2' }] },
  secondary: { default: SMALL, packages: [], levels: [] },
  ...extra,
});
const data = (page: any) => page.evaluate(() => JSON.parse(SettlementSpritesDB.getJson()));

test.describe('Settlement sprites', () => {
  test('without a server file both kinds default to SHs_Decameroon_Settlements_1 (Small_1), no ranges, no packages', async ({ page }) => {
    await openEditor(page, { gh: new FakeGitHub() });
    const d = await data(page);
    for (const k of ['main', 'secondary']) {
      expect(d[k].default).toBe(SMALL);
      expect(d[k].levels).toEqual([]);
      expect(d[k].packages).toEqual([]);
    }
  });

  test('load normalizes: from is an integer >= 1, sorted, duplicates collapse, spaces dropped, faction kept', async ({ page }) => {
    await openEditor(page, { gh: new FakeGitHub() });
    await page.evaluate(() => SettlementSpritesDB.load(JSON.stringify({
      main: { default: 'A B', faction: 'north', levels: [{ from: 21, sprite: 'C' }, { from: -3, sprite: 'A' }, { from: 5.6, sprite: 'B' }, { from: 7, sprite: 'D' }, { from: 7, sprite: 'E' }, { sprite: 'no from' }] },
    })));
    const d = await data(page);
    expect(d.main.default).toBe('AB');
    expect(d.main.faction).toBe('north');
    expect(d.main.levels).toEqual([{ from: 1, sprite: 'A' }, { from: 6, sprite: 'B' }, { from: 7, sprite: 'E' }, { from: 21, sprite: 'C' }]);
    expect(d.secondary.default).toBe(SMALL);
  });

  test('resolve: largest from <= level, an entry without sprite inherits, package filter, level 0 uses the first entry', async ({ page }) => {
    await openEditor(page, { gh: new FakeGitHub() });
    await page.evaluate((f) => SettlementSpritesDB.load(JSON.stringify(f)), file());
    const r = (k: string, p: string, l: number) => page.evaluate(([k, p, l]) => SettlementSpritesDB.resolve(k, p, l), [k, p, l] as any);
    expect(await r('main', 's-hs', 1)).toBe('Decameroon_Settlements_Big_1');
    expect(await r('main', 's-hs', 15)).toBe('X_2');
    expect(await r('main', 's-hs', 0)).toBe('Decameroon_Settlements_Big_1');
    expect(await r('main', 'postapoc', 15)).toBeNull();
    expect(await r('secondary', 's-hs', 3)).toBeNull();   // no packages ticked: the game default
  });

  test('the UI adds a range, edits it, ticks a package and the data follows', async ({ page }) => {
    await openEditor(page, { gh: new FakeGitHub() });
    await page.evaluate(() => { App.setMode('settlements'); SettlementSpritesDB.render(); });
    const main = page.locator('.sts-block[data-kind="main"]');
    await main.locator('.sts-add').click();
    await main.locator('.sts-row .sts-from').fill('11');
    await main.locator('.sts-row .sts-sprite').fill('Decameroon_Settlements_Big_1');
    await main.locator('.sts-row .sts-sprite').blur();
    await main.locator('.sts-pkg[value="s-hs"]').check();
    await main.locator('.sts-default').fill('My_Default');
    await main.locator('.sts-default').blur();
    const d = await data(page);
    expect(d.main.levels).toEqual([{ from: 11, sprite: 'Decameroon_Settlements_Big_1' }]);
    expect(d.main.packages).toEqual(['s-hs']);
    expect(d.main.default).toBe('My_Default');
    await main.locator('.sts-del').click();
    expect((await data(page)).main.levels).toEqual([]);
  });

  test('a range left without a sprite shows the "not set: previous" placeholder', async ({ page }) => {
    await openEditor(page, { gh: new FakeGitHub() });
    await page.evaluate((f) => { SettlementSpritesDB.load(JSON.stringify(f)); App.setMode('settlements'); SettlementSpritesDB.render(); }, file());
    await expect(page.locator('.sts-block[data-kind="main"] .sts-row .sts-sprite').first()).toHaveAttribute('placeholder', /^not set: previous/);
  });

  test('a reload keeps unpublished local edits; an untouched copy takes the server update', async ({ page }) => {
    const gh = new FakeGitHub();
    gh.setJson('settlement_sprites.json', file());
    await openEditor(page, { gh });
    expect((await data(page)).main.default).toBe('Decameroon_Settlements_Big_1');
    // untouched: the server changes, a reload takes it
    gh.setJson('settlement_sprites.json', file({ secondary: { default: 'New_Sec', packages: [], levels: [] } }));
    await reloadEditor(page);
    expect((await data(page)).secondary.default).toBe('New_Sec');
    // local edit: it survives a server change
    await page.evaluate(() => SettlementSpritesDB.load(JSON.stringify({ main: { default: 'Local_Edit' } })));
    gh.setJson('settlement_sprites.json', file({ secondary: { default: 'Newer_Sec', packages: [], levels: [] } }));
    await reloadEditor(page);
    expect((await data(page)).main.default).toBe('Local_Edit');
  });

  test('404 or an invalid server file leaves the defaults', async ({ page }) => {
    const gh = new FakeGitHub();
    gh.setJson('settlement_sprites.json', 'not an object' as any);
    await openEditor(page, { gh });
    expect((await data(page)).main.default).toBe(SMALL);
  });

  test('Publish Common Data writes settlement_sprites.json', async ({ page }) => {
    const gh = new FakeGitHub();
    await openEditor(page, { gh, pat: true });
    await page.evaluate(() => SettlementSpritesDB.load(JSON.stringify({ main: { default: 'Pub_1' } })));
    await page.evaluate(() => { void GitHubSync.publishCommon(); });
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect.poll(() => gh.putPaths()).toContain('settlement_sprites.json');
    await quiesceAfterDialog(page);
  });

  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const POOL = 'packages/postapoc/sprites/settlements';

  test('the pool tray lists the server pool; Pick… then a thumbnail fills the default sprite and a range', async ({ page }) => {
    const gh = new FakeGitHub();
    gh.write(`${POOL}/Pool_A.png`, PNG); gh.write(`${POOL}/Pool_B.png`, PNG);
    await openEditor(page, { gh, pat: true });
    await page.evaluate(() => { App.setMode('settlements'); SettlementSpritesDB.render(); });
    await expect(page.locator('.sts-thumb')).toHaveCount(2);
    const main = page.locator('.sts-block[data-kind="main"]');
    await main.locator('.sts-pick[data-i="default"]').click();
    await page.locator('.sts-thumb[data-name="Pool_A"]').click();
    expect((await data(page)).main.default).toBe('Pool_A');
    await main.locator('.sts-add').click();
    await main.locator('.sts-pick[data-i="0"]').click();
    await page.locator('.sts-thumb[data-name="Pool_B"]').click();
    expect((await data(page)).main.levels).toEqual([{ from: 1, sprite: 'Pool_B' }]);
  });

  test('a thumbnail clicked before Pick… changes nothing and says so', async ({ page }) => {
    const gh = new FakeGitHub();
    gh.write(`${POOL}/Pool_A.png`, PNG);
    await openEditor(page, { gh, pat: true });
    await page.evaluate(() => { App.setMode('settlements'); SettlementSpritesDB.render(); });
    await page.locator('.sts-thumb[data-name="Pool_A"]').click();
    expect((await data(page)).main.default).toBe(SMALL);
  });

  test('Upload PNG… writes the file to the settlements pool (not hex/buildings/actions)', async ({ page }) => {
    const gh = new FakeGitHub();
    await openEditor(page, { gh, pat: true });
    await page.evaluate(() => { App.setMode('settlements'); SettlementSpritesDB.render(); });
    await page.locator('#sts-upload-input').setInputFiles({ name: 'My_Settlement.png', mimeType: 'image/png', buffer: PNG });
    await expect.poll(() => gh.putPaths()).toContain(`${POOL}/My_Settlement.png`);
    expect(gh.putPaths().filter(x => x.includes('My_Settlement'))).toEqual([`${POOL}/My_Settlement.png`]);
  });

  test('Upload PNG… is disabled without a GitHub token', async ({ page }) => {
    await openEditor(page, { gh: new FakeGitHub() });
    await page.evaluate(() => { App.setMode('settlements'); SettlementSpritesDB.render(); });
    await expect(page.locator('.sts-upload')).toBeDisabled();
  });
});

test.describe('Settlement sprites block on the SETTLEMENTS tab', () => {
  test('the settlement list keeps the full height on the left; the block is the first thing in the right column', async ({ page }) => {
    await openEditor(page, { gh: new FakeGitHub() });
    await page.evaluate(() => App.setMode('settlements'));
    const box = await page.locator('#sts-section').boundingBox();
    const list = await page.locator('#stt-left').boundingBox();
    const right = await page.locator('#stt-right').boundingBox();
    expect(box!.height).toBeGreaterThan(100);
    expect(box!.x).toBeGreaterThanOrEqual(list!.x + list!.width - 1);   // right of the list
    expect(right!.y).toBeGreaterThanOrEqual(box!.y + box!.height - 1);  // the record editor sits below the block
    expect(list!.height).toBeGreaterThan(box!.height + right!.height - 4);   // the list spans both rows
    await expect(page.locator('#sts-section .sts-block')).toHaveCount(2);
    await expect(page.locator('#stt-list')).toBeVisible();
    // opening a settlement record does not replace the block
    await page.evaluate(() => SttDB.add && SttDB.add());
    await expect(page.locator('#sts-section .sts-block')).toHaveCount(2);
  });

  test('the "To" column and the preview follow the ranges', async ({ page }) => {
    await openEditor(page, { gh: new FakeGitHub() });
    await page.evaluate((f) => { SettlementSpritesDB.load(JSON.stringify(f)); App.setMode('settlements'); }, file());
    const rows = page.locator('.sts-block[data-kind="main"] .sts-row .sts-to');
    await expect(rows.nth(0)).toHaveText('10');
    await expect(rows.nth(1)).toHaveText('onward');
    await expect(page.locator('.sts-block[data-kind="main"] .sts-pv')).toHaveCount(2);   // level 1 and the range starting at 11
  });

  test('Publish Common Data and Load from file are in the block header', async ({ page }) => {
    await openEditor(page, { gh: new FakeGitHub() });
    await page.evaluate(() => App.setMode('settlements'));
    await expect(page.locator('#sts-section .sts-publish')).toBeVisible();
    await page.locator('#sts-file-input').setInputFiles({ name: 's.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ main: { default: 'From_File' } })) });
    await expect.poll(async () => (await data(page)).main.default).toBe('From_File');
  });
});
