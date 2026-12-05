import { test, expect, Page } from '@playwright/test';
import { FakeGitHub, openEditor, packageZip, hexRec, bldRec, seedServerPackage, seedSprites, dataUrl, TINY_PNG, waitForLastWrite } from './helpers';
import { seedRoadsWorld } from './roads-fixtures';

// Roads V1 rollout, downgrade guard: no hex write may lower the published "roads level" (0 off: no lists, 1 stage: a
// record has allowedRoads, 2 active: roadsSchema >= 1). Everything runs against FakeGitHub.
const MODES = ['off', 'stage', 'active'] as const;
const NAMES = ['Off', 'Stage', 'Active'];
const ROOT_HEX = 'hex_database.json', BASE_HEX = 'packages/postapoc/hex_database.json';
const setMode = (page: Page, m: string) => page.evaluate((m) => localStorage.setItem('roadsWriteMode', m), m);
const pullFirst = (pkg: string) =>
  `Pull from server on the PACKAGES tab for "${pkg}" first (it replaces this browser's local records of that package)`;
const BACKFILL_ONLY = 'Backfill roads is only for records the server has no list for.';
const refusal = (pkg: string, server: number, mine: number) =>
  `Roads data: "${pkg}" on the server is ${NAMES[server]}, this publish would write ${NAMES[mine]}. Nothing was published. ` +
  `Use ${pullFirst(pkg)}, then switch "Roads data" to ${NAMES[server]} in HEX DB. ${BACKFILL_ONLY}`;
/** For a file written as it is (ZIP import, Content Manager upload): switching the browser's mode does not change it. */
const fileRefusal = (pkg: string, server: number, file: number) =>
  `Roads data: "${pkg}" on the server is ${NAMES[server]}, this file is ${NAMES[file]}. Nothing was published. ` +
  `The file has to be exported again with "Roads data" set to ${NAMES[server]} (HEX DB). ` +
  `Before that export, use ${pullFirst(pkg)}. ${BACKFILL_ONLY}`;

const levelFile = (pkg: string, level: number) => ({
  version: 1, ...(level === 2 ? { roadsSchema: 1 } : {}), package: pkg,
  hexes: [{ id: 'Srv_1', type: 'Plains', spriteName: 'Srv_1', ...(level ? { allowedRoads: [] as string[] } : {}) }],
});
const setBaseLevels = (gh: FakeGitHub, root: number, pkg: number) => {
  gh.setJson(ROOT_HEX, levelFile('postapoc', root));
  gh.setJson(BASE_HEX, levelFile('postapoc', pkg));
};
/** Every base record gets a list, so the validation gate passes in stage/active. */
const backfillBase = (page: Page) => page.evaluate(() => {
  for (const h of HexDB.getAll()) if (!h.package || h.package === 'postapoc') HexDB.setAllowedRoads(h, h.type === 'Rivers' ? ['bridge'] : h.type === 'Plains' ? ['road'] : []);
});
const publishBase = (page: Page) => page.evaluate(() => GitHubSync.publishHexDbOnly({ skipManifest: true }));
const writes = (gh: FakeGitHub) => gh.writeLog.length;

test.describe('RoadPerms levels', () => {
  test('fileLevel: no lists 0, any list 1 (also an empty one), roadsSchema 2; modeLevel and the names', async ({ page }) => {
    await openEditor(page, {});
    const r = await page.evaluate(() => ({
      files: [{}, { hexes: [{}] }, { hexes: [{}, { allowedRoads: [] }] }, { roadsSchema: 1 }, { roadsSchema: 1, hexes: [{ allowedRoads: [] }] }, { roadsSchema: 0, hexes: [{}] }].map(f => RoadPerms.fileLevel(f)),
      modes: ['off', 'stage', 'active'].map(m => RoadPerms.modeLevel(m)),
      names: RoadPerms.LEVEL_NAMES,
    }));
    expect(r.files).toEqual([0, 0, 1, 2, 2, 0]);
    expect(r.modes).toEqual([0, 1, 2]);
    expect(r.names).toEqual(NAMES);
  });
});

test.describe('downgrade guard: Publish HexDB', () => {
  test('every mode against every server level: refused with zero writes exactly when the mode is lower', async ({ page }) => {
    test.setTimeout(120_000);
    const { gh } = await seedRoadsWorld(page);
    await backfillBase(page);
    for (let server = 0; server < 3; server++) for (let mine = 0; mine < 3; mine++) {
      setBaseLevels(gh, server, server);
      await setMode(page, MODES[mine]);
      const before = writes(gh);
      const ok = await publishBase(page);
      const label = `server ${NAMES[server]}, mode ${NAMES[mine]}`;
      expect(ok, label).toBe(mine >= server);
      expect(writes(gh) - before, label).toBe(mine >= server ? 2 : 0);
      if (mine < server) await expect(page.locator('#toast-container')).toContainText(refusal('postapoc', server, mine));
    }
  });

  for (const [where, root, pkg] of [['only the root file', 2, 0], ['only packages/postapoc', 0, 2]] as const) {
    test(`the higher level counts when it is in ${where}`, async ({ page }) => {
      const { gh } = await seedRoadsWorld(page);
      setBaseLevels(gh, root, pkg);
      expect(await page.evaluate(() => GitHubSync.serverRoadsLevel('postapoc'))).toBe(2);
      expect(await publishBase(page)).toBe(false);
      expect(gh.puts.length).toBe(0);
      await expect(page.locator('#toast-container')).toContainText(refusal('postapoc', 2, 0));
    });
  }

  test('nothing published (404) is allowed and reported as null', async ({ page }) => {
    const { gh } = await seedRoadsWorld(page);
    gh.remove(ROOT_HEX); gh.remove(BASE_HEX);
    expect(await page.evaluate(() => GitHubSync.serverRoadsLevel('postapoc'))).toBeNull();
    expect(await publishBase(page)).toBe(true);
    expect(gh.putPaths()).toEqual([BASE_HEX, ROOT_HEX]);
  });

  for (const path of [ROOT_HEX, BASE_HEX]) {
    for (const [how, breakIt] of [
      ['HTTP 500', (gh: FakeGitHub) => { gh.failGet = p => p === path; }],
      ['not JSON', (gh: FakeGitHub) => { gh.write(path, '{ not json'); }],
      ['not a hex database', (gh: FakeGitHub) => { gh.write(path, '[]'); }],
    ] as const) {
      test(`${path} unreadable (${how}): nothing is written, the message names the file`, async ({ page }) => {
        const { gh } = await seedRoadsWorld(page);
        await backfillBase(page);
        await setMode(page, 'active');
        breakIt(gh);
        expect(await publishBase(page)).toBe(false);
        expect(gh.puts.length).toBe(0);
        await expect(page.locator('#toast-container')).toContainText(`Roads data: could not check ${path} on the server`);
        await expect(page.locator('#toast-container')).toContainText('Nothing was published.');
      });
    }
  }
});

async function packageWorld(page: Page) {
  const gh = new FakeGitHub();
  gh.setRegistry([{ id: 'pp', name: 'PP', version: '1.0.0' }]);
  gh.setJson('packages/pp/package.json', { id: 'pp', name: 'PP', version: '1.2.3', description: 'd', preview: 'p.png', isDefault: false });
  await openEditor(page, { gh, pat: true });
  await page.waitForFunction(() => !!Packages.getEntry('pp') && (window as any).__startupSyncDone);
  await page.evaluate(() => HexDB.addEntries([{ id: 'Pp_Hex_1', package: 'pp', type: 'Plains', allowedRoads: [] }]));
  return gh;
}
const PP_HEX = 'packages/pp/hex_database.json';
const publishPp = (page: Page) => page.evaluate(() => Packages.publishPackage('pp'));

test.describe('downgrade guard: Publish Package', () => {
  test('off against an active server is refused with zero writes; active against active goes through', async ({ page }) => {
    const gh = await packageWorld(page);
    gh.setJson(PP_HEX, levelFile('pp', 2));
    const r = await publishPp(page);
    expect(r).toEqual({ ok: false, error: refusal('pp', 2, 0) });
    expect(writes(gh)).toBe(0);
    await setMode(page, 'active');
    expect((await publishPp(page)).ok).toBe(true);
    expect(gh.json(PP_HEX).roadsSchema).toBe(1);
  });

  test('first publish (404) is allowed in off', async ({ page }) => {
    const gh = await packageWorld(page);
    expect(await page.evaluate(() => GitHubSync.serverRoadsLevel('pp'))).toBeNull();
    expect((await publishPp(page)).ok).toBe(true);
    expect(gh.putPaths()).toContain(PP_HEX);
  });

  for (const [how, breakIt] of [
    ['HTTP 500', (gh: FakeGitHub) => { gh.setJson(PP_HEX, levelFile('pp', 0)); gh.failGet = p => p === PP_HEX; }],
    ['not JSON', (gh: FakeGitHub) => { gh.write(PP_HEX, 'oops'); }],
  ] as const) {
    test(`an unreadable server file (${how}) refuses the publish and names it`, async ({ page }) => {
      const gh = await packageWorld(page);
      breakIt(gh);
      const r = await publishPp(page);
      expect(r.ok).toBe(false);
      expect(r.error).toContain(`Roads data: could not check ${PP_HEX} on the server`);
      expect(writes(gh)).toBe(0);
    });
  }
});

/** The base world with a changed base sprite, so a full base publish would write hex, buildings and a sprite. */
async function baseWorld(page: Page) {
  const { gh } = await seedRoadsWorld(page);
  await seedSprites(page, [{ name: 'Guard_Sprite', category: 'hex', dataUrl: dataUrl(TINY_PNG) }]);
  return gh;
}
/** Confirms the base publish dialog; `whileOpen` changes the server after the dialog's own check, before the publish. */
async function publishBaseAll(page: Page, whileOpen: () => void = () => {}) {
  await page.exposeFunction('whileConfirmOpen', whileOpen);
  await page.evaluate(async () => { UI.confirm = async () => { await (window as any).whileConfirmOpen(); return true; }; await Packages.openPublishConfirm('postapoc'); });
}

test.describe('downgrade guard: base publish of hex, buildings and sprites', () => {
  test('a refused hex part sends no buildings and no sprites either', async ({ page }) => {
    const gh = await baseWorld(page);
    await publishBaseAll(page, () => setBaseLevels(gh, 2, 2));
    expect(writes(gh)).toBe(0);
    await expect(page.locator('#toast-container')).toContainText(refusal('postapoc', 2, 0));
  });

  test('an unreadable hex file: nothing at all is written', async ({ page }) => {
    const gh = await baseWorld(page);
    await publishBaseAll(page, () => { gh.failGet = p => p === ROOT_HEX; });
    expect(writes(gh)).toBe(0);
    await expect(page.locator('#toast-container')).toContainText(`Roads data: could not check ${ROOT_HEX} on the server`);
  });

  test('a hex part blocked by the road validation gate sends nothing either', async ({ page }) => {
    const gh = await baseWorld(page);   // base records have no lists
    await setMode(page, 'stage');
    await publishBaseAll(page);
    expect(writes(gh)).toBe(0);
    await expect(page.locator('#toast-container')).toContainText('no road permissions');
  });

  test('positive control: a level 0 server gets hex, buildings and the sprite', async ({ page }) => {
    const gh = await baseWorld(page);
    await publishBaseAll(page);
    expect(gh.putPaths()).toEqual(expect.arrayContaining([BASE_HEX, ROOT_HEX, 'packages/postapoc/building_database.json', 'building_database.json', 'packages/postapoc/sprites/hex/Guard_Sprite.png']));
  });
});

async function migrateTile(page: Page) {
  await page.evaluate(async (url) => {
    await SpriteStore.save('Mig_Sprite', url, 'hex', 'postapoc');
    HexDB.add();
    HexDB.getData().hexes[HexDB.getData().hexes.length - 1].spriteName = 'Mig_Sprite';
    UI.showConfirm = (_t: string, _m: string, cb: () => void) => cb();
    HexDB.migrateToBuilding();
  }, dataUrl(TINY_PNG));
}

test.describe('downgrade guard: Migrate to Buildings auto-publish', () => {
  test('a refused base publish sends no sprite, no hex and no buildings; the tile is still migrated locally', async ({ page }) => {
    const { gh } = await seedRoadsWorld(page);
    setBaseLevels(gh, 2, 2);
    await migrateTile(page);
    await expect(page.locator('#toast-container')).toContainText(refusal('postapoc', 2, 0));
    await page.waitForTimeout(500);
    expect(writes(gh)).toBe(0);
    expect(await page.evaluate(() => BldDB.getAll().some((b: any) => b.spriteName === 'Mig_Sprite'))).toBe(true);
  });

  test('without a sprite to push a refused hex publish still stops the buildings publish', async ({ page }) => {
    const { gh } = await seedRoadsWorld(page);
    setBaseLevels(gh, 2, 2);
    await page.evaluate(() => { HexDB.add(); UI.showConfirm = (_t: string, _m: string, cb: () => void) => cb(); HexDB.migrateToBuilding(); });
    await expect(page.locator('#toast-container')).toContainText(refusal('postapoc', 2, 0));
    await page.waitForTimeout(500);
    expect(writes(gh)).toBe(0);
  });
});

// ── The gate's advice for records without a list depends on what is published ──
test.describe('road gate: where to get the missing lists', () => {
  const PULL = `Records without a list: use ${pullFirst('pp')}. ${BACKFILL_ONLY}`;
  const BACKFILL = 'Records without a list: run Backfill roads.';
  for (const [server, advice, other] of [[null, BACKFILL, 'Pull from server'], [0, BACKFILL, 'Pull from server'], [1, PULL, 'run Backfill'], [2, PULL, 'run Backfill']] as const) {
    test(`server ${server === null ? 'not published' : NAMES[server]}: an unset record`, async ({ page }) => {
      const gh = await packageWorld(page);
      if (server !== null) gh.setJson(PP_HEX, levelFile('pp', server));
      await page.evaluate(() => HexDB.addEntries([{ id: 'Pp_Unset', package: 'pp', type: 'Plains' }]));
      await setMode(page, 'active');
      const r = await publishPp(page);
      expect(r.ok).toBe(false);
      expect(r.error).toContain('Pp_Unset: no road permissions yet');
      expect(r.error).toContain(advice);
      expect(r.error).not.toContain(other);
      expect(writes(gh)).toBe(0);
    });
  }

  test('a gate error that is not a missing list carries no such advice', async ({ page }) => {
    const gh = await packageWorld(page);
    gh.setJson(PP_HEX, levelFile('pp', 2));
    await page.evaluate(() => HexDB.addEntries([{ id: 'Pp_Gone', package: 'pp', type: 'Plains', allowedRoads: ['gone_road'] }]));
    await setMode(page, 'active');
    const r = await publishPp(page);
    expect(r.ok).toBe(false);
    expect(r.error).toContain('gone_road');
    expect(r.error).not.toContain('Records without a list');
    expect(writes(gh)).toBe(0);
  });
});

async function cmUpload(page: Page, ghPath: string, text: string) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.evaluate(p => { void GitHubSync._cmUploadDb(p); }, ghPath)]);
  await chooser.setFiles({ name: ghPath, mimeType: 'application/json', buffer: Buffer.from(text) });
}

test.describe('downgrade guard: Content Manager upload of the root hex_database.json', () => {
  const refused: [string, string, string][] = [
    ['a file without lists over an active server', JSON.stringify(levelFile('postapoc', 0)), fileRefusal('postapoc', 2, 0)],
    ['a stage file over an active server', JSON.stringify(levelFile('postapoc', 1)), fileRefusal('postapoc', 2, 1)],
    ['an active file with a record without a list', JSON.stringify({ version: 1, roadsSchema: 1, hexes: [{ id: 'No_List' }] }), 'No_List'],
    ['a file that is not JSON', 'oops', 'Nothing was published.'],
  ];
  for (const [name, text, message] of refused) {
    test(`${name} is refused with zero writes`, async ({ page }) => {
      const { gh } = await seedRoadsWorld(page);
      setBaseLevels(gh, 0, 2);
      await cmUpload(page, ROOT_HEX, text);
      await expect(page.locator('#toast-container')).toContainText(message);
      expect(writes(gh)).toBe(0);
    });
  }

  test('an active file over an active server is uploaded byte for byte; another file is not checked', async ({ page }) => {
    const { gh } = await seedRoadsWorld(page);
    setBaseLevels(gh, 2, 2);
    const text = JSON.stringify(levelFile('postapoc', 2));
    await cmUpload(page, ROOT_HEX, text);
    await expect.poll(() => gh.putPaths()).toEqual([ROOT_HEX]);
    expect(gh.puts[0].text).toBe(text);
    await cmUpload(page, 'actions.json', '{}');
    await expect.poll(() => gh.putPaths()).toEqual([ROOT_HEX, 'actions.json']);
  });
});

// ── ZIP import ──
const OLD_HEX = 'packages/old/hex_database.json';
const REG = 'packages/registry.json';
async function importWorld(page: Page, serverLevel: number) {
  const gh = new FakeGitHub();
  seedServerPackage(gh, 'old', { name: 'Old Pack', hexes: [hexRec('Old_Tile', 'old', serverLevel ? { allowedRoads: [] } : {})] });
  if (serverLevel === 2) gh.setJson(OLD_HEX, { version: 1, roadsSchema: 1, package: 'old', hexes: [hexRec('Old_Tile', 'old', { allowedRoads: [] })] });
  await openEditor(page, { gh, pat: true });
  await page.waitForFunction(() => (window as any).__startupSyncDone);
  return gh;
}
/** A ZIP of package 'old'; schema adds roadsSchema 1 to its hex file (what Export ZIP writes in mode active). */
async function oldZip(hexes: object[], schema: boolean) {
  const { readZip } = await import('./helpers');
  const zip = await readZip(await packageZip('old', 'Old Pack', { hexes, buildings: [bldRec('Old_Farm', 'old')] }));
  if (schema) zip.file('hex_database.json', JSON.stringify({ version: 1, roadsSchema: 1, package: 'old', hexes }));
  return zip.generateAsync({ type: 'nodebuffer' }) as Promise<Buffer>;
}
async function importReplace(page: Page, zip: Buffer, how: 'Replace' | 'Merge' = 'Replace') {
  await page.setInputFiles('#pkg-import-input', { name: 'pkg.zip', mimeType: 'application/zip', buffer: zip });
  await expect(page.locator('#pkg-import-modal')).toBeVisible();
  await page.locator('#pkg-import-modal').getByRole('button', { name: 'Import' }).click();
  await page.locator('#pkg-import-conflict-modal').getByRole('button', { name: how }).click();
  await expect.poll(async () => (await page.evaluate(() => (Packages as any).getImportResult()))?.status).not.toMatch(/^(running|undefined)$/);
  return page.evaluate(() => (Packages as any).getImportResult().status);
}
const localHexIds = (page: Page) => page.evaluate(() => HexDB.getAll().filter((h: any) => h.package === 'old').map((h: any) => h.id));
const listed = hexRec('Old_New', 'old', { allowedRoads: ['road'] });

test.describe('downgrade guard: ZIP import publish', () => {
  for (const how of ['Replace', 'Merge'] as const) {
    test(`${how} into a server-active package: a ZIP without roadsSchema is refused with zero writes and no local change`, async ({ page }) => {
      const gh = await importWorld(page, 2);
      const before = await localHexIds(page);
      expect(await importReplace(page, await oldZip([listed], false), how)).toBe('failed');
      expect(writes(gh)).toBe(0);
      expect(await localHexIds(page)).toEqual(before);
      await expect(page.locator('#toast-container')).toContainText(fileRefusal('old', 2, 1));
      await expect(page.locator('#toast-container')).toContainText('Nothing was written to the server.');
    });
  }

  test('a ZIP exported in active is accepted and the written hex file keeps roadsSchema 1', async ({ page }) => {
    const gh = await importWorld(page, 2);
    expect(await importReplace(page, await oldZip([listed], true))).toBe('ok');
    await waitForLastWrite(gh, REG);
    const f = gh.json(OLD_HEX);
    expect(Object.keys(f)).toEqual(['version', 'roadsSchema', 'package', 'hexes']);
    expect(f.roadsSchema).toBe(1);
    expect(f.hexes).toEqual([listed]);
  });

  test('a ZIP with roadsSchema but a record without a list is refused with zero writes (also over a legacy server)', async ({ page }) => {
    const gh = await importWorld(page, 0);
    expect(await importReplace(page, await oldZip([listed, hexRec('Old_Unset', 'old')], true))).toBe('failed');
    expect(writes(gh)).toBe(0);
    await expect(page.locator('#toast-container')).toContainText('Old_Unset');
  });

  test('a legacy server package takes a legacy ZIP exactly as before', async ({ page }) => {
    const gh = await importWorld(page, 0);
    expect(await importReplace(page, await oldZip([hexRec('Old_New', 'old')], false))).toBe('ok');
    await waitForLastWrite(gh, REG);
    expect(gh.puts.find(p => p.path === OLD_HEX)!.text).toBe(JSON.stringify({ version: 1, package: 'old', hexes: [hexRec('Old_New', 'old')] }, null, 2));
  });

  test('an unreadable server hex file refuses the import and names it', async ({ page }) => {
    const gh = await importWorld(page, 0);
    gh.write(OLD_HEX, '{ not json');
    expect(await importReplace(page, await oldZip([listed], true))).toBe('failed');
    expect(writes(gh)).toBe(0);
    await expect(page.locator('#toast-container')).toContainText(`Roads data: could not check ${OLD_HEX} on the server`);
  });

  test('a local-only import (no token) is unaffected', async ({ page }) => {
    const gh = new FakeGitHub();
    await openEditor(page, { gh });
    await page.setInputFiles('#pkg-import-input', { name: 'pkg.zip', mimeType: 'application/zip', buffer: await oldZip([hexRec('Old_Unset', 'old')], true) });
    await page.locator('#pkg-import-modal').getByRole('button', { name: 'Import' }).click();
    await expect.poll(async () => (await page.evaluate(() => (Packages as any).getImportResult()))?.status).toBe('ok');
    expect(gh.requests.filter(r => r.method !== 'GET')).toEqual([]);
  });
});

// ── The roads state in both publish dialogs ──
const stateLine = (browser: string, server: string, set: number, total: number) =>
  `Roads data: this browser ${browser} · ${server} · records with a road list: ${set} of ${total}`;
const NOT_PUBLISHED = 'Road permissions will NOT be published.';
const openConfirm = (page: Page, id: string) => page.evaluate(id => { void Packages.openPublishConfirm(id); }, id);
const details = (page: Page) => page.locator('#dialog-details');
/** Waits for the confirm `title`, passing the "server has newer changes" question if it comes first. */
async function reachConfirm(page: Page, title: string) {
  await expect(page.locator('#dialog-title')).toHaveText(new RegExp(`^(${title}|The server has newer changes)$`));
  const anyway = page.getByRole('button', { name: 'Publish anyway' });
  if (await anyway.isVisible()) await anyway.dispatchEvent('click');   // a sticky startup toast may lie over the button
  await expect(page.locator('#dialog-title')).toHaveText(title);
}

test.describe('roads state in the Publish Package dialog', () => {
  test('first publish in off: server not published yet, only this package is counted, and the off warning', async ({ page }) => {
    const gh = await packageWorld(page);
    await page.evaluate(() => HexDB.addEntries([{ id: 'Pp_Hex_2', package: 'pp', type: 'Plains' }, { id: 'Qq_Hex_1', package: 'qq', type: 'Plains', allowedRoads: [] }]));
    await openConfirm(page, 'pp');
    await expect(page.locator('#dialog-title')).toHaveText('Publish Package');
    await expect(details(page)).toContainText(stateLine('Off', 'server not published yet', 1, 2));
    await expect(details(page)).toContainText(NOT_PUBLISHED);
    expect(writes(gh)).toBe(0);
  });

  for (const [server, mine] of [[0, 0], [0, 1], [1, 2], [2, 2]] as const) {
    test(`server ${NAMES[server]}, mode ${NAMES[mine]}`, async ({ page }) => {
      const gh = await packageWorld(page);
      gh.setJson(PP_HEX, levelFile('pp', server));
      await setMode(page, MODES[mine]);
      await openConfirm(page, 'pp');
      await reachConfirm(page, 'Publish Package');
      await expect(details(page)).toContainText(stateLine(NAMES[mine], `server ${NAMES[server]}`, 1, 1));
      if (mine === 0) await expect(details(page)).toContainText(NOT_PUBLISHED);
      else await expect(details(page)).not.toContainText(NOT_PUBLISHED);
    });
  }

  test('without a token the state is still read and shown', async ({ page }) => {
    const gh = new FakeGitHub();
    gh.setRegistry([{ id: 'pp', name: 'PP', version: '1.0.0' }]);
    gh.setJson('packages/pp/package.json', { id: 'pp', name: 'PP', version: '1.0.0', isDefault: false });
    await openEditor(page, { gh });
    await page.waitForFunction(() => !!Packages.getEntry('pp') && (window as any).__startupSyncDone);
    const sent: (string | undefined)[] = [];   // an empty "Bearer " is answered with 401 by the real API
    page.on('request', r => { if (r.url().includes(PP_HEX)) sent.push(r.headers()['authorization']); });
    await openConfirm(page, 'pp');
    await expect(details(page)).toContainText(stateLine('Off', 'server not published yet', 0, 0));
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.filter(a => a !== undefined)).toEqual([]);
  });
});

test.describe('roads state in the base publish dialog', () => {
  test('the higher server level and the base records only (also one without a package)', async ({ page }) => {
    const { gh } = await seedRoadsWorld(page);
    await backfillBase(page);
    await page.evaluate(() => { HexDB.getData().hexes.push({ id: 'No_Package_1', type: 'Plains' } as any); });
    const total = await page.evaluate(() => HexDB.getAll().filter((h: any) => !h.package || h.package === 'postapoc').length);
    setBaseLevels(gh, 1, 0);
    await setMode(page, 'stage');
    await openConfirm(page, 'postapoc');
    await reachConfirm(page, 'Publish base package');
    await expect(details(page)).toContainText(stateLine('Stage', 'server Stage', total - 1, total));
    await expect(details(page)).not.toContainText(NOT_PUBLISHED);
  });

  test('nothing published in off: server not published yet and the off warning', async ({ page }) => {
    const { gh } = await seedRoadsWorld(page);
    gh.remove(ROOT_HEX); gh.remove(BASE_HEX);
    const total = await page.evaluate(() => HexDB.getAll().filter((h: any) => !h.package || h.package === 'postapoc').length);
    await openConfirm(page, 'postapoc');
    await reachConfirm(page, 'Publish base package');
    await expect(details(page)).toContainText(stateLine('Off', 'server not published yet', 0, total));
    await expect(details(page)).toContainText(NOT_PUBLISHED);
  });
});

test.describe('a publish the guard would refuse opens no dialog', () => {
  for (const id of ['pp', 'postapoc'] as const) {
    test(`${id}: lower mode than the server`, async ({ page }) => {
      const gh = id === 'pp' ? await packageWorld(page) : await baseWorld(page);
      if (id === 'pp') gh.setJson(PP_HEX, levelFile('pp', 2)); else setBaseLevels(gh, 2, 2);
      await page.evaluate(id => Packages.openPublishConfirm(id), id);
      await expect(page.locator('#toast-container')).toContainText(refusal(id, 2, 0));
      await expect(page.locator('#dialog-title')).toBeHidden();
      expect(writes(gh)).toBe(0);
    });

    test(`${id}: unreadable server hex file`, async ({ page }) => {
      const gh = id === 'pp' ? await packageWorld(page) : await baseWorld(page);
      const path = id === 'pp' ? PP_HEX : ROOT_HEX;
      gh.write(path, '{ not json');
      await page.evaluate(id => Packages.openPublishConfirm(id), id);
      await expect(page.locator('#toast-container')).toContainText(`Roads data: could not check ${path} on the server`);
      await expect(page.locator('#dialog-title')).toBeHidden();
      expect(writes(gh)).toBe(0);
    });
  }
});
