import { test, expect, Page } from '@playwright/test';
import { openEditor, FakeGitHub } from './helpers';

// Actions Editor field checks (ClickUp 1an60e00j79 Min Level, 1an60e00j5m Radius, 1an60e00j72 Radius Max checkbox,
// 1an60e001t6 Sprite Name spaces, 1an60e00270 Premium Price max, 1an60e00246 no Gems in Price).

async function openActions(page: Page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openEditor(page, { gh: new FakeGitHub() });
  await page.evaluate(() => App.setMode('actions'));
  await page.locator('#actions-main button', { hasText: '+ Add Action' }).first().click();
  for (const sec of ['main', 'action', 'special']) {
    const body = page.locator(`.hexdb-section-body[data-sec="${sec}"]`);
    if (!(await body.isVisible())) await page.locator(`.hexdb-section-hdr[data-sec="${sec}"]`).click();
  }
}
const rec = (page: Page) => page.evaluate(() => { const all = ActionsDB.getAll(); return all[all.length - 1]; });
const commit = async (page: Page, id: string, v: string) => {
  const f = page.locator('#' + id);
  await f.fill(v);
  await f.dispatchEvent('change');
  return f;
};

for (const [id, key, max] of [['act-f-minLevel', 'minLevel', 1000], ['act-f-radius', 'radius', 10000]] as const) {
  test.describe(`${key}: whole numbers only`, () => {
    test('leading zeros are removed from the field and the record', async ({ page }) => {
      await openActions(page);
      const f = await commit(page, id, '007');
      await expect(f).toHaveValue('7');
      expect((await rec(page))[key]).toBe(7);
    });

    test('empty becomes the default 0 in the field and the record', async ({ page }) => {
      await openActions(page);
      await commit(page, id, '5');
      const f = await commit(page, id, '');
      await expect(f).toHaveValue('0');
      expect((await rec(page))[key]).toBe(0);
    });

    test('the keys . e E + - , are blocked while typing', async ({ page }) => {
      await openActions(page);
      const f = page.locator('#' + id);
      await f.fill('');
      for (const k of ['.', 'e', 'E', '+', '-', ',']) await f.press(k);
      await f.press('4');
      await expect(f).toHaveValue('4');
    });

    test(`a value above ${max} is cut to ${max} in the field and the record`, async ({ page }) => {
      await openActions(page);
      const f = await commit(page, id, String(max * 10));
      await expect(f).toHaveValue(String(max));
      expect((await rec(page))[key]).toBe(max);
    });

    test('a negative pasted value becomes 0', async ({ page }) => {
      await openActions(page);
      const f = await commit(page, id, '-5');
      await expect(f).toHaveValue('0');
      expect((await rec(page))[key]).toBe(0);
    });
  });
}

test.describe('Radius: Max checkbox', () => {
  test('is above the Radius field, unchecked by default, and the new record has radiusMax false', async ({ page }) => {
    await openActions(page);
    const box = page.locator('#act-f-radiusMax');
    await expect(box).not.toBeChecked();
    expect((await rec(page)).radiusMax).toBe(false);
    const order = await page.evaluate(() => {
      const a = document.getElementById('act-f-radiusMax')!, r = document.getElementById('act-f-radius')!;
      return !!(a.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    expect(order).toBe(true);
  });

  test('checking it blocks the Radius field and shows the hint Max; the stored radius is kept', async ({ page }) => {
    await openActions(page);
    await commit(page, 'act-f-radius', '3');
    await page.locator('#act-f-radiusMax').check();
    const r = page.locator('#act-f-radius');
    await expect(r).toBeDisabled();
    await expect(r).toHaveValue('');
    await expect(r).toHaveAttribute('placeholder', 'Max');
    expect(await rec(page)).toMatchObject({ radiusMax: true, radius: 3 });
  });

  test('unchecking it brings the Radius field and its value back', async ({ page }) => {
    await openActions(page);
    await commit(page, 'act-f-radius', '3');
    await page.locator('#act-f-radiusMax').check();
    await page.locator('#act-f-radiusMax').uncheck();
    const r = page.locator('#act-f-radius');
    await expect(r).toBeEnabled();
    await expect(r).toHaveValue('3');
    expect(await rec(page)).toMatchObject({ radiusMax: false, radius: 3 });
  });

  test('the choice is in the autosave and comes back on re-render; an old record without the field reads as false', async ({ page }) => {
    await openActions(page);
    await page.locator('#act-f-radiusMax').check();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('actionsdb_autosave')!).actions.at(-1).radiusMax)).toBe(true);
    const old = await page.evaluate(() => { ActionsDB.load(JSON.stringify({ version: 1, actions: [{ id: 'old_one' }] })); return ActionsDB.getAll()[0].radiusMax; });
    expect(old).toBe(false);
  });
});

test.describe('Sprite Name: spaces', () => {
  test('spaces at the start and end are removed on leaving the field', async ({ page }) => {
    await openActions(page);
    const f = page.locator('#act-f-spriteName');
    await f.fill('  Action_Chop  ');
    await f.blur();
    await expect(f).toHaveValue('Action_Chop');
    expect((await rec(page)).spriteName).toBe('Action_Chop');
  });

  test('the record never keeps the outer spaces even before the field is left', async ({ page }) => {
    await openActions(page);
    await page.locator('#act-f-spriteName').fill(' Action_Chop ');
    expect((await rec(page)).spriteName).toBe('Action_Chop');
  });

  test('a space inside the name shows a warning next to the field and an orange frame', async ({ page }) => {
    await openActions(page);
    const f = page.locator('#act-f-spriteName');
    await f.fill('Action Chop');
    await expect(f).toHaveClass(/idfield-warn/);
    await expect(f.locator('xpath=following-sibling::span[contains(@class,"idfield-hint")]')).toContainText('space');
    await f.fill('Action_Chop');
    await expect(f).not.toHaveClass(/idfield-warn/);
  });
});

test.describe('Premium Price: max 1000000', () => {
  test('a higher value is corrected to 1000000 in the field and the record', async ({ page }) => {
    await openActions(page);
    const f = await commit(page, 'act-f-premiumPrice', '5000000');
    await expect(f).toHaveValue('1000000');
    expect((await rec(page)).premiumPrice).toBe(1000000);
  });

  test('1000000 itself is allowed and leading zeros go', async ({ page }) => {
    await openActions(page);
    const f = await commit(page, 'act-f-premiumPrice', '01000000');
    await expect(f).toHaveValue('1000000');
  });
});

test.describe('Price: no Gems', () => {
  test('no Price dropdown offers Gems', async ({ page }) => {
    await openActions(page);
    await page.locator('.hexdb-res-add:not([data-tags-add])').click();
    await expect(page.locator('select[data-price-idx] option', { hasText: 'Gems' })).toHaveCount(0);
  });

  test('+ Add Resource never adds Gems, however many rows', async ({ page }) => {
    await openActions(page);
    for (let i = 0; i < 10; i++) await page.locator('.hexdb-res-add:not([data-tags-add])').click();   // 1 + 10 rows = every type once
    const types = (await rec(page)).price.map((r: any) => r.type);
    expect(types).not.toContain('Gems');
    expect(new Set(types).size).toBe(types.length);
  });

  test('a stored Gems price row is dropped when the record is loaded; the other rows stay', async ({ page }) => {
    await openActions(page);
    const price = await page.evaluate(() => {
      ActionsDB.load(JSON.stringify({ version: 1, actions: [{ id: 'g', price: [{ type: 'Gold', amount: 5 }, { type: 'Gems', amount: 9 }] }] }));
      return ActionsDB.getAll()[0].price;
    });
    expect(price).toEqual([{ type: 'Gold', amount: 5 }]);
  });
});
