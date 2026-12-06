import { test, expect, Page } from '@playwright/test';
import { openEditor, reloadEditor, FakeGitHub, quiesceAfterDialog } from './helpers';

// ClickUp 1an60e000z2: Actions edits vanished on a page reload. Cause: startup fetched actions.json and replaced the
// local data (and its autosave) unconditionally. It now merges like Hex/Buildings: local edits are kept, untouched
// entries take the server's update (SyncMerge.merge3 with a stored base).

const act = (id: string, extra: Record<string, unknown> = {}) => ({
  id, textId: id, logic: 'Destroy', availableTiles: ['Forest_1'], price: [{ type: 'Gold', amount: 10 }],
  premiumPrice: 0, radius: 1, minLevel: 0, probability: 1, time: 0, spriteName: '', ...extra,
});

function serverWith(gh: FakeGitHub, actions: any[]) {
  gh.setJson('actions.json', { version: 1, actions });
}

const ids = (page: Page) => page.evaluate(() => ActionsDB.getAll().map(a => a.id));
const sprite = (page: Page, id: string) => page.evaluate((i) => ActionsDB.getAll().find(a => a.id === i)?.spriteName, id);

test.describe('Actions: page reload keeps local edits (1an60e000z2)', () => {
  test('an action added locally survives a reload when actions.json is published', async ({ page }) => {
    const gh = new FakeGitHub();
    serverWith(gh, [act('server_a')]);
    await openEditor(page, { gh });
    expect(await ids(page)).toEqual(['server_a']);
    await page.evaluate(() => { App.setMode('actions'); ActionsDB.add(); });
    const added = (await ids(page)).find(i => i !== 'server_a')!;
    expect(added).toBeTruthy();
    await reloadEditor(page);
    expect(await ids(page)).toEqual(expect.arrayContaining(['server_a', added]));
  });

  test('a Sprite Name set on a published action survives a reload', async ({ page }) => {
    const gh = new FakeGitHub();
    serverWith(gh, [act('server_a')]);
    await openEditor(page, { gh });
    await page.evaluate(() => {
      const a = ActionsDB.getAll().find(x => x.id === 'server_a')!;
      a.spriteName = 'Action_Icon_1';
      localStorage.setItem('actionsdb_autosave', ActionsDB.getJson());
    });
    await reloadEditor(page);
    expect(await sprite(page, 'server_a')).toBe('Action_Icon_1');
  });

  test('an action the user never touched takes the server update', async ({ page }) => {
    const gh = new FakeGitHub();
    serverWith(gh, [act('server_a')]);
    await openEditor(page, { gh });
    serverWith(gh, [act('server_a', { radius: 5 })]);
    await reloadEditor(page);
    expect(await page.evaluate(() => ActionsDB.getAll().find(a => a.id === 'server_a')!.radius)).toBe(5);
  });

  test('a new action on the server arrives next to a local one', async ({ page }) => {
    const gh = new FakeGitHub();
    serverWith(gh, [act('server_a')]);
    await openEditor(page, { gh });
    await page.evaluate(() => { App.setMode('actions'); ActionsDB.add(); });
    serverWith(gh, [act('server_a'), act('server_b')]);
    await reloadEditor(page);
    const got = await ids(page);
    expect(got).toContain('server_b');
    expect(got.length).toBe(3);
  });

  test('a local edit wins over a server change of the same action (conflict is kept, not lost)', async ({ page }) => {
    const gh = new FakeGitHub();
    serverWith(gh, [act('server_a')]);
    await openEditor(page, { gh });
    await page.evaluate(() => {
      ActionsDB.getAll().find(x => x.id === 'server_a')!.radius = 9;
      localStorage.setItem('actionsdb_autosave', ActionsDB.getJson());
    });
    serverWith(gh, [act('server_a', { radius: 3 })]);
    await reloadEditor(page);
    expect(await page.evaluate(() => ActionsDB.getAll().find(a => a.id === 'server_a')!.radius)).toBe(9);
  });

  test('an action deleted locally stays deleted when the server copy is unchanged', async ({ page }) => {
    const gh = new FakeGitHub();
    serverWith(gh, [act('server_a'), act('server_b')]);
    await openEditor(page, { gh });
    await page.evaluate(() => {
      const d = JSON.parse(ActionsDB.getJson());
      d.actions = d.actions.filter((a: any) => a.id !== 'server_b');
      localStorage.setItem('actionsdb_autosave', JSON.stringify(d));
    });
    await reloadEditor(page);
    expect(await ids(page)).toEqual(['server_a']);
  });

  test('with no actions.json on the server (404) local actions are kept', async ({ page }) => {
    const gh = new FakeGitHub();
    await openEditor(page, { gh });
    await page.evaluate(() => { App.setMode('actions'); ActionsDB.add(); });
    const before = await ids(page);
    await reloadEditor(page);
    expect(await ids(page)).toEqual(before);
  });

  test('Load Actions DB from a file still replaces the data and forgets the merge base', async ({ page }) => {
    const gh = new FakeGitHub();
    serverWith(gh, [act('server_a')]);
    await openEditor(page, { gh });
    await page.evaluate(() => ActionsDB.load(JSON.stringify({ version: 1, actions: [{ id: 'from_file' }] })));
    expect(await ids(page)).toEqual(['from_file']);
    expect(await page.evaluate(() => localStorage.getItem('sync_base_actions'))).toBeNull();
  });

  test('after Publish Common Data the published copy is the merge base: a later server change by someone else is applied', async ({ page }) => {
    const gh = new FakeGitHub();
    serverWith(gh, [act('server_a')]);
    await openEditor(page, { gh, pat: true });
    await page.evaluate(() => {
      ActionsDB.getAll().find(x => x.id === 'server_a')!.radius = 7;
      localStorage.setItem('actionsdb_autosave', ActionsDB.getJson());   // the form autosaves every edit
    });
    await page.evaluate(() => { void GitHubSync.publishCommon(); });
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect.poll(() => gh.putPaths()).toContain('actions.json');
    await quiesceAfterDialog(page);
    // Someone else then changes the same action on the server.
    serverWith(gh, [act('server_a', { radius: 4 })]);
    await reloadEditor(page);
    expect(await page.evaluate(() => ActionsDB.getAll().find(a => a.id === 'server_a')!.radius)).toBe(4);
  });
});
