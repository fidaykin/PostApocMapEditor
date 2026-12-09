import { test, expect, Page } from '@playwright/test';
import { openEditor } from './helpers';

// ClickUp 1an60e001w2: the Price block of Actions already refuses the same resource twice (1an60dzzvbr). The resource blocks of
// the Hex and Building editors (Destroy Income / Cost, Price, Income Per Tap / Per Turn / Constant, Spend Constant, Bonuses, ...)
// did not: you could add Gold three times with different amounts. "+ Add Resource" now starts on the first type no row uses
// (Gold first), every dropdown disables the types the OTHER rows use, and the button is disabled once every type is taken.

type Editor = { name: string; mode: string; add: string; last: string };
const EDITORS: Editor[] = [
  { name: 'Hex DB', mode: 'hex', add: 'HexDB.add()', last: 'HexDB.getAll()' },
  { name: 'Building DB', mode: 'buildings', add: 'BldDB.add()', last: 'BldDB.getAll()' },
];

async function open(page: Page, e: Editor) {
  await openEditor(page);
  await page.evaluate((x) => { App.setMode(x.mode); }, e);
  await page.evaluate((x) => { (0, eval)(x.add); }, e);
}
const rows = (page: Page, e: Editor, field: string) =>
  page.evaluate(({ last, field }) => { const a = (0, eval)(last); return (a[a.length - 1][field] || []).map((r: any) => r.type); }, { last: e.last, field });
// The sections are collapsed by default, so click through the DOM instead of through the pointer.
const add = (page: Page, field: string) => page.locator(`.hexdb-res-add[data-res-field="${field}"]`).dispatchEvent('click');
const sel = (page: Page, field: string, i: number) => page.locator(`select[data-res-field="${field}"][data-res-index="${i}"]`);

for (const e of EDITORS) {
  test.describe(`${e.name}: a resource block refuses the same resource twice (1an60e001w2)`, () => {
    test('+ Add Resource starts on Gold, then on the first type not already in the list', async ({ page }) => {
      await open(page, e);
      const before = await rows(page, e, 'incomePerTurn');
      await add(page, 'incomePerTurn');
      await add(page, 'incomePerTurn');
      await add(page, 'incomePerTurn');
      const t = await rows(page, e, 'incomePerTurn');
      // Gold when no row has it yet, else the first type that is free; never a repeat
      if (!before.includes('Gold')) expect(t[before.length]).toBe('Gold');
      expect(new Set(t).size).toBe(t.length);
      expect(t.length).toBe(before.length + 3);
    });

    test('the Spend list also starts on Gold (not on its first entry), and never repeats a type', async ({ page }) => {
      await open(page, e);
      const before = await rows(page, e, 'incomeConstant');   // a new record may already carry a row here
      await add(page, 'incomeConstant');
      await add(page, 'incomeConstant');
      const t = await rows(page, e, 'incomeConstant');
      if (!before.includes('Gold')) expect(t[before.length]).toBe('Gold');
      expect(new Set(t).size).toBe(t.length);
    });

    test("a type used by another row is disabled in a row's dropdown; its own stays enabled", async ({ page }) => {
      await open(page, e);
      await add(page, 'incomePerTurn');
      await add(page, 'incomePerTurn');
      const [a, b] = await rows(page, e, 'incomePerTurn');
      const row0 = sel(page, 'incomePerTurn', 0), row1 = sel(page, 'incomePerTurn', 1);
      await expect(row0.locator('option', { hasText: new RegExp(`^${a}$`) })).toBeEnabled();
      await expect(row0.locator('option', { hasText: new RegExp(`^${b}$`) })).toBeDisabled();
      await expect(row1.locator('option', { hasText: new RegExp(`^${b}$`) })).toBeEnabled();
      await expect(row1.locator('option', { hasText: new RegExp(`^${a}$`) })).toBeDisabled();
    });

    test("changing a row's type frees the old one for the other rows", async ({ page }) => {
      await open(page, e);
      await add(page, 'incomePerTurn');
      await add(page, 'incomePerTurn');
      const [, b] = await rows(page, e, 'incomePerTurn');
      await sel(page, 'incomePerTurn', 1).evaluate((el: HTMLSelectElement) => { el.value = 'Stone'; el.dispatchEvent(new Event('change', { bubbles: true })); });
      expect((await rows(page, e, 'incomePerTurn'))[1]).toBe('Stone');
      await expect(sel(page, 'incomePerTurn', 0).locator('option', { hasText: new RegExp(`^${b}$`) })).toBeEnabled();
      await expect(sel(page, 'incomePerTurn', 0).locator('option', { hasText: /^Stone$/ })).toBeDisabled();
    });

    test('once every type is in the list the button is disabled and no duplicate can be added', async ({ page }) => {
      await open(page, e);
      const btn = page.locator('.hexdb-res-add[data-res-field="incomePerTurn"]');
      for (let i = 0; i < 40 && await btn.isEnabled(); i++) await btn.dispatchEvent('click');
      await expect(btn).toBeDisabled();
      const t = await rows(page, e, 'incomePerTurn');
      expect(t.length).toBeGreaterThan(5);
      expect(new Set(t).size).toBe(t.length);
    });

    test('two blocks are independent: the same resource may stand in Per Turn and in Constant', async ({ page }) => {
      await open(page, e);
      const before = await rows(page, e, 'incomeConstant');
      await add(page, 'incomePerTurn');
      await add(page, 'incomeConstant');
      expect((await rows(page, e, 'incomePerTurn')).includes('Gold')).toBe(true);
      expect((await rows(page, e, 'incomeConstant')).slice(before.length)[0]).toBe('Gold');
    });
  });
}
