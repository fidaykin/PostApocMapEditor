import { test, expect, Page } from '@playwright/test';
import { openEditor, FakeGitHub, seedHexes, OpenOptions } from './helpers';

// The base tile id is Plain_1. Older editors filled Hex DB destroyTransformTo / incomeTransformTo with 'Plains_1', which
// is not a tile id, and that value is in the published base and package databases.
const HEX = (id: string, extra: object = {}) =>
  ({ id, type: 'Plains', biome: 'Summer', filterCategory: 'FilterTerrain', spriteName: id, terrainTypeId: -1, ...extra });
const OLD = { destroyTransformTo: 'Plains_1', incomeTransformTo: 'Plains_1' };
const FIXED = { destroyTransformTo: 'Plain_1', incomeTransformTo: 'Plain_1' };

async function boot(page: Page, opts: OpenOptions = {}) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openEditor(page, { gh: new FakeGitHub(), ...opts });
  await page.evaluate(() => (window as any).__startupSyncDone);
}
const get = (page: Page, id: string, pkg = 'postapoc') => page.evaluate(([i, p]) =>
  (HexDB.getAll() as any[]).find(h => h.id === i && (h.package || 'postapoc') === p), [id, pkg]);
const withOld = (page: Page) => page.evaluate(() => (HexDB.getAll() as any[])
  .filter(h => h.destroyTransformTo === 'Plains_1' || h.incomeTransformTo === 'Plains_1').map(h => h.id));

test.describe('Hex DB: the default transform target is Plain_1', () => {
  test('a new record has Plain_1', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => { HexDB.add(); });
    const h = await page.evaluate(() => { const a = HexDB.getAll() as any[]; return a[a.length - 1]; });
    expect(h).toMatchObject(FIXED);
  });

  const RECORDS = [
    HEX('Plain_1'), HEX('Fix_Base_1', OLD), HEX('Fix_Empty_1', { destroyTransformTo: '', incomeTransformTo: '' }),
    HEX('Fix_Missing_1'), HEX('Fix_Other_1', { destroyTransformTo: 'Rubble_1', incomeTransformTo: 'Rubble_2' }),
    HEX('Fixpkg_Plain_1', { ...OLD, package: 'fixpkg' }),
  ];
  const LOADERS: [string, (page: Page) => Promise<unknown>][] = [
    ['loadFromObject', page => page.evaluate(h => HexDB.loadFromObject({ version: 1, hexes: h }), RECORDS)],
    ['Load DB (file text)', page => page.evaluate(t => HexDB.load(t), JSON.stringify({ version: 1, hexes: RECORDS }))],
    ['addEntries (import)', page => seedHexes(page, RECORDS)],
    ['server merge', page => page.evaluate(h => {
      HexDB.removeByPackage('postapoc'); SyncMerge.clearBase('hex');
      HexDB.mergeFromServer('postapoc', { hexes: h.filter((x: any) => !x.package) });
      HexDB.mergeFromServer('fixpkg', { hexes: h.filter((x: any) => x.package) });
    }, RECORDS)],
  ];
  for (const [name, load] of LOADERS) {
    test(`${name}: Plains_1 and empty values become Plain_1, other targets stay`, async ({ page }) => {
      await boot(page);
      await load(page);
      expect(await get(page, 'Fix_Base_1')).toMatchObject(FIXED);
      expect(await get(page, 'Fix_Empty_1')).toMatchObject(FIXED);
      expect(await get(page, 'Fix_Missing_1')).toMatchObject(FIXED);
      expect(await get(page, 'Fix_Other_1')).toMatchObject({ destroyTransformTo: 'Rubble_1', incomeTransformTo: 'Rubble_2' });
      // a package record points at the base tile, not at a prefixed one
      expect(await get(page, 'Fixpkg_Plain_1', 'fixpkg')).toMatchObject(FIXED);
    });
  }

  test('the autosaved session and tiles added from the bundled file are corrected at startup', async ({ page }) => {
    // The bundled hex_database.json of the checkout (and the fake server's copy of it) still carries Plains_1.
    const saved = { version: 1, dbVersion: 5, common: { goldPerTap: 10 }, hexes: [HEX('Plain_1'), HEX('Fix_Base_1', OLD)] };
    await boot(page, { storage: { hexdb_autosave: JSON.stringify(saved) } });
    await expect.poll(() => page.evaluate(() => HexDB.getAll().length)).toBeGreaterThan(2);
    expect(await get(page, 'Fix_Base_1')).toMatchObject(FIXED);
    expect(await withOld(page)).toEqual([]);
  });

  test('a database that really has a hex id Plains_1 keeps the value', async ({ page }) => {
    await boot(page);
    await page.evaluate(h => HexDB.loadFromObject({ version: 1, hexes: h }),
      [HEX('Plain_1'), HEX('Plains_1'), HEX('Fix_Base_1', OLD), HEX('Fix_Empty_1')]);
    expect(await get(page, 'Fix_Base_1')).toMatchObject(OLD);
    expect(await get(page, 'Fix_Empty_1')).toMatchObject(FIXED);
    // the tile is in the local base list: a package file referring to it is left alone too
    await page.evaluate(h => HexDB.mergeFromServer('fixpkg', { hexes: h }), [HEX('Fixpkg_A_1', OLD)]);
    expect(await get(page, 'Fixpkg_A_1', 'fixpkg')).toMatchObject(OLD);
    await seedHexes(page, [HEX('Fix_Added_1', OLD)]);
    expect(await get(page, 'Fix_Added_1')).toMatchObject(OLD);
  });

  test('Destroy > Transform to of an untouched record is not flagged', async ({ page }) => {
    await boot(page);
    await page.evaluate(h => HexDB.loadFromObject({ version: 1, hexes: h }),
      [HEX('Plain_1'), HEX('Fix_Base_1', { ...OLD, canDestroy: true })]);
    await page.evaluate(() => App.setMode('hexdb'));
    await page.locator('#hexdb-list .hexdb-list-row', { hasText: 'Fix_Base_1' }).click();
    const f = page.locator('#hexdb-destroyTransformTo');
    if (!(await f.isVisible())) await page.locator('.hexdb-section-hdr[data-key="destroy"]').click();
    await expect(f).toHaveValue('Plain_1');
    await expect(f).not.toHaveClass(/idfield-invalid/);
  });
});

// The stored merge base of an older editor holds 'Plains_1'; local and server records are corrected on load. The base must be
// compared through the same correction, or untouched tiles look locally edited and server edits lose.
test.describe('Hex DB: a sync base saved with Plains_1', () => {
  async function setupOldBase(page: Page) {
    await boot(page);
    await page.evaluate(() => {
      const recs = HexDB.migrateCopy(['Old_A', 'Old_B', 'Old_C'].map(id => ({
        id, package: 'oldpkg', type: 'Plains', biome: 'Summer', spriteName: id, baseCostTaps: 1,
      }))) as any[];
      HexDB.addEntries(recs);
      SyncMerge.saveBase('hex', 'oldpkg', recs.map(r => ({ ...r, destroyTransformTo: 'Plains_1', incomeTransformTo: 'Plains_1' })));
    });
  }
  /** The published file, still with Plains_1; Old_A was changed by someone else. */
  const server = (page: Page) => page.evaluate(() => ({
    hexes: (SyncMerge.loadBase('hex') as any).oldpkg.map((h: any) => (h.id === 'Old_A' ? { ...h, baseCostTaps: 7 } : h)),
  }));
  const storedBase = (page: Page) => page.evaluate(() => (SyncMerge.loadBase('hex') as any).oldpkg);

  test('serverChangesSince lists only what the server changed', async ({ page }) => {
    await setupOldBase(page);
    const data = await server(page);
    const before = await storedBase(page);
    expect(await page.evaluate(d => HexDB.serverChangesSince('oldpkg', d), data)).toEqual({ known: true, ids: ['Old_A'] });
    expect(await storedBase(page)).toEqual(before);
  });

  test('merge takes the server version of an untouched record and keeps real local edits', async ({ page }) => {
    await setupOldBase(page);
    const data = await server(page);
    await page.evaluate(() => { (HexDB.getAll() as any[]).find(h => h.id === 'Old_C').incomeTransformTo = 'Rubble_1'; });
    data.hexes.find((h: any) => h.id === 'Old_C').baseCostTaps = 9;
    const r = await page.evaluate(d => HexDB.mergeFromServer('oldpkg', d), data);
    expect(r.conflicts).toEqual(['oldpkg::Old_C']);
    expect(await get(page, 'Old_A', 'oldpkg')).toMatchObject({ baseCostTaps: 7, ...FIXED });
    expect(await get(page, 'Old_C', 'oldpkg')).toMatchObject({ baseCostTaps: 1, incomeTransformTo: 'Rubble_1' });
  });

  test('of two local copies the edited one stays', async ({ page }) => {
    await setupOldBase(page);
    await page.evaluate(() => {
      const list = HexDB.snapshotEntries() as any[];
      const untouched = list.find(h => h.id === 'Old_B');
      // the edited copy comes first: without the corrected base both copies look edited and the last (untouched) one wins
      HexDB.restoreEntries([{ ...untouched, baseCostTaps: 5 }, ...list]);
      HexDB.addEntries([{ id: 'Old_Z', package: 'oldpkg', type: 'Plains' }]);   // runs the duplicate merge
    });
    expect(await page.evaluate(() => (HexDB.getAll() as any[]).filter(h => h.id === 'Old_B').map(h => h.baseCostTaps))).toEqual([5]);
  });
});

// Buildings carry the same wrong id (copied from hexes by Migrate to Building).
const BLD = (id: string, extra: object = {}) => ({ id, type: 'Ground Building', buildingCategory: 'Standard', spriteName: id, baseCostTaps: 1, ...extra });
const getB = (page: Page, id: string, pkg = 'postapoc') => page.evaluate(([i, p]) =>
  (BldDB.getAll() as any[]).find(b => b.id === i && (b.package || 'postapoc') === p), [id, pkg]);

test.describe('Buildings DB: Plains_1 transform targets become Plain_1', () => {
  const RECORDS = [
    BLD('Bfix_Direct_1', { ...OLD, destroyTransformToMode: 'Direct', incomeTransformToMode: 'HexID' }),
    BLD('Bfix_Parents_1', { ...OLD, destroyTransformToMode: 'Parents', incomeTransformToMode: 'Parents' }),
    BLD('Bfix_Empty_1', { destroyTransformTo: '', incomeTransformTo: '' }),
    BLD('Bfix_Other_1', { destroyTransformTo: 'Rubble_1', incomeTransformTo: 'Rubble_2' }),
    BLD('Bfixpkg_A_1', { ...OLD, package: 'fixpkg' }),
  ];
  const LOADERS: [string, (page: Page) => Promise<unknown>][] = [
    ['Load DB (file text)', page => page.evaluate(t => BldDB.load(t), JSON.stringify({ version: 1, buildings: RECORDS }))],
    ['addEntries (import)', page => page.evaluate(b => { BldDB.addEntries(b); }, RECORDS)],
    ['server merge', page => page.evaluate(b => {
      BldDB.removeByPackage('postapoc'); SyncMerge.clearBase('bld');
      BldDB.mergeFromServer('postapoc', { buildings: b.filter((x: any) => !x.package) });
      BldDB.mergeFromServer('fixpkg', { buildings: b.filter((x: any) => x.package) });
    }, RECORDS)],
  ];
  for (const [name, load] of LOADERS) {
    test(`${name}: only the Plains_1 values change, modes stay`, async ({ page }) => {
      await boot(page);
      await load(page);
      expect(await getB(page, 'Bfix_Direct_1')).toMatchObject({ ...FIXED, destroyTransformToMode: 'Direct', incomeTransformToMode: 'HexID' });
      expect(await getB(page, 'Bfix_Parents_1')).toMatchObject({ ...FIXED, destroyTransformToMode: 'Parents', incomeTransformToMode: 'Parents' });
      expect(await getB(page, 'Bfix_Empty_1')).toMatchObject({ destroyTransformTo: '', incomeTransformTo: '', destroyTransformToMode: 'Parents' });
      expect(await getB(page, 'Bfix_Other_1')).toMatchObject({ destroyTransformTo: 'Rubble_1', incomeTransformTo: 'Rubble_2' });
      expect(await getB(page, 'Bfixpkg_A_1', 'fixpkg')).toMatchObject(FIXED);
    });
  }

  test('the autosaved session and the startup sync are corrected', async ({ page }) => {
    // The fake server serves the checkout's building_database.json, which still carries Plains_1.
    const saved = { version: 1, buildings: [BLD('Bfix_Direct_1', OLD)] };
    await boot(page, { storage: { blddb_autosave: JSON.stringify(saved) } });
    expect(await getB(page, 'Bfix_Direct_1')).toMatchObject(FIXED);
    expect(await page.evaluate(() => BldDB.getAll().length)).toBeGreaterThan(1);
    expect(await page.evaluate(() => (BldDB.getAll() as any[])
      .filter(b => b.destroyTransformTo === 'Plains_1' || b.incomeTransformTo === 'Plains_1').map(b => b.id))).toEqual([]);
  });

  test('a Hex DB that really has a tile Plains_1 keeps the value', async ({ page }) => {
    await boot(page);
    await seedHexes(page, [HEX('Plains_1')]);
    await page.evaluate(b => { BldDB.addEntries(b); }, [BLD('Bfix_Direct_1', OLD)]);
    expect(await getB(page, 'Bfix_Direct_1')).toMatchObject(OLD);
    await page.evaluate(b => BldDB.mergeFromServer('fixpkg', { buildings: b }), [BLD('Bfixpkg_A_1', OLD)]);
    expect(await getB(page, 'Bfixpkg_A_1', 'fixpkg')).toMatchObject(OLD);
  });
});

test.describe('Buildings DB: a sync base saved with Plains_1', () => {
  async function setupOldBase(page: Page) {
    await boot(page);
    await page.evaluate(() => {
      const recs = BldDB.migrateCopy(['Old_A', 'Old_B', 'Old_C'].map(id => ({ id, package: 'oldpkg', spriteName: id, baseCostTaps: 1 }))) as any[];
      const old = recs.map(r => ({ ...r, destroyTransformTo: 'Plains_1', incomeTransformTo: 'Plains_1' }));
      BldDB.addEntries(old);
      SyncMerge.saveBase('bld', 'oldpkg', old);
    });
  }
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
    await page.evaluate(() => { (BldDB.getAll() as any[]).find(b => b.id === 'Old_C').incomeTransformTo = 'Rubble_1'; });
    data.buildings.find((b: any) => b.id === 'Old_C').baseCostTaps = 9;
    const r = await page.evaluate(d => BldDB.mergeFromServer('oldpkg', d), data);
    expect(r.conflicts).toEqual(['oldpkg::Old_C']);
    expect(await getB(page, 'Old_A', 'oldpkg')).toMatchObject({ baseCostTaps: 7, ...FIXED });
    expect(await getB(page, 'Old_C', 'oldpkg')).toMatchObject({ baseCostTaps: 1, incomeTransformTo: 'Rubble_1' });
  });

  test('of two local copies the edited one stays', async ({ page }) => {
    await setupOldBase(page);
    await page.evaluate(() => {
      const list = BldDB.snapshotEntries() as any[];
      const untouched = { ...list.find(b => b.id === 'Old_B'), destroyTransformTo: 'Plain_1', incomeTransformTo: 'Plain_1' };
      const rest = list.filter(b => b.id !== 'Old_B');
      // the edited copy comes first: against a raw base both copies look edited and the last (untouched) one wins
      BldDB.restoreEntries([{ ...untouched, baseCostTaps: 5 }, untouched, ...rest]);
    });
    expect(await page.evaluate(() => (BldDB.getAll() as any[]).filter(b => b.id === 'Old_B').map(b => b.baseCostTaps))).toEqual([5]);
  });
});
