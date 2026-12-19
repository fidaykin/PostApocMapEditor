// quests-model.js - the Level Up Quest record (upgrade_quests.json, ClickUp 1an60e01vt5; decisions D-67..D-72). Pure: no DOM, no editor
// globals, loadable by the page (<script>) and by `require`.
//
// A Settlement Level Up Quest is a condition the player must meet before a Settlement (or the Main city) can go up a level. Levels name
// their quests in the Special field of Settlements -> Levels. Quests are common data (Base/Common), not per package.
//   type      Local (around ONE settlement, in a radius) | Global (the whole revealed map or the economy)
//   logic     what is checked: Maps (tiles and buildings), Income, Resource Store, Upgrades, Other. Only Maps has condition fields so far.
//   category  who can pick it in Special: Main | Universal | Settlements | Mega
//   count     Local: tiles/buildings needed in the radius. Global without isPercent: tiles/buildings needed on the revealed map.
//   percent   Global with isPercent: share 0..1 of the REVEALED tiles of the named kind (D-71)
//   radius    Local: >= 1 (default 1). Global: always Max, not stored.
//   availableTiles       hex ids / hex types / building ids / building types that count
//   negativeConditions   hex ids / building ids that must NOT be in the checked area (empty = none)
//                        availableTiles may also hold "Unlocked Tiles" (every revealed tile counts); negativeConditions "Locked Tiles" (no tile under fog)
//                        Roads / Bridges (all of the kind) and Road_1 / Bridge_1 (that tile id only) count roads and bridges (1an60e02ymg)
//                        Global Maps only: Settlements Unlocked / Active, MegaCity Unlocked / Active count found / connected Settlements (1an60e02yhk)
//   Global Settlements   levelsTotal false: count Settlements of at least neededLevel; true: the levels of the Active ones add up to totalLevelCount.
//                        availableTiles holds ONE of All | Settlements | Mega (1an60e02yjq). No Negative Conditions.
//   Global Income / Resource Store  resources [{ type, amount }]: the target Online Income per Turn (Income) or the amount held in the
//                        storage (Resource Store) of each listed resource; ALL of them must be met (D-76). One row per resource, no Gems.
//   Local Settlements    needGold: the Gold Per Tap the target Settlement pays out (Tap, Hold, modifiers) while the quest is active,
//                        a counter of its own per quest (D-77). Available Tiles is always All and Radius 0 (not stored).
//   idDescription        Keys id of the text shown to the player (D-72)
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  else root.QuestsModel = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const TYPES = ['Local', 'Global'];
  const LOGICS = { Local: ['Maps', 'Settlements', 'Other'], Global: ['Maps', 'Income', 'Resource Store', 'Upgrades', 'Settlements', 'Other'] };
  const CATEGORIES = ['Main', 'Universal', 'Settlements', 'Mega'];
  const MAX_INT = 2147483647;
  // Fixed entries (not ids) for the lists below: the state of the tiles in the radius. The game counts the revealed tiles for
  // Unlocked (Available Tiles) and keeps the quest open while a tile is still under fog for Locked (Negative Conditions).
  const UNLOCKED_TILES = 'Unlocked Tiles', LOCKED_TILES = 'Locked Tiles';
  // Roads and bridges: the two kinds, and the first road / bridge tile id (so a quest can count one id). Settlements: found (Unlocked) or
  // connected to the Main Settlement (Active); the Global Maps picker only.
  const ROADS = 'Roads', BRIDGES = 'Bridges', ROAD_1 = 'Road_1', BRIDGE_1 = 'Bridge_1';
  const SETTLEMENTS_UNLOCKED = 'Settlements Unlocked', SETTLEMENTS_ACTIVE = 'Settlements Active';
  const MEGACITY_UNLOCKED = 'MegaCity Unlocked', MEGACITY_ACTIVE = 'MegaCity Active';
  const SETTLEMENT_KINDS = ['All', 'Settlements', 'Mega'];
  // Resources a quest can ask for. No Gems (the premium currency is not a target); the same list as the Settlement level Price (1an60e01gkh).
  const RES_TYPES = ['Gold', 'Food', 'Lumber', 'Stone', 'Steel', 'Oil', 'Chips', 'Clay', 'Ore', 'Citrodium', 'UraniumBattery', 'Pollution'];
  const RES_LOGICS = ['Income', 'Resource Store'];   // Global logics whose condition is a resource list
  // Fixed entries of the Available Tiles picker for a quest type (they are not hex or building ids).
  const fixedAvailable = type => [UNLOCKED_TILES, ROADS, BRIDGES, ROAD_1, BRIDGE_1,
    ...(type === 'Global' ? [SETTLEMENTS_UNLOCKED, SETTLEMENTS_ACTIVE, MEGACITY_UNLOCKED, MEGACITY_ACTIVE] : [])];

  const str = v => String(v == null ? '' : v).trim();
  const int = (v, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? n : def; };
  // An amount is a whole number from 0 to int.MaxValue (the game reads an int). Spaces are dropped; "12.5" / "12,5" is rounded; every other
  // character that is not a digit (signs, letters, thousands separators) is removed; nothing left = 0.
  function wholeAmount(v) {
    const t = String(v == null ? '' : v).replace(/\s+/g, '');
    const n = /^\d+[.,]\d{1,2}$/.test(t) ? Math.round(Number(t.replace(',', '.'))) : Number(t.replace(/\D/g, ''));
    return Math.min(MAX_INT, Number.isFinite(n) ? n : 0);
  }
  // The rows of a resource list: one per resource (the first wins), whole amounts; a row without a type is dropped.
  function cleanResources(list) {
    const out = [];
    for (const r of Array.isArray(list) ? list : []) {
      const type = str(r && r.type);
      if (type && !out.some(x => x.type === type)) out.push({ type, amount: wholeAmount(r.amount) });
    }
    return out;
  }
  const whole = (v, def) => Math.min(MAX_INT, Math.max(1, int(v, def)));   // a count or radius is never below 1: empty or 0 becomes the default

  function cleanList(list) {
    const out = [];
    for (const v of Array.isArray(list) ? list : []) { const s = str(v); if (s && !out.some(x => x.toLowerCase() === s.toLowerCase())) out.push(s); }
    return out;
  }

  function typeOf(v) { return TYPES.find(t => t.toLowerCase() === str(v).toLowerCase()) || 'Local'; }

  function blank(n) {
    return normalize({ id: 'NewQuest_' + (n || 1), idDescription: '', type: 'Local', logic: 'Maps', category: 'Universal', spriteName: '',
      count: 1, radius: 1, availableTiles: [], negativeConditions: [], isPercent: false, percent: 1 });
  }

  // The record as stored: every field present and in range. Never mutates its input.
  function normalize(q) {
    q = q || {};
    const type = typeOf(q.type);
    const logic = LOGICS[type].find(l => l.toLowerCase() === str(q.logic).toLowerCase()) || 'Maps';
    const category = CATEGORIES.find(c => c.toLowerCase() === str(q.category).toLowerCase()) || 'Universal';
    const out = { id: str(q.id), idDescription: str(q.idDescription), type, logic, category, spriteName: str(q.spriteName) };
    if (logic === 'Maps') {
      out.availableTiles = cleanList(q.availableTiles);
      out.negativeConditions = cleanList(q.negativeConditions);
      if (type === 'Local') { out.count = whole(q.count, 1); out.radius = whole(q.radius, 1); }
      else {
        out.isPercent = q.isPercent === true;
        if (out.isPercent) { const p = Number(q.percent); out.percent = Number.isFinite(p) ? Math.min(1, Math.max(0, p)) : 1; }
        else out.count = whole(q.count, 1);
      }
    }
    else if (type === 'Global' && logic === 'Settlements') {
      const kind = SETTLEMENT_KINDS.find(k => k.toLowerCase() === str(cleanList(q.availableTiles)[0]).toLowerCase()) || 'All';
      out.availableTiles = [kind];
      out.levelsTotal = q.levelsTotal === true;
      if (out.levelsTotal) out.totalLevelCount = whole(q.totalLevelCount, 1);
      else { out.count = whole(q.count, 1); out.neededLevel = whole(q.neededLevel, 1); }
    }
    else if (type === 'Global' && RES_LOGICS.includes(logic)) {
      // No list given (a quest just switched to this logic): one Gold row to start from. A list the user emptied stays empty.
      out.resources = Array.isArray(q.resources) ? cleanResources(q.resources) : [{ type: 'Gold', amount: 0 }];
    }
    else if (type === 'Local' && logic === 'Settlements') out.needGold = wholeAmount(q.needGold);
    return out;
  }

  // Who can pick a quest for a Settlement kind: Universal for any; Main only for Main; Settlements for Settlement; Mega for MegaCity.
  function availableFor(q, kind) {
    return q.category === 'Universal' || (q.category === 'Main' && kind === 'Main') ||
      (q.category === 'Settlements' && kind === 'Settlement') || (q.category === 'Mega' && kind === 'MegaCity');
  }

  // An id with a space in the middle is only warned about; the ends are trimmed by normalize (as in the other editors).
  // `settlements` (optional): the Settlements records; with some, a quest no level lists in Special gets a warning.
  function problems(list, keyIds, settlements) {
    const out = [], seen = new Map(), keys = keyIds ? new Set(keyIds) : null;
    const checkUse = Array.isArray(settlements) && settlements.length > 0;
    (list || []).forEach((q, i) => {
      if (!q.id) out.push({ index: i, id: q.id, msg: 'Quest id is empty.' });
      else {
        if (/\s/.test(q.id)) out.push({ index: i, id: q.id, msg: `Id "${q.id}" has a space inside.`, warn: true });
        const k = q.id.toLowerCase();
        if (seen.has(k)) out.push({ index: i, id: q.id, msg: `Id "${q.id}" is already used by another quest.` });
        seen.set(k, i);
      }
      if (!q.idDescription) out.push({ index: i, id: q.id, msg: 'ID_Description is empty: the player would see no text.', warn: true });
      else if (keys && !keys.has(q.idDescription)) out.push({ index: i, id: q.id, msg: `ID_Description "${q.idDescription}" is not in Keys.`, warn: true });
      // A Maps quest that counts nothing: the game finds 0 of 0 named tiles, so it can never be completed and would block the level up for good.
      const needsTiles = q.logic === 'Maps' && (q.isPercent ? q.percent > 0 : q.count > 0);
      if (needsTiles && !(q.availableTiles || []).length) {
        // Only Negative Quest Conditions set: it is the quest's main condition (nothing to count; done while none of them stands in the radius).
        if ((q.negativeConditions || []).length)
          out.push({ index: i, id: q.id, msg: 'Only Negative Quest Conditions is set: it is the main condition of this quest, which is complete while none of them stands in the radius.', warn: true });
        else
          out.push({ index: i, id: q.id, msg: 'Available Tiles is empty: nothing can be counted, so this quest can never be completed.', warn: true });
      }
      if (q.logic === 'Income' || q.logic === 'Resource Store') {
        const rows = q.resources || [], what = q.logic === 'Income' ? 'Target Income per Turn' : 'Storage Resource';
        if (!rows.length) out.push({ index: i, id: q.id, msg: `${what} has no resource: nothing is checked, the quest is complete at once.`, warn: true });
        else if (rows.every(r => !r.amount)) out.push({ index: i, id: q.id, msg: `${what}: every amount is 0, the quest is complete at once.`, warn: true });
        if (rows.some(r => r.type === 'Gems')) out.push({ index: i, id: q.id, msg: `${what}: Gems cannot be a target.` });
      }
      if (q.type === 'Local' && q.logic === 'Settlements' && !q.needGold)
        out.push({ index: i, id: q.id, msg: 'Need Gold is 0: the quest is complete at once.', warn: true });
      if (checkUse && q.id && !usedBy(settlements, q.id).length)
        out.push({ index: i, id: q.id, msg: 'Not used: no Settlement level lists this quest in Special.', warn: true });
    });
    return out;
  }

  // Where a quest is used: [{ settlement, level }] from the Special field of every level (a string or a list of ids).
  function usedBy(settlements, questId) {
    const out = [], want = str(questId).toLowerCase();
    for (const s of settlements || []) for (const lv of s.levels || []) {
      const ids = Array.isArray(lv.special) ? lv.special : str(lv.special) ? [lv.special] : [];
      if (ids.some(x => str(x).toLowerCase() === want)) out.push({ settlement: s.id, level: lv.level });
    }
    return out;
  }

  function toFile(list) { return { version: 1, quests: (list || []).map(normalize) }; }
  function fromFile(data) { return Array.isArray(data && data.quests) ? data.quests.map(normalize) : []; }

  return { TYPES, LOGICS, CATEGORIES, UNLOCKED_TILES, LOCKED_TILES, ROADS, BRIDGES, ROAD_1, BRIDGE_1, SETTLEMENTS_UNLOCKED, SETTLEMENTS_ACTIVE, MEGACITY_UNLOCKED, MEGACITY_ACTIVE, SETTLEMENT_KINDS, RES_TYPES, RES_LOGICS, wholeAmount, fixedAvailable, blank, normalize, availableFor, problems, usedBy, toFile, fromFile };
}));
