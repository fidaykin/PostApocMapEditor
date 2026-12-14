// settlements-model.js: the Settlements DB record (ClickUp 1an60dzyx9t, decisions D-52..D-57). Pure: required directly.
import { test, expect } from '@playwright/test';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const M = require('../settlements-model.js');

test.describe('blank records', () => {
  test('a new Settlement has level 1 with the default price (1000 Gold) and no footprint change', () => {
    const s = M.blankSettlement('Settlement');
    expect(s).toMatchObject({ id: '', type: 'Settlement', package: 'postapoc', startLevel: 1, maxLevel: 1, filterCategory: 'FilterSettlement' });
    expect(s.levels).toHaveLength(1);
    expect(s.levels[0]).toMatchObject({ level: 1, price: [{ type: 'Gold', amount: 1000 }], changeFootprint: false, occupiedOffsets: [], changeType: '', special: [] });
  });

  test('the filter follows the type', () => {
    expect(M.blankSettlement('Main').filterCategory).toBe('FilterMainSettlement');
    expect(M.blankSettlement('MegaCity').filterCategory).toBe('FilterMegaCity');
  });

  test('Add Level copies the price of the previous level and numbers it +1', () => {
    const s = M.blankSettlement('Settlement');
    s.maxLevel = 3;
    s.levels[0].price = [{ type: 'Gold', amount: 500 }, { type: 'Stone', amount: 20 }];
    expect(M.addLevel(s)).toBe(true);
    expect(s.levels[1]).toMatchObject({ level: 2, price: [{ type: 'Gold', amount: 500 }, { type: 'Stone', amount: 20 }], changeFootprint: false });
    expect(s.levels[1].price).not.toBe(s.levels[0].price);
  });

  test('Add Level refuses to pass Max Level', () => {
    const s = M.blankSettlement('Settlement');
    s.maxLevel = 1;
    expect(M.addLevel(s)).toBe(false);
    expect(s.levels).toHaveLength(1);
  });
});

test.describe('Max Level / Start Level', () => {
  test('raising Max Level keeps every existing level; lowering it below the level count is refused', () => {
    const s = M.blankSettlement('Settlement');
    s.maxLevel = 3; M.addLevel(s); M.addLevel(s);
    s.levels[1].price = [{ type: 'Gold', amount: 7 }];
    expect(M.setMaxLevel(s, 10)).toBe(true);
    expect(s.maxLevel).toBe(10);
    expect(s.levels[1].price).toEqual([{ type: 'Gold', amount: 7 }]);
    expect(M.setMaxLevel(s, 2)).toBe(false);          // 3 levels exist
    expect(s.maxLevel).toBe(10);
  });

  test('values are whole numbers > 0 and Start Level <= Max Level', () => {
    const s = M.blankSettlement('Settlement');
    expect(M.setMaxLevel(s, 0)).toBe(false);
    expect(M.setMaxLevel(s, 2.6)).toBe(true);
    expect(s.maxLevel).toBe(3);
    expect(M.setStartLevel(s, 5)).toBe(false);        // above Max Level
    expect(M.setStartLevel(s, 2)).toBe(true);
    expect(s.startLevel).toBe(2);
    expect(M.setMaxLevel(s, 1)).toBe(false);          // would sit below Start Level
  });
});

test.describe('normalize', () => {
  test('keeps only known fields, clamps numbers, drops empty resources and repeated ones', () => {
    const n = M.normalize({
      id: ' Town ', textId: ' k ', type: 'Nonsense', startLevel: -3, maxLevel: 2.4, spriteName: 'old', buildCostGold: 5,
      levels: [{ level: 9, price: [{ type: 'Gold', amount: -5 }, { type: 'Gold', amount: 9 }, { type: 'Stone', amount: 2.7 }], occupiedOffsets: ['N', 'X', 'N'], changeFootprint: 1, changeType: 'MegaCity', special: [' q1 ', 'Q1', ''] }],
    });
    expect(n.id).toBe('Town');
    expect(n.textId).toBe('k');
    expect(n.type).toBe('Settlement');
    expect(n).not.toHaveProperty('spriteName');
    expect(n).not.toHaveProperty('buildCostGold');
    expect(n.maxLevel).toBe(2);
    expect(n.startLevel).toBe(1);
    expect(n.levels[0].level).toBe(1);                         // renumbered 1..n
    expect(n.levels[0].price).toEqual([{ type: 'Gold', amount: 0 }, { type: 'Stone', amount: 3 }]);   // first Gold kept, amount clamped
    expect(n.levels[0].occupiedOffsets).toEqual(['N']);        // unknown direction and repeat dropped
  });

  test('level 1 never changes footprint or type (it is the base)', () => {
    const n = M.normalize({ id: 'A', type: 'Settlement', maxLevel: 2, levels: [{ changeFootprint: true, changeType: 'MegaCity' }, { changeFootprint: true, occupiedOffsets: ['S'], changeType: 'MegaCity' }] });
    expect(n.levels[0].changeFootprint).toBe(false);
    expect(n.levels[0].changeType).toBe('');
    expect(n.levels[1]).toMatchObject({ changeFootprint: true, occupiedOffsets: ['S'], changeType: 'MegaCity' });
  });

  test('Change Type needs Change Footprint, and only a Settlement can change type; Special is for Main and Settlement', () => {
    const a = M.normalize({ id: 'A', type: 'Settlement', maxLevel: 2, levels: [{}, { changeFootprint: false, changeType: 'MegaCity', special: 'q' }] });
    expect(a.levels[1].changeType).toBe('');
    expect(a.levels[1].special).toEqual(['q']);
    const b = M.normalize({ id: 'B', type: 'MegaCity', maxLevel: 2, levels: [{}, { changeFootprint: true, changeType: 'Settlement' }] });
    expect(b.levels[1].changeType).toBe('');
    const c = M.normalize({ id: 'C', type: 'Main', maxLevel: 2, levels: [{}, { special: 'q7' }] });
    expect(c.levels[1].special).toEqual(['q7']);   // an old single string becomes a one-item list
    const d = M.normalize({ id: 'D', type: 'Settlement', maxLevel: 2, levels: [{}, { special: ['a', 'A', ' b '], premiumPrice: 30 }] });
    expect(d.levels[1].special).toEqual(['a', 'b']);   // Settlement keeps quests and the skip price
    expect(d.levels[1].premiumPrice).toBe(30);
    const e = M.normalize({ id: 'E', type: 'MegaCity', maxLevel: 2, levels: [{}, { special: ['a'], premiumPrice: 30 }] });
    expect(e.levels[1].special).toEqual([]);
    expect(e.levels[1].premiumPrice).toBe(0);
  });

  test('a level without changeFootprint stores no offsets', () => {
    const n = M.normalize({ id: 'A', type: 'Settlement', maxLevel: 2, levels: [{ occupiedOffsets: ['N'] }, { changeFootprint: false, occupiedOffsets: ['S'] }] });
    expect(n.levels[0].occupiedOffsets).toEqual(['N']);        // level 1 holds the base footprint
    expect(n.levels[1].occupiedOffsets).toEqual([]);
  });

  test('a record with no levels gets level 1', () => {
    expect(M.normalize({ id: 'A' }).levels).toHaveLength(1);
  });

  test('is idempotent', () => {
    const a = M.normalize({ id: 'A', type: 'Main', maxLevel: 3, levels: [{ price: [{ type: 'Gold', amount: 3 }] }, { price: [] }, { changeFootprint: true, occupiedOffsets: ['N', 'S'] }] });
    expect(M.normalize(a)).toEqual(a);
  });
});

test.describe('legacy settlement_database.json', () => {
  const legacy = {
    id: 'Old_City', textId: 'old_city', spriteName: 'x', settlementType: 'Main Settlement', biome: 'Winter', filterCategory: 'FilterSettlement',
    startLevel: 1, maxLevel: 2, buildCostGold: 100, buildCostGems: 0,
    levels: [
      { level: 1, upgradePriceGold: 400, upgradePriceGems: 0, upgradeCondition: '', transformTo: '', unlockList: '', unlockBuildings: '' },
      { level: 2, upgradePriceGold: 900, upgradePriceGems: 3, upgradeCondition: 'forest 5', transformTo: '', unlockList: '', unlockBuildings: '' },
    ],
  };

  test('migrates to the new format (type, price list, package)', () => {
    const n = M.migrate(legacy);
    expect(n).toMatchObject({ id: 'Old_City', textId: 'old_city', type: 'Main', biome: 'Winter', package: 'postapoc', filterCategory: 'FilterMainSettlement', startLevel: 1, maxLevel: 2 });
    expect(n.levels[0].price).toEqual([{ type: 'Gold', amount: 400 }]);
    expect(n.levels[1].price).toEqual([{ type: 'Gold', amount: 900 }, { type: 'Gems', amount: 3 }]);
    expect(n).not.toHaveProperty('settlementType');
    expect(n).not.toHaveProperty('levels.0.upgradePriceGold');
  });

  test('a record already in the new format is only normalized', () => {
    const fresh = M.blankSettlement('Settlement'); fresh.id = 'New_1';
    expect(M.migrate(fresh)).toEqual(M.normalize(fresh));
  });

  test('type names are read loosely', () => {
    expect(M.migrate({ id: 'a', settlementType: 'MegaCity', levels: [] }).type).toBe('MegaCity');
    expect(M.migrate({ id: 'a', settlementType: 'mega city', levels: [] }).type).toBe('MegaCity');
    expect(M.migrate({ id: 'a', settlementType: '', levels: [] }).type).toBe('Settlement');
  });
});

test.describe('footprint of a level', () => {
  test('level 1 holds the base; a level that does not change it inherits the nearest earlier change', () => {
    const s = M.normalize({ id: 'A', type: 'Settlement', maxLevel: 6, levels: [
      { occupiedOffsets: ['N'] }, {}, { changeFootprint: true, occupiedOffsets: ['N', 'S'] }, {}, { changeFootprint: true, occupiedOffsets: [] }, {},
    ] });
    expect(M.footprintAt(s, 1)).toEqual(['N']);
    expect(M.footprintAt(s, 2)).toEqual(['N']);
    expect(M.footprintAt(s, 3)).toEqual(['N', 'S']);
    expect(M.footprintAt(s, 4)).toEqual(['N', 'S']);
    expect(M.footprintAt(s, 5)).toEqual([]);                    // changed back to a single tile
    expect(M.footprintAt(s, 6)).toEqual([]);
  });

  test('a level beyond the defined ones uses the last footprint; level 0 or less the first', () => {
    const s = M.normalize({ id: 'A', maxLevel: 5, levels: [{ occupiedOffsets: ['NE'] }] });
    expect(M.footprintAt(s, 5)).toEqual(['NE']);
    expect(M.footprintAt(s, 0)).toEqual(['NE']);
    expect(M.footprintAt(s, -4)).toEqual(['NE']);
  });
});

test.describe('delete guards', () => {
  const rec = (id: string, type: string) => ({ ...M.blankSettlement(type), id });

  test('the last Main Settlement cannot be deleted', () => {
    const list = [rec('M', 'Main'), rec('S1', 'Settlement')];
    expect(M.canDelete(list, 0).ok).toBe(false);
    expect(M.canDelete(list, 0).reason).toMatch(/Main/);
  });

  test('the last base Settlement record cannot be deleted either (all ordinary settlements read it)', () => {
    const list = [rec('M', 'Main'), rec('S1', 'Settlement')];
    expect(M.canDelete(list, 1).ok).toBe(false);
  });

  test('with another record of the same type the delete is fine', () => {
    const list = [rec('M', 'Main'), rec('S1', 'Settlement'), rec('S2', 'Settlement'), rec('G', 'MegaCity')];
    expect(M.canDelete(list, 1).ok).toBe(true);
    expect(M.canDelete(list, 3).ok).toBe(true);                // a MegaCity is not required
  });
});

test.describe('problems', () => {
  test('only one Main Settlement; ids unique and set', () => {
    const a = { ...M.blankSettlement('Main'), id: 'M1' }, b = { ...M.blankSettlement('Main'), id: 'M2' }, c = { ...M.blankSettlement('Settlement'), id: 'M1' };
    const p = M.problems([a, b, c]);
    expect(p.some((x: any) => /one Main/i.test(x.msg))).toBe(true);
    expect(p.some((x: any) => /twice|duplicate|already/i.test(x.msg) && x.id === 'M1')).toBe(true);
    expect(M.problems([{ ...M.blankSettlement('Main'), id: '' }]).some((x: any) => /id/i.test(x.msg))).toBe(true);
  });
});

test.describe('what a level unlocks (information only)', () => {
  const blds = [
    { id: 'Farm_1', package: 'postapoc', minLevel: 1 }, { id: 'Mine_1', package: 'postapoc', minLevel: 3 },
    { id: 'Hs_Mine_1', package: 'hs', minLevel: 3 }, { id: 'Gate_1', package: 'postapoc', minLevel: 5 },
  ];
  const acts = [{ id: 'Chop', minLevel: 3 }, { id: 'Burn', minLevel: 0 }, { id: 'Dig', minLevel: 5 }];

  test('lists the buildings and actions whose Min Level equals the level, buildings grouped by package', () => {
    const u = M.unlocksAt(3, { buildings: blds, actions: acts });
    expect(u.buildings).toEqual({ postapoc: ['Mine_1'], hs: ['Hs_Mine_1'] });
    expect(u.actions).toEqual(['Chop']);
  });

  test('nothing unlocks at a level no record names', () => {
    expect(M.unlocksAt(4, { buildings: blds, actions: acts })).toEqual({ buildings: {}, actions: [], upgrades: [] });
  });

  test('missing lists are fine', () => {
    expect(M.unlocksAt(3, {})).toEqual({ buildings: {}, actions: [], upgrades: [] });
  });
});

test.describe('the published file', () => {
  test('toFile wraps the records, normalized, in { version: 1, settlements }', () => {
    const s = M.blankSettlement('Main'); s.id = 'M';
    const f = M.toFile([s]);
    expect(f.version).toBe(1);
    expect(f.settlements).toEqual([M.normalize(s)]);
  });

  test('unlocksAt: an optional package keeps only that package\'s buildings; no package keeps all', () => {
    const blds = [{ id: 'A', package: 'postapoc', minLevel: 2 }, { id: 'B', package: 'hs', minLevel: 2 }, { id: 'C', minLevel: 2 }];
    expect(Object.keys(M.unlocksAt(2, { buildings: blds }).buildings).sort()).toEqual(['hs', 'postapoc']);
    expect(M.unlocksAt(2, { buildings: blds }, 'hs').buildings).toEqual({ hs: ['B'] });
    expect(M.unlocksAt(2, { buildings: blds }, 'postapoc').buildings).toEqual({ postapoc: ['A', 'C'] });   // no package = postapoc
    expect(M.unlocksAt(2, { buildings: blds }, '').buildings.hs).toEqual(['B']);
  });
});
