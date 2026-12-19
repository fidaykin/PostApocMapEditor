// QuestsModel (quests-model.js): the Level Up Quest record, pure. ClickUp 1an60e01vt5, decisions D-67..D-72.
import { test, expect } from '@playwright/test';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const Q = require('../quests-model.js');

test.describe('QuestsModel.normalize', () => {
  test('a blank quest is a Local Maps quest with Count 1 and Radius 1', () => {
    const q = Q.blank(3);
    expect(q).toMatchObject({ id: 'NewQuest_3', type: 'Local', logic: 'Maps', category: 'Universal', count: 1, radius: 1, availableTiles: [], negativeConditions: [] });
  });

  test('Count and Radius of a Local quest are whole numbers, an empty or 0 value becomes 1', () => {
    expect(Q.normalize({ type: 'Local', count: '25', radius: '2.4' })).toMatchObject({ count: 25, radius: 2 });
    expect(Q.normalize({ type: 'Local', count: '', radius: 0 })).toMatchObject({ count: 1, radius: 1 });
    expect(Q.normalize({ type: 'Local', count: 'abc' }).count).toBe(1);
  });

  test('a Global quest has no radius (always Max); Percent is 0..1 from the revealed tiles', () => {
    const c = Q.normalize({ type: 'Global', logic: 'Maps', count: 50, radius: 3 });
    expect(c.radius).toBeUndefined();
    expect(c.count).toBe(50);
    const p = Q.normalize({ type: 'Global', logic: 'Maps', isPercent: true, percent: 1.7, count: 9 });
    expect(p.percent).toBe(1);
    expect(p.count).toBeUndefined();
    expect(Q.normalize({ type: 'Global', logic: 'Maps', isPercent: true, percent: -1 }).percent).toBe(0);
  });

  test('lists drop blanks and repeats (any case); the ends of an id are trimmed', () => {
    const q = Q.normalize({ id: '  Q_1 ', availableTiles: ['Forest_1', ' ', 'forest_1', 'Plains'], negativeConditions: ['Infected', 'Infected'] });
    expect(q.id).toBe('Q_1');
    expect(q.availableTiles).toEqual(['Forest_1', 'Plains']);
    expect(q.negativeConditions).toEqual(['Infected']);
  });

  test('a Logic that does not belong to the Type falls back to Maps; other logics keep no condition fields', () => {
    expect(Q.normalize({ type: 'Local', logic: 'Income' }).logic).toBe('Maps');
    const g = Q.normalize({ type: 'Global', logic: 'Upgrades', count: 5, availableTiles: ['x'] });
    expect(g.logic).toBe('Upgrades');
    expect(g.count).toBeUndefined();
    expect(g.availableTiles).toBeUndefined();
  });

  test('does not change its input', () => {
    const src = { id: ' a ', availableTiles: ['x', 'x'] };
    Q.normalize(src);
    expect(src).toEqual({ id: ' a ', availableTiles: ['x', 'x'] });
  });
});

test.describe('QuestsModel rules', () => {
  test('availableFor: Universal for any kind, the others for their own kind only', () => {
    const q = (category: string) => Q.normalize({ category });
    expect(Q.availableFor(q('Universal'), 'Main')).toBe(true);
    expect(Q.availableFor(q('Main'), 'Main')).toBe(true);
    expect(Q.availableFor(q('Main'), 'Settlement')).toBe(false);
    expect(Q.availableFor(q('Settlements'), 'Settlement')).toBe(true);
    expect(Q.availableFor(q('Settlements'), 'Main')).toBe(false);
    expect(Q.availableFor(q('Mega'), 'MegaCity')).toBe(true);
    expect(Q.availableFor(q('Mega'), 'Settlement')).toBe(false);
  });

  test('problems: empty and duplicate ids are errors; a space inside and a missing key are warnings', () => {
    const list = [Q.normalize({ id: 'A', idDescription: 'quest_a', availableTiles: ['Forests'] }), Q.normalize({ id: 'a', idDescription: 'quest_a' }),
      Q.normalize({ id: 'B C', idDescription: 'nope' }), Q.normalize({ id: '', idDescription: '' }), Q.normalize({ id: 'D' })];
    const p = Q.problems(list, ['quest_a']);
    expect(p.find((x: any) => x.index === 1 && !x.warn)?.msg).toContain('already used');
    expect(p.find((x: any) => x.index === 2 && x.msg.includes('space'))?.warn).toBe(true);
    expect(p.find((x: any) => x.index === 2 && x.msg.includes('not in Keys'))?.warn).toBe(true);
    expect(p.find((x: any) => x.index === 3 && x.msg.includes('empty') && !x.warn)).toBeTruthy();
    expect(p.find((x: any) => x.index === 4 && x.msg.includes('ID_Description is empty'))?.warn).toBe(true);
    expect(p.some((x: any) => x.index === 0)).toBe(false);
  });

  test('a Maps quest with no Available Tiles warns that it can never be completed (Local count, Global count or percent)', () => {
    const w = (q: any) => Q.problems([Q.normalize({ id: 'X', idDescription: 'k', ...q })], ['k']).filter((x: any) => x.msg.includes('Available Tiles is empty'));
    expect(w({ type: 'Local', logic: 'Maps', count: 3 })).toHaveLength(1);
    expect(w({ type: 'Local', logic: 'Maps', count: 3 })[0].warn).toBe(true);
    expect(w({ type: 'Global', logic: 'Maps', isPercent: true, percent: 0.5 })).toHaveLength(1);
    expect(w({ type: 'Global', logic: 'Maps', count: 2 })).toHaveLength(1);
    expect(w({ type: 'Local', logic: 'Maps', count: 3, availableTiles: ['Forests'] })).toHaveLength(0);
    expect(w({ type: 'Global', logic: 'Income' })).toHaveLength(0);   // other logics are not described yet
  });

  test('with only Negative Quest Conditions set, the hint says it is the main condition instead of "can never be completed"', () => {
    const p = (q: any) => Q.problems([Q.normalize({ id: 'X', idDescription: 'k', type: 'Local', logic: 'Maps', count: 3, ...q })], ['k']).map((x: any) => x.msg);
    const only = p({ negativeConditions: ['Ruins'] });
    expect(only.some((m: string) => m.includes('Only Negative Quest Conditions'))).toBe(true);
    expect(only.some((m: string) => m.includes('Available Tiles is empty'))).toBe(false);
    expect(p({}).some((m: string) => m.includes('Available Tiles is empty'))).toBe(true);
  });

  test('a quest no Settlement level lists in Special gets a "Not used" warning, once Settlements exist', () => {
    const q = Q.normalize({ id: 'Q_1', idDescription: 'k', availableTiles: ['Forests'] });
    const unused = (stt: any) => Q.problems([q], ['k'], stt).filter((x: any) => x.msg.startsWith('Not used'));
    expect(unused(undefined)).toHaveLength(0);                 // Settlements not known: no judgement
    expect(unused([])).toHaveLength(0);                        // none loaded yet
    const rec = (special: any) => [{ id: 'Main', levels: [{ level: 1, special: [] }, { level: 2, special }] }];
    expect(unused(rec([]))).toHaveLength(1);
    expect(unused(rec(['other']))).toHaveLength(1);
    expect(unused(rec(['q_1']))).toHaveLength(0);              // any case
    expect(unused(rec('Q_1'))).toHaveLength(0);                // an old single string
  });

  test('usedBy finds a quest in the Special of every level, whether it is a string or a list', () => {
    const stt = [{ id: 'Main', levels: [{ level: 1, special: '' }, { level: 2, special: ['Q_1', 'Q_2'] }] },
      { id: 'Settlement', levels: [{ level: 1, special: 'q_1' }] }];
    expect(Q.usedBy(stt, 'Q_1')).toEqual([{ settlement: 'Main', level: 2 }, { settlement: 'Settlement', level: 1 }]);
    expect(Q.usedBy(stt, 'Q_9')).toEqual([]);
  });

  test('Unlocked Tiles and Locked Tiles are fixed entries that survive normalize in their lists', () => {
    expect(Q.UNLOCKED_TILES).toBe('Unlocked Tiles');
    expect(Q.LOCKED_TILES).toBe('Locked Tiles');
    const q = Q.normalize({ id: 'Q', availableTiles: ['Unlocked Tiles'], negativeConditions: ['Locked Tiles', 'locked tiles'], count: 3, radius: 2 });
    expect(q.availableTiles).toEqual(['Unlocked Tiles']);
    expect(q.negativeConditions).toEqual(['Locked Tiles']);   // the duplicate in another case is dropped, as for any id
  });

  test('the file round-trips and drops unknown junk', () => {
    const f = Q.toFile([Q.blank(1)]);
    expect(f.version).toBe(1);
    expect(Q.fromFile(f)).toEqual(f.quests);
    expect(Q.fromFile(null)).toEqual([]);
    expect(Q.fromFile({ quests: 'x' })).toEqual([]);
  });
});

test.describe('QuestsModel: roads, bridges and Settlements (1an60e02ymg, 1an60e02yhk, 1an60e02yjq)', () => {
  test('the fixed Available Tiles entries: roads and bridges for any quest, the Settlements counters for Global only', () => {
    expect(Q.fixedAvailable('Local')).toEqual(['Unlocked Tiles', 'Roads', 'Bridges', 'Road_1', 'Bridge_1']);
    expect(Q.fixedAvailable('Global')).toEqual(['Unlocked Tiles', 'Roads', 'Bridges', 'Road_1', 'Bridge_1',
      'Settlements Unlocked', 'Settlements Active', 'MegaCity Unlocked', 'MegaCity Active']);
  });

  test('the new entries survive normalize in Available Tiles', () => {
    const q = Q.normalize({ type: 'Global', logic: 'Maps', availableTiles: ['Roads', 'Bridge_1', 'Settlements Active'], count: 3 });
    expect(q.availableTiles).toEqual(['Roads', 'Bridge_1', 'Settlements Active']);
  });

  test('Global and Local both have a Settlements logic, with different fields (Local: Need Gold, 1an60e03gqq)', () => {
    expect(Q.LOGICS.Global).toContain('Settlements');
    expect(Q.LOGICS.Local).toContain('Settlements');
    expect(Q.normalize({ type: 'Local', logic: 'Settlements' })).toMatchObject({ logic: 'Settlements', needGold: 0 });
    expect(Q.normalize({ type: 'Local', logic: 'Income' }).logic).toBe('Maps');
  });

  test('Settlements, Levels Total off: Count and Needed level (default 1), Available Tiles is one of All / Settlements / Mega', () => {
    const q = Q.normalize({ type: 'Global', logic: 'Settlements', count: '', neededLevel: '3.4', totalLevelCount: 9, negativeConditions: ['Infected'] });
    expect(q).toMatchObject({ logic: 'Settlements', levelsTotal: false, count: 1, neededLevel: 3, availableTiles: ['All'] });
    expect(q.totalLevelCount).toBeUndefined();
    expect(q.negativeConditions).toBeUndefined();
    expect(q.radius).toBeUndefined();
    expect(Q.normalize({ type: 'Global', logic: 'Settlements', availableTiles: ['mega', 'x'] }).availableTiles).toEqual(['Mega']);
    expect(Q.normalize({ type: 'Global', logic: 'Settlements', availableTiles: ['Forest'] }).availableTiles).toEqual(['All']);
  });

  test('Settlements, Levels Total on: only Total Level Count (default 1)', () => {
    const q = Q.normalize({ type: 'Global', logic: 'Settlements', levelsTotal: true, count: 4, neededLevel: 2, totalLevelCount: '12' });
    expect(q).toMatchObject({ levelsTotal: true, totalLevelCount: 12 });
    expect(q.count).toBeUndefined();
    expect(q.neededLevel).toBeUndefined();
    expect(Q.normalize({ type: 'Global', logic: 'Settlements', levelsTotal: true }).totalLevelCount).toBe(1);
  });

  test('a Settlements quest raises no empty Available Tiles hint', () => {
    const q = Q.normalize({ id: 'S', idDescription: 'k', type: 'Global', logic: 'Settlements' });
    expect(Q.problems([q], ['k'])).toEqual([]);
  });
});

// Global Income / Resource Store (1an60e03gr9, 1an60e03grb) and Local Settlements (1an60e03gqq); D-76, D-77.
test.describe('QuestsModel: resource and tap-gold conditions', () => {
  test('Income and Resource Store keep a resource list: one row per resource, whole amounts, a typeless row dropped', () => {
    for (const logic of ['Income', 'Resource Store']) {
      const q = Q.normalize({ type: 'Global', logic, resources: [{ type: 'Food', amount: '1 200' }, { type: 'Food', amount: 5 }, { type: '', amount: 3 }, { type: 'Gold', amount: '-4,5x' }], count: 9 });
      expect(q.resources).toEqual([{ type: 'Food', amount: 1200 }, { type: 'Gold', amount: 45 }]);
      expect(q.count).toBeUndefined();
      expect(q.availableTiles).toBeUndefined();
    }
  });

  test('a quest switched to Income starts with one Gold row at 0; a list the user emptied stays empty', () => {
    expect(Q.normalize({ type: 'Global', logic: 'Income' }).resources).toEqual([{ type: 'Gold', amount: 0 }]);
    expect(Q.normalize({ type: 'Global', logic: 'Resource Store', resources: [] }).resources).toEqual([]);
  });

  test('wholeAmount: spaces dropped, 12.5 rounded, signs and letters removed, empty = 0, capped at int.MaxValue', () => {
    expect(Q.wholeAmount(' 1 000 ')).toBe(1000);
    expect(Q.wholeAmount('12,5')).toBe(13);
    expect(Q.wholeAmount('-7abc')).toBe(7);
    expect(Q.wholeAmount('')).toBe(0);
    expect(Q.wholeAmount(null)).toBe(0);
    expect(Q.wholeAmount('99999999999')).toBe(2147483647);
  });

  test('Local has the Settlements logic: Need Gold only, no Count / Radius / Levels', () => {
    expect(Q.LOGICS.Local).toEqual(['Maps', 'Settlements', 'Other']);
    const q = Q.normalize({ type: 'Local', logic: 'Settlements', needGold: ' 250 ', count: 3, radius: 4, levelsTotal: true, neededLevel: 2 });
    expect(q).toMatchObject({ type: 'Local', logic: 'Settlements', needGold: 250 });
    for (const k of ['count', 'radius', 'levelsTotal', 'neededLevel', 'availableTiles']) expect(q[k]).toBeUndefined();
    expect(Q.normalize({ type: 'Local', logic: 'Settlements', needGold: '' }).needGold).toBe(0);
  });

  test('Global Settlements is unchanged by the Local one', () => {
    expect(Q.normalize({ type: 'Global', logic: 'Settlements' })).toMatchObject({ availableTiles: ['All'], levelsTotal: false, count: 1, neededLevel: 1 });
  });

  test('problems: no resource, all zero, Gems and Need Gold 0 are flagged', () => {
    const p = (q: any) => Q.problems([Q.normalize({ id: 'X', idDescription: 'k', ...q })], ['k']).map((x: any) => ({ msg: x.msg, warn: !!x.warn }));
    expect(p({ type: 'Global', logic: 'Income', resources: [] })[0].msg).toContain('no resource');
    expect(p({ type: 'Global', logic: 'Income' })[0].msg).toContain('every amount is 0');
    expect(p({ type: 'Global', logic: 'Resource Store', resources: [{ type: 'Food', amount: 10 }] })).toEqual([]);
    const gems = p({ type: 'Global', logic: 'Resource Store', resources: [{ type: 'Gems', amount: 10 }] });
    expect(gems).toEqual([{ msg: 'Storage Resource: Gems cannot be a target.', warn: false }]);
    expect(p({ type: 'Local', logic: 'Settlements', needGold: 0 })[0].msg).toContain('Need Gold is 0');
    expect(p({ type: 'Local', logic: 'Settlements', needGold: 5 })).toEqual([]);
  });
});
