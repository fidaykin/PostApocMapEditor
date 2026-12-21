import { test, expect } from '@playwright/test';
import { openEditor } from './helpers';

// Top Panel of the Actions and Level Up Quests tabs (ClickUp 1an60e03frh): the map's File / View groups are not shown there; the tab's own
// buttons are (+ Add, Load, Save), as in Buildings but without a package.

test.describe('Top Panel of the Actions and Level Up Quests tabs', () => {
  for (const [mode, group, names] of [
    ['actions', '#act-tools', ['+ Add Action', 'Load Actions', 'Save Actions']],
    ['luq', '#luq-tools', ['+ Add Quest', 'Load Quests', 'Save Quests']],
    ['dq', '#dq-tools', ['+ Add Quest', 'New file', 'Load Daily Quests', 'Save Daily Quests']],
  ] as const) {
    test(`${mode}: only its own buttons; no File, View, Block, Rulers, Coastline`, async ({ page }) => {
      await openEditor(page);
      await page.evaluate(m => App.setMode(m), mode);
      await expect(page.locator(group)).toBeVisible();
      for (const n of names) await expect(page.locator(group).getByRole('button', { name: n })).toBeVisible();
      await expect(page.locator('#map-io')).toBeHidden();
      await expect(page.locator('#map-tools')).toBeHidden();
      await expect(page.locator('#toolbar select.pkg-active-select:visible')).toHaveCount(0);   // no package here (Common data)
    });
  }

  test('the map tab still shows File and View, and the other tabs keep theirs', async ({ page }) => {
    await openEditor(page);
    await expect(page.locator('#map-io')).toBeVisible();
    await expect(page.locator('#map-tools')).toBeVisible();
    await expect(page.locator('#act-tools')).toBeHidden();
    await expect(page.locator('#luq-tools')).toBeHidden();
    await expect(page.locator('#dq-tools')).toBeHidden();
    await page.evaluate(() => App.setMode('buildings'));
    await expect(page.locator('#bld-tools')).toBeVisible();
    await expect(page.locator('#map-io')).toBeHidden();
  });

  test('the top buttons add, and the list footer no longer has the Add button', async ({ page }) => {
    await openEditor(page);
    await page.evaluate(() => App.setMode('actions'));
    await page.locator('#act-tools').getByRole('button', { name: '+ Add Action' }).click();
    expect(await page.evaluate(() => ActionsDB.getAll().length)).toBeGreaterThan(0);
    await expect(page.locator('#actions-main .hexdb-list-footer button')).toHaveText(['🗑 Delete']);
    await page.evaluate(() => App.setMode('luq'));
    await page.locator('#luq-tools').getByRole('button', { name: '+ Add Quest' }).click();
    expect(await page.evaluate(() => QuestsDB.getAll().length)).toBe(1);
    await expect(page.locator('#luq-main .hexdb-list-footer button')).toHaveText(['🗑 Delete']);
  });
});
