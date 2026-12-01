import { test, expect } from '@playwright/test';
import { FakeGitHub, openEditor } from './helpers';

// ClickUp 1an60dzzt0b: Actions -> Main Info Block -> Sprite Name gets a Content Manager icon/section,
// its own sprite folder, same pattern as Buildings. Actions are Common (D-47): one shared pool, no
// per-package folder (unlike hex/buildings), so the Actions section never varies with the active package.

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
const cm = (page: any) => page.evaluate(async () => { await GitHubSync.openContentManager(); return document.getElementById('gh-cm-body')!.innerText; });

test('Content Manager lists an Actions sprites section, independent of the active package', async ({ page }) => {
  const gh = new FakeGitHub();
  gh.write('packages/postapoc/sprites/actions/icon_test.png', PNG);
  await openEditor(page, { gh, pat: true });
  await expect.poll(() => cm(page)).toContain('icon_test');
  expect(await page.locator('#gh-cm-body .cm-section-title', { hasText: 'actions' }).count()).toBe(1);
  expect(await page.locator('#gh-cm-body .cm-section-title', { hasText: 'actions' }).locator('.cm-btn-up').count()).toBe(1);

  // switching the active package changes the hex/buildings sections but not Actions' (Common, one shared pool)
  await page.evaluate(() => Packages.setActive('hs'));
  await expect.poll(() => cm(page)).toContain('icon_test');
});

test('a sprite still referenced by an Action is protected from deletion', async ({ page }) => {
  const gh = new FakeGitHub();
  gh.write('packages/postapoc/sprites/actions/icon_used.png', PNG);
  await openEditor(page, { gh, pat: true });
  await page.evaluate(() => { App.setMode('actions'); ActionsDB.getAll(); (ActionsDB as any).add?.(); });
  await page.evaluate(() => {
    const all = ActionsDB.getAll();
    all[all.length - 1].spriteName = 'icon_used';
  });
  await expect.poll(() => cm(page)).toContain('icon_used');
  await page.locator('[data-cm-id="sprite-actions-icon_used.png"] .cm-btn-del').click();
  await expect(page.locator('body')).toContainText('is used by 1 entry');
  expect(gh.read('packages/postapoc/sprites/actions/icon_used.png') !== null).toBe(true);
});
