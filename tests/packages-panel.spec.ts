import { test, expect } from '@playwright/test';
import { openEditor, FakeGitHub, hexRec, bldRec, seedHexes, seedBuildings } from './helpers';


async function openTab(page: any, opts: { pat?: boolean; registry?: any[] } = {}) {
  const gh = new FakeGitHub();
  if (opts.registry) gh.setRegistry(opts.registry);
  await openEditor(page, { gh, pat: opts.pat ?? true });
  await page.evaluate(() => (window as any).__startupSyncDone);
  if (opts.registry) await page.waitForFunction((n: number) => Packages.getAll().length >= n, opts.registry.length + 1);
  await page.click('#tab-packages');
  return gh;
}

test('empty state, help text and game notice; the packages PDF guide is not linked', async ({ page }) => {
  await openTab(page);
  await expect(page.locator('#pkg-help')).toContainText('content package');
  await expect(page.locator('#pkg-empty')).toContainText('No custom packages yet');
  await expect(page.locator('#pkg-game-notice')).toContainText('auto-install');
  await expect(page.locator('#pkg-guide-link')).toHaveCount(0);
  await expect(page.locator('#pkg-help a')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.innerHTML.includes('content-packages-editor-guide'))).toBe(false);
});

test('token warning shows without a token and is gone with one', async ({ page }) => {
  await openTab(page, { pat: false });
  await expect(page.locator('#pkg-pat-warn')).toContainText('GitHub token');
  await page.evaluate(() => GitHubSync.setPAT('t'));
  await page.evaluate(() => Packages.renderPanel());
  await expect(page.locator('#pkg-pat-warn')).toHaveCount(0);
});

test('rows show entry counts, tooltips and move the active marker', async ({ page }) => {
  await openTab(page, { registry: [{ id: 'medieval', name: 'Medieval Kingdom' }] });
  await seedHexes(page, [hexRec('Med_A', 'medieval'), hexRec('Med_B', 'medieval')]);
  await seedBuildings(page, [bldRec('Med_X', 'medieval')]);
  await page.evaluate(() => Packages.renderPanel());
  const row = page.locator('tr[data-pkg="medieval"]');
  await expect(row.locator('.pkg-hex-count')).toHaveText('2');
  await expect(row.locator('.pkg-bld-count')).toHaveText('1');
  await expect(page.locator('#pkg-empty')).toHaveCount(0);
  await expect(page.locator('tr[data-pkg="postapoc"] .pkg-active-dot')).toBeVisible();
  await expect(row.locator('.pkg-active-dot')).toHaveCount(0);
  const postHex = await page.evaluate(() => HexDB.getAll().filter((h: any) => (h.package || 'postapoc') === 'postapoc').length);
  await expect(page.locator('tr[data-pkg="postapoc"] .pkg-hex-count')).toHaveText(String(postHex));
  await row.locator('.pkg-set-active').click();
  await expect(row.locator('.pkg-active-dot')).toBeVisible();
  await expect(page.locator('tr[data-pkg="postapoc"] .pkg-active-dot')).toHaveCount(0);
  expect(await page.evaluate(() => Packages.getActive())).toBe('medieval');
  for (const name of [/Export/, /Publish/, /Delete/]) await expect(row.getByRole('button', { name })).toHaveAttribute('title', /.{8,}/);
  await expect(page.getByRole('button', { name: /New Package/ })).toHaveAttribute('title', /.{8,}/);
  await expect(page.getByRole('button', { name: /Import Package/ })).toHaveAttribute('title', /.{8,}/);
});

test('package data is rendered as text, never as markup', async ({ page }) => {
  const evil = '<img src=x onerror="window.__xss=1">';
  await openTab(page, { registry: [{ id: 'evil', name: evil }] });
  await page.evaluate(() => Packages.renderPanel());
  await expect(page.locator('tr[data-pkg="evil"]')).toContainText(evil);
  expect(await page.locator('#pkg-panel img').count()).toBe(0);
  expect(await page.evaluate(() => (window as any).__xss)).toBeUndefined();
});

test('the trash and restore UI from Phase 0 is still in the panel', async ({ page }) => {
  await openTab(page, { registry: [{ id: 'delpkg', name: 'Del Pkg' }] });
  await seedHexes(page, [hexRec('Delpkg_H', 'delpkg')]);
  await page.evaluate(() => Packages.renderPanel());
  await page.locator('tr[data-pkg="delpkg"]').getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete and remove entries' }).click();
  await expect(page.locator('tr[data-pkg="delpkg"]')).toHaveCount(0);
  await expect(page.locator('#pkg-panel [data-trash-act="restore"][data-id="delpkg"]')).toBeVisible();
});

test('row actions are grouped and Delete is set apart', async ({ page }) => {
  await openTab(page, { registry: [{ id: 'hs', name: 'HS', version: '1.0.0', isDefault: false }] });
  const row = page.locator('#pkg-panel tr[data-pkg="hs"]');
  await expect(row.locator('.pkg-act-main button')).toHaveText(['↓ Export', 'Publish', 'Atlases', 'Pull from server']);
  await expect(row.locator('.pkg-act-more button')).toHaveText(['Terrain sprites', 'Skin slots', 'Details']);
  await expect(row.locator('.pkg-act-danger button')).toHaveText(['Delete']);
  // the default package has no content tools and no Delete
  const base = page.locator('#pkg-panel tr[data-pkg="postapoc"]');
  await expect(base.locator('.pkg-act-more')).toHaveCount(0);
  await expect(base.locator('.pkg-act-danger')).toHaveCount(0);
});

test('the active package row is highlighted and leads the table, and both follow Set active (1an60dzzdv6)', async ({ page }) => {
  await openTab(page, { registry: [{ id: 'medieval', name: 'Medieval Kingdom' }, { id: 'hs', name: 'HS' }] });
  const active = await page.evaluate(() => Packages.getActive());
  const rows = page.locator('#pkg-panel tbody tr[data-pkg]').first();
  await expect(rows).toHaveAttribute('data-pkg', active);
  await expect(page.locator('tr.pkg-row-active')).toHaveCount(1);
  await expect(page.locator('tr.pkg-row-active')).toHaveAttribute('data-pkg', active);
  await page.locator('tr[data-pkg="medieval"] .pkg-set-active').click();
  await expect(page.locator('tr.pkg-row-active')).toHaveAttribute('data-pkg', 'medieval');
  await expect(page.locator('#pkg-panel tbody tr[data-pkg]').first()).toHaveAttribute('data-pkg', 'medieval');
  const bg = await page.locator('tr.pkg-row-active td').first().evaluate(e => getComputedStyle(e).backgroundColor);
  expect(bg).not.toBe('rgba(0, 0, 0, 0)');
});

test('Packages table: a Published column shows the publish time of the manifest in local time; a package without a manifest shows a dash', async ({ page }) => {
  const gh = await openTab(page, {
    registry: [
      { id: 'timed', name: 'Timed', isDefault: false, version: '1.0.3', manifestUrl: 'packages/timed/manifest.json', totalBytes: 1, minAppVersion: '0.0.0', schemaVersion: 1 },
      { id: 'nomanifest', name: 'No Manifest', isDefault: false, version: '1.0.0', manifestUrl: 'packages/nomanifest/manifest.json', totalBytes: 1, minAppVersion: '0.0.0', schemaVersion: 1 },
    ],
  });
  gh.setJson('packages/timed/manifest.json', { schemaVersion: 1, id: 'timed', version: '1.0.3', minAppVersion: '0.0.0',
    generatedAt: '2026-12-15T14:55:30.000Z', totalBytes: 1, dependencies: [], files: [] });
  await page.evaluate(() => Packages.renderPanel());
  await expect(page.locator('#pkg-panel th', { hasText: 'Published' })).toBeVisible();
  const expected = await page.evaluate(() => Packages.formatPublished('2026-12-15T14:55:30.000Z'));
  expect(expected).toMatch(/^2026-12-1[56] \d\d:\d\d$/);
  await expect(page.locator('#pkg-panel tr[data-pkg="timed"] .pkg-published')).toHaveText(expected as string);
  await expect(page.locator('#pkg-panel tr[data-pkg="timed"] .pkg-published')).toHaveAttribute('title', /2026-12-15T14:55:30.000Z/);
  await expect(page.locator('#pkg-panel tr[data-pkg="nomanifest"] .pkg-published')).toHaveText('—');
});

test('formatPublished: empty or invalid input gives null', async ({ page }) => {
  await openTab(page);
  expect(await page.evaluate(() => [Packages.formatPublished(''), Packages.formatPublished('nope'), Packages.formatPublished(undefined as any)])).toEqual([null, null, null]);
});
