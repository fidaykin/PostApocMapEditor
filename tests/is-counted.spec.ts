import { test, expect, Page } from '@playwright/test';
import { openEditor, FakeGitHub, seedBuildings } from './helpers';

// ClickUp 1an60dzz960 (Buildings > Main > Is Counted / Start Counter).
const BLD = { id: 'Counted_1', buildingCategory: 'Standard', spriteName: 'Counted_1' };

async function openBuilding(page: Page, extra: object = {}, others: object[] = []) {
  await page.setViewportSize({ width: 1400, height: 900 });
  const gh = new FakeGitHub();
  await openEditor(page, { gh, pat: true });
  await seedBuildings(page, [{ ...BLD, ...extra }, ...others]);
  await page.evaluate(() => App.setMode('buildings'));
  await select(page, 'Counted_1');
  return gh;
}
async function select(page: Page, id: string) {
  await page.locator('#bld-list .hexdb-list-row', { hasText: new RegExp(`^${id}$`) }).click();
  const body = page.locator('.hexdb-section-body[data-sec="main"]');
  if (!(await body.isVisible())) await page.locator('.hexdb-section-hdr[data-sec="main"]').click();
}
const rec = (page: Page, id = 'Counted_1') => page.evaluate(i => (BldDB.getAll() as any[]).find(b => b.id === i), id);
const box = (page: Page) => page.locator('#bld-f-isCounted');
const counter = (page: Page) => page.locator('#bld-f-startCounter');
const warn = (page: Page) => page.locator('#bld-isCounted-warn');
async function enter(page: Page, value: string) {
  await counter(page).fill(value);
  await counter(page).press('Tab');
}

test.describe('Buildings: Is Counted / Start Counter', () => {
  test('defaults', async ({ page }) => {
    await openBuilding(page);
    await expect(box(page)).not.toBeChecked();
    await expect(box(page)).toBeEnabled();
    await expect(counter(page)).toBeDisabled();
    await expect(counter(page)).toHaveValue('Infinity');
    expect(await rec(page)).toMatchObject({ isCounted: false, startCounter: 0 });
    await page.evaluate(() => BldDB.add());
    const added = await page.evaluate(() => { const a = BldDB.getAll() as any[]; return a[a.length - 1]; });
    expect(added.isCounted).toBe(false);
    expect(added.startCounter).toBe(0);
  });

  test('counted accepts integers >= 0', async ({ page }) => {
    await openBuilding(page);
    await box(page).check();
    await expect(counter(page)).toBeEnabled();
    await expect(counter(page)).toHaveValue('0');
    expect((await rec(page)).isCounted).toBe(true);
    for (const [typed, clean] of [['007', 7], ['-3', 0], ['12', 12], ['', 0], ['2000000', 1000000]] as const) {
      await enter(page, typed);
      await expect(counter(page)).toHaveValue(String(clean));
      expect((await rec(page)).startCounter).toBe(clean);
    }
    await counter(page).fill('4');
    await counter(page).press('.');
    await counter(page).press('-');
    await expect(counter(page)).toHaveValue('4');
  });

  test('unchecking keeps the value', async ({ page }) => {
    await openBuilding(page, { isCounted: true, startCounter: 5 });
    await expect(counter(page)).toHaveValue('5');
    await box(page).uncheck();
    await expect(counter(page)).toBeDisabled();
    await expect(counter(page)).toHaveValue('Infinity');
    await page.locator('#bld-f-filter').fill('FilterOther');
    expect(await rec(page)).toMatchObject({ isCounted: false, startCounter: 5 });
    await box(page).check();
    await expect(counter(page)).toHaveValue('5');
    expect(await rec(page)).toMatchObject({ isCounted: true, startCounter: 5 });
  });

  for (const [name, extra, reason] of [
    ['road', { isRoad: true }, /roads and bridges/],
    ['bridge', { buildingCategory: 'Bridge' }, /roads and bridges/],
    ['skin', { skinSlot: 'X' }, /Skin Slot/],
  ] as const) {
    test(`disabled for ${name} records`, async ({ page }) => {
      await openBuilding(page, { ...extra, isCounted: true, startCounter: 5 },
        [{ id: 'Maker_1', canProduce: ['Counted_1'] }]);
      await expect(box(page)).toBeDisabled();
      await expect(box(page)).not.toBeChecked();
      await expect(counter(page)).toBeDisabled();
      await expect(counter(page)).toHaveValue('Infinity');
      await expect(box(page)).toHaveAttribute('title', reason);
      await expect(counter(page)).toHaveAttribute('title', reason);
      await expect(warn(page)).toHaveCount(0);
      await page.locator('#bld-f-filter').fill('FilterOther');
      expect(await rec(page)).toMatchObject({ filter: 'FilterOther', isCounted: true, startCounter: 5 });
    });
  }

  test('Is Road and Skin Slot lock and unlock the fields at once', async ({ page }) => {
    await openBuilding(page, { isCounted: true, startCounter: 5 });
    await page.locator('#bld-f-isRoad').check();
    await expect(box(page)).toBeDisabled();
    await page.locator('#bld-f-isRoad').uncheck();
    await expect(box(page)).toBeChecked();
    await expect(counter(page)).toHaveValue('5');
    await page.locator('#bld-f-skinSlot').fill('Farm_1');
    await page.locator('#bld-f-skinSlot').press('Tab');
    await expect(box(page)).toBeDisabled();
    await page.locator('#bld-f-skinSlot').fill('');
    await page.locator('#bld-f-skinSlot').press('Tab');
    await expect(counter(page)).toHaveValue('5');
    expect(await rec(page)).toMatchObject({ isCounted: true, startCounter: 5 });
  });

  test('warns when produced', async ({ page }) => {
    await openBuilding(page, {}, [
      { id: 'Maker_1', canProduce: ['Counted_1'] },
      { id: 'Spawner_1', spawnsSatellites: [{ buildingId: 'Sat_1', radius: 2, maxCount: 1 }] },
      { id: 'Sat_1' },
      { id: 'Plain_1', isCounted: true },
    ]);
    await expect(warn(page)).toHaveCount(0);           // produced, but not counted
    await box(page).check();
    await expect(warn(page)).toBeVisible();            // in canProduce
    await select(page, 'Sat_1');
    await box(page).check();
    await expect(warn(page)).toBeVisible();            // in spawnsSatellites
    await box(page).uncheck();
    await expect(warn(page)).toHaveCount(0);
    await select(page, 'Plain_1');
    await expect(box(page)).toBeChecked();
    await expect(warn(page)).toHaveCount(0);           // counted, but nobody makes it
  });

  test('export keeps the fields', async ({ page }) => {
    const gh = await openBuilding(page, { isCounted: true, startCounter: 5 });
    await page.evaluate(() => GitHubSync.publishBuildingsDb({ skipManifest: true }));
    const published = gh.json('packages/postapoc/building_database.json');
    const out = published.buildings.find((b: any) => b.id === 'Counted_1');
    expect(out).toMatchObject({ isCounted: true, startCounter: 5 });
    await page.evaluate(json => BldDB.load(json), JSON.stringify(published));
    expect(await rec(page)).toMatchObject({ isCounted: true, startCounter: 5 });
    // copy / paste
    await select(page, 'Counted_1');
    await page.evaluate(() => { BldDB.copy(); BldDB.paste(); });
    const pasted = await page.evaluate(() => { const a = BldDB.getAll() as any[]; return a[a.length - 1]; });
    expect(pasted).toMatchObject({ isCounted: true, startCounter: 5 });
  });
});

// The locked field is never re-read from the form, and the game's JsonUtility fails a whole package's building apply on a
// non-number: whatever an imported file holds is cleaned on the way in.
test.describe('Buildings: imported Is Counted values are cleaned', () => {
  const CASES = [
    ['Str', '5', 5], ['Null', null, 0], ['Neg', -3, 0], ['Frac', 2.7, 2], ['Big', 2000000, 1000000],
    ['Text', 'abc', 0], ['Missing', undefined, 0],
  ] as const;
  const FLAGS = [['T', true, true], ['STrue', 'true', true], ['One', 1, true], ['SFalse', 'false', false],
    ['Zero', 0, false], ['N', null, false], ['None', undefined, false]] as const;
  const json = JSON.stringify({ buildings: [
    ...CASES.map(([id, startCounter]) => ({ id, spriteName: id, startCounter })),
    ...FLAGS.map(([id, isCounted]) => ({ id: `Flag_${id}`, spriteName: id, isCounted })),
  ] });
  const pick = (list: any[]) => ({
    counters: CASES.map(([id]) => list.find(b => b.id === id).startCounter),
    flags: FLAGS.map(([id]) => list.find(b => b.id === `Flag_${id}`).isCounted),
  });
  const CLEAN = { counters: CASES.map(c => c[2]), flags: FLAGS.map(f => f[2]) };

  test('load', async ({ page }) => {
    await openEditor(page, { gh: new FakeGitHub() });
    await page.evaluate(j => BldDB.load(j), json);
    expect(pick(await page.evaluate(() => BldDB.getAll() as any[]))).toEqual(CLEAN);
  });

  test('added entries and the restored autosave', async ({ page }) => {
    await openEditor(page, { gh: new FakeGitHub() });
    await page.evaluate(() => (window as any).__startupSyncDone);
    await page.evaluate(j => BldDB.addEntries(JSON.parse(j).buildings), json);
    expect(pick(await page.evaluate(() => BldDB.getAll() as any[]))).toEqual(CLEAN);
    await page.evaluate(j => localStorage.setItem('blddb_autosave', j), json);
    await page.reload();
    await page.waitForFunction(() => (window as any).BldDB?.getAll().some((b: any) => b.id === 'Str'));
    expect(pick(await page.evaluate(() => BldDB.getAll() as any[]))).toEqual(CLEAN);
  });

  test('a locked road record publishes a number', async ({ page }) => {
    const gh = await openBuilding(page);
    await page.evaluate(() => BldDB.load(JSON.stringify({ buildings: [
      { id: 'Counted_1', spriteName: 'Counted_1', buildingCategory: 'Standard', isRoad: true, isCounted: 'true', startCounter: '5' },
    ] })));
    await select(page, 'Counted_1');
    await expect(counter(page)).toBeDisabled();
    await page.locator('#bld-f-filter').fill('FilterOther');
    await page.evaluate(() => GitHubSync.publishBuildingsDb({ skipManifest: true }));
    const out = gh.json('packages/postapoc/building_database.json').buildings.find((b: any) => b.id === 'Counted_1');
    expect(out.startCounter).toBe(5);
    expect(out.isCounted).toBe(true);
  });
});

// A merge base stored before these fields existed must not make untouched records look locally edited.
test.describe('Buildings: a sync base saved without Is Counted', () => {
  /** Local = the migrated records; base = the same records as an older editor stored them (no new fields). */
  async function setupOldBase(page: Page) {
    await openEditor(page, { gh: new FakeGitHub() });
    await page.evaluate(() => (window as any).__startupSyncDone);
    await page.evaluate(() => {
      const recs = BldDB.migrateCopy(['Old_A', 'Old_B', 'Old_C'].map(id => ({ id, package: 'oldpkg', spriteName: id, baseCostTaps: 1 }))) as any[];
      BldDB.addEntries(recs);
      SyncMerge.saveBase('bld', 'oldpkg', recs.map(({ isCounted, startCounter, ...old }: any) => old));
    });
  }
  /** The published file, still without the new fields; Old_A was changed by someone else. */
  const server = (page: Page) => page.evaluate(() => ({
    buildings: (SyncMerge.loadBase('bld') as any).oldpkg.map((b: any) => (b.id === 'Old_A' ? { ...b, baseCostTaps: 7 } : b)),
  }));
  const storedBase = (page: Page) => page.evaluate(() => (SyncMerge.loadBase('bld') as any).oldpkg);

  test('serverChangesSince lists only what the server changed', async ({ page }) => {
    await setupOldBase(page);
    const data = await server(page);
    const before = await storedBase(page);
    expect(await page.evaluate(d => BldDB.serverChangesSince('oldpkg', d), data)).toEqual({ known: true, ids: ['Old_A'] });
    expect(await storedBase(page)).toEqual(before);
  });

  test('merge takes the server version of an untouched record and keeps real local edits', async ({ page }) => {
    await setupOldBase(page);
    const data = await server(page);
    // Old_C: counting switched on locally and not published yet.
    await page.evaluate(() => { (BldDB.getAll() as any[]).find(b => b.id === 'Old_C').isCounted = true; });
    data.buildings.find((b: any) => b.id === 'Old_C').baseCostTaps = 9;
    const r = await page.evaluate(d => BldDB.mergeFromServer('oldpkg', d), data);
    expect(r.conflicts).toEqual(['oldpkg::Old_C']);
    expect(await rec(page, 'Old_A')).toMatchObject({ baseCostTaps: 7, isCounted: false, startCounter: 0 });
    expect(await rec(page, 'Old_C')).toMatchObject({ baseCostTaps: 1, isCounted: true });
  });

  test('of two local copies the edited one stays', async ({ page }) => {
    await setupOldBase(page);
    await page.evaluate(() => {
      const list = BldDB.snapshotEntries() as any[];
      const untouched = list.find(b => b.id === 'Old_B');
      BldDB.restoreEntries([{ ...untouched, baseCostTaps: 5 }, ...list]);
    });
    expect(await page.evaluate(() => (BldDB.getAll() as any[]).filter(b => b.id === 'Old_B').map(b => b.baseCostTaps))).toEqual([5]);
  });
});
