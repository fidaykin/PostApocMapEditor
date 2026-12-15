import { test, expect } from '@playwright/test';
import { readFileSync } from 'fs';
import { join } from 'path';
import { openEditor } from './helpers';

// The Hex DB record fields are listed in docs/contracts/hex-record.json, a copy of the file in the game repo
// (IdleCityBuilder/docs/contracts). The game has a test against the same file: a field added on one side without
// the contract fails CI there, instead of being saved by the editor and silently ignored by the game.
const contract = JSON.parse(readFileSync(join(__dirname, '..', 'docs', 'contracts', 'hex-record.json'), 'utf8'));
const names: string[] = contract.fields.map((f: any) => f.name);

test.describe('Hex record contract', () => {
  test('a new record has only fields the contract lists, and every "blank" field of the contract', async ({ page }) => {
    await openEditor(page);
    const keys: string[] = await page.evaluate(() => Object.keys(HexDB.blankRecord()));
    expect(keys.filter(k => !names.includes(k)), 'fields the editor writes that the contract does not list').toEqual([]);
    const blank = contract.fields.filter((f: any) => f.editor === 'blank').map((f: any) => f.name);
    expect(blank.filter((n: string) => !keys.includes(n)), 'contract "blank" fields a new record lacks').toEqual([]);
  });

  test('the contract has no duplicates, and every "ignored" field says why', () => {
    expect(new Set(names).size).toBe(names.length);
    for (const f of contract.fields) {
      expect(['read', 'ignored']).toContain(f.game);
      if (f.game === 'ignored') expect(f.note, `${f.name} needs a note`).toBeTruthy();
    }
  });
});
