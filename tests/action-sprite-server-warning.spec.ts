import { test, expect, Page } from '@playwright/test';
import { openEditor, FakeGitHub } from './helpers';

// ClickUp 1an60e0010v: an Action icon uploaded without an access link (or when the server push failed) was reported as
// "Uploaded" while it stayed in this browser only, so the game got a 404 and drew the default icon on every Action.

async function png(page: Page): Promise<Buffer> {
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 64;
    const g = c.getContext('2d')!; g.fillStyle = 'rgb(200,30,30)'; g.fillRect(0, 0, 64, 64);
    return c.toDataURL('image/png').split(',')[1];
  });
  return Buffer.from(b64, 'base64');
}
const pickActionsFolder = (page: Page) => page.evaluate(() =>
  UI.showSpritePicker(() => {}, { folder: 'packages/postapoc/sprites/actions', getSprites: () => [] }));
const toasts = (page: Page) => page.locator('#toast-container .toast');

test('an Action icon uploaded with an access link is pushed to the shared actions folder and reported as uploaded', async ({ page }) => {
  const gh = new FakeGitHub();
  await openEditor(page, { gh, pat: true });
  await pickActionsFolder(page);
  await page.setInputFiles('#sprite-upload-input', [{ name: 'Action_Test.png', mimeType: 'image/png', buffer: await png(page) }]);
  await expect.poll(() => gh.putPaths()).toContain('packages/postapoc/sprites/actions/Action_Test.png');
  await expect(toasts(page).filter({ hasText: 'Uploaded "Action_Test"' })).toHaveCount(1);
  await expect(toasts(page).filter({ hasText: 'NOT on the server' })).toHaveCount(0);
});

test('without an access link the toast says the icon is NOT on the server (the game cannot download it)', async ({ page }) => {
  const gh = new FakeGitHub();
  await openEditor(page, { gh });
  await pickActionsFolder(page);
  await page.setInputFiles('#sprite-upload-input', [{ name: 'Action_Test.png', mimeType: 'image/png', buffer: await png(page) }]);
  await expect(toasts(page).filter({ hasText: 'NOT on the server' })).toHaveCount(1);
  expect(gh.putPaths()).not.toContain('packages/postapoc/sprites/actions/Action_Test.png');
});

test('an Action icon goes to the shared pool even when another package is active (Actions are Common)', async ({ page }) => {
  const gh = new FakeGitHub();
  gh.setRegistry([{ id: 'medieval', name: 'Medieval Kingdom' }]);
  await openEditor(page, { gh, pat: true });
  await page.evaluate(() => (window as any).__startupSyncDone);
  await page.evaluate(() => Packages.setActive('medieval'));
  await pickActionsFolder(page);
  await page.setInputFiles('#sprite-upload-input', [{ name: 'Action_Test.png', mimeType: 'image/png', buffer: await png(page) }]);
  await expect.poll(() => gh.putPaths()).toContain('packages/postapoc/sprites/actions/Action_Test.png');
  expect(gh.putPaths().filter(p => p.includes('medieval') && p.includes('Action_Test'))).toEqual([]);
});
