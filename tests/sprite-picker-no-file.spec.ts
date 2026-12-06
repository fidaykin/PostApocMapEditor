import { test, expect } from '@playwright/test';
import { FakeGitHub, openEditor } from './helpers';

// ClickUp 1an60e000ru: the sprite picker lists names the database references; one with no file used to show as a
// broken icon. It now carries an explicit "no file" mark (and stays selectable).

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');

test('a referenced sprite with no file is marked "no file"; one with a file is not', async ({ page }) => {
  const gh = new FakeGitHub();
  await openEditor(page, { gh });
  await page.route('**/packages/postapoc/sprites/actions/Real_Icon.png*', r => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await page.route('**/packages/postapoc/sprites/actions/Ghost_Icon.png*', r => r.fulfill({ status: 404, body: '' }));
  await page.evaluate(() => {
    App.setMode('actions');
    ActionsDB.add(); ActionsDB.add();
    const all = ActionsDB.getAll();
    all[all.length - 1].spriteName = 'Ghost_Icon';
    all[all.length - 2].spriteName = 'Real_Icon';
    ActionsDB.pickSprite();
  });
  const ghost = page.locator('.sprite-picker-thumb', { hasText: 'Ghost_Icon' });
  const real = page.locator('.sprite-picker-thumb', { hasText: 'Real_Icon' });
  await expect(ghost).toHaveClass(/no-file/);
  await expect(ghost.locator('.no-file-mark')).toHaveText('no file');
  await expect(real).not.toHaveClass(/no-file/);
  await expect(real.locator('.no-file-mark')).toHaveCount(0);
  // still selectable
  await ghost.click();
  await expect(page.locator('#sprite-picker-modal')).not.toHaveClass(/open/);
});
