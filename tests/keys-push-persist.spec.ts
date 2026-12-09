import { test, expect, Page } from '@playwright/test';
import { openEditor, reloadEditor, FakeGitHub } from './helpers';

// ClickUp 1an60e013eu: after Push, edits made in Manage Keys (deleted rows, changed texts) came back on the next
// visit. Cause: startup pulled localization.json from the server and let the server win on every key, but GitHub
// Pages serves the old file for minutes after a Push. The key list now merges 3-way against the copy stored at the
// last sync (like Actions / Hex / Buildings), and a server copy equal to the state before our Push is a stale read.

const entry = (key: string, en: string, uk = '', group = 'Universal Keys') => ({ key, en, uk, group });
const FILE = (entries: any[]) => ({ groups: ['Tiles', 'Buildings', 'Settlements', 'Upgrades', 'Universal Keys'], entries });

// the repo's own localization.json is loaded too: look at the test keys only
const keys = (page: Page) => page.evaluate(() => LocalizationKeys.getEntries().map(e => e.key).filter(k => /^[a-e]$/.test(k)));
const en = (page: Page, k: string) => page.evaluate((key) => LocalizationKeys.getEntries().find(e => e.key === key)?.en, k);
const ready = (page: Page, k: string) => page.waitForFunction((key) => LocalizationKeys.getEntries().some(e => e.key === key), k);

async function edit(page: Page) {
  await page.evaluate(() => {
    window.confirm = () => true;
    LocalizationKeys._updateField('a', 'en', 'A edited');
    LocalizationKeys.remove('b');
    LocalizationKeys.add('d', 'D new', '');
  });
}

test.describe('Keys: Push survives a reload (1an60e013eu)', () => {
  test('edits survive a reload while GitHub Pages still serves the old file', async ({ page }) => {
    const gh = new FakeGitHub();
    gh.setJson('localization.json', FILE([entry('a', 'A'), entry('b', 'B'), entry('c', 'C')]));
    await openEditor(page, { gh, pat: true });
    await ready(page, 'a');
    await edit(page);
    gh.pagesLag = true;                                  // Pages keeps serving the file as it was before the Push
    await page.evaluate(() => LocalizationKeys.pushToServer());
    expect(gh.json('localization.json').entries.map((e: any) => e.key)).toEqual(['a', 'c', 'd']);

    await reloadEditor(page);
    await ready(page, 'a');
    await page.waitForTimeout(500);                      // the startup server sync runs in the background
    expect(await keys(page)).toEqual(['a', 'c', 'd']);
    expect(await en(page, 'a')).toBe('A edited');
  });

  test('edits survive a reload once Pages has caught up', async ({ page }) => {
    const gh = new FakeGitHub();
    gh.setJson('localization.json', FILE([entry('a', 'A'), entry('b', 'B'), entry('c', 'C')]));
    await openEditor(page, { gh, pat: true });
    await ready(page, 'a');
    await edit(page);
    await page.evaluate(() => LocalizationKeys.pushToServer());
    await reloadEditor(page);
    await ready(page, 'a');
    await page.waitForTimeout(500);
    expect(await keys(page)).toEqual(['a', 'c', 'd']);
    expect(await en(page, 'a')).toBe('A edited');
  });

  test('a change someone else published is still taken when the local copy was not edited', async ({ page }) => {
    const gh = new FakeGitHub();
    gh.setJson('localization.json', FILE([entry('a', 'A'), entry('c', 'C')]));
    await openEditor(page, { gh, pat: true });
    await ready(page, 'a');
    gh.setJson('localization.json', FILE([entry('a', 'A by someone'), entry('c', 'C'), entry('e', 'E by someone')]));
    await reloadEditor(page);
    await ready(page, 'e');
    expect(await en(page, 'a')).toBe('A by someone');
    expect(await keys(page)).toEqual(['a', 'c', 'e']);
  });

  test('a key edited locally and not pushed is kept when the server changed the same key', async ({ page }) => {
    const gh = new FakeGitHub();
    gh.setJson('localization.json', FILE([entry('a', 'A'), entry('c', 'C')]));
    await openEditor(page, { gh, pat: true });
    await ready(page, 'a');
    await page.evaluate(() => LocalizationKeys._updateField('a', 'en', 'A local'));
    gh.setJson('localization.json', FILE([entry('a', 'A server'), entry('c', 'C')]));
    await reloadEditor(page);
    await page.waitForTimeout(500);
    expect(await en(page, 'a')).toBe('A local');
  });

  test('a key deleted locally and not pushed stays deleted while the server copy is unchanged', async ({ page }) => {
    const gh = new FakeGitHub();
    gh.setJson('localization.json', FILE([entry('a', 'A'), entry('b', 'B')]));
    await openEditor(page, { gh, pat: true });
    await ready(page, 'b');
    await page.evaluate(() => { window.confirm = () => true; LocalizationKeys.remove('b'); });
    await reloadEditor(page);
    await page.waitForTimeout(500);
    expect(await keys(page)).toEqual(['a']);
  });

  test('Pull replaces local values with the server ones (explicit button)', async ({ page }) => {
    const gh = new FakeGitHub();
    gh.setJson('localization.json', FILE([entry('a', 'A')]));
    await openEditor(page, { gh, pat: true });
    await ready(page, 'a');
    await page.evaluate(() => LocalizationKeys._updateField('a', 'en', 'A local'));
    await page.evaluate(() => LocalizationKeys.pullFromServer());
    expect(await en(page, 'a')).toBe('A');
  });
});
