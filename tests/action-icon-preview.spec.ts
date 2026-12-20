import { test, expect } from '@playwright/test';
import { openEditor } from './helpers';

// The Actions form shows the icon of the selected Action above Main Info, with its name and path (ClickUp 1an60e0012g), like Buildings.

async function newAction(page: any) {
  await page.evaluate(() => App.setMode('actions'));
  await page.evaluate(() => ActionsDB.add());
  await expect(page.locator('#act-f-id')).toBeVisible();
}

test.describe('Action icon preview', () => {
  test('the block is above Main Info and shows the id and the path of the icon', async ({ page }) => {
    await openEditor(page);
    await newAction(page);
    const prev = page.locator('#act-preview-img');
    await expect(prev).toBeVisible();
    const box = (await prev.boundingBox())!, main = (await page.locator('#act-f-id').boundingBox())!;
    expect(box.y).toBeLessThan(main.y);
    await page.fill('#act-f-spriteName', 'Action_Chop');
    await expect(page.locator('#act-preview-img')).toHaveAttribute('src', 'packages/postapoc/sprites/actions/Action_Chop.png');
    await expect(page.locator('#act-preview-path')).toHaveText('packages/postapoc/sprites/actions/Action_Chop.png');
    await page.fill('#act-f-id', 'action_chop_x');
    await expect(page.locator('#act-preview-id')).toHaveText('action_chop_x');
  });

  test('with no Sprite Name the box says so and the picture is dimmed', async ({ page }) => {
    await openEditor(page);
    await newAction(page);
    await page.fill('#act-f-spriteName', '');
    await expect(page.locator('#act-preview-path')).toHaveText('no Sprite Name');
    await expect(page.locator('#act-preview-img')).toHaveAttribute('src', '');
  });

  test('a picture that does not exist is dimmed, one that does is not', async ({ page }) => {
    await openEditor(page);
    await page.route('**/packages/postapoc/sprites/actions/Real_Icon.png', route => route.fulfill({ contentType: 'image/png',
      body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') }));
    await newAction(page);
    await page.fill('#act-f-spriteName', 'Real_Icon');
    await expect(page.locator('#act-preview-img')).toHaveCSS('opacity', '1');
    await page.fill('#act-f-spriteName', 'No_Such_Icon_Anywhere');
    await expect(page.locator('#act-preview-img')).toHaveCSS('opacity', '0.2');
  });
});
