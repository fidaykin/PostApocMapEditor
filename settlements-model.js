// settlements-model.js - the Settlements DB record (settlements.json, ClickUp 1an60dzyx9t; decisions D-52..D-57). Pure: no DOM,
// no editor globals, loadable by the page (<script>) and by `require`.
//
// One record per Settlement kind (Main / Settlement / MegaCity). Levels hold the price of the NEXT level up, the footprint and
// the type change. Art is NOT here: it lives in settlement_sprites.json (D-56). `special` is the list of Level Up Quest ids a level needs (Main and Settlement only; D-67..D-72; an old
// single string becomes a one-item list); `premiumPrice` is the Gem price that skips what Special asks for (1an60e01gm2), ignored by the game too.
// 1an60e01gmd: `tapCapacity` / `tapRegen` (the tap meter and what it regains per turn) and the resource lists `incomePerTap`,
// `incomePerTurn`, `spendConstant`; the game does not read them yet. Footprint directions are the Hex editor's (NW N NE SW S SE around the anchor tile).
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  else root.SettlementsModel = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const TYPES = ['Main', 'Settlement', 'MegaCity'];
  const FILTER = { Main: 'FilterMainSettlement', Settlement: 'FilterSettlement', MegaCity: 'FilterMegaCity' };
  const DIRS = ['NW', 'N', 'NE', 'SW', 'S', 'SE'];
  const MAX_LEVEL = 1000;
  const MAX_PREMIUM = 1000000;   // as the Premium Price of Buildings and Actions
  const MAX_INT = 2147483647;    // the game reads an int
  const RES_LISTS = ['incomePerTap', 'incomePerTurn', 'spendConstant'];
  const DEFAULT_PRICE = () => [{ type: 'Gold', amount: 1000 }];

  const int = (v, def = 0) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? n : def; };
  const str = v => String(v == null ? '' : v).trim();

  function typeOf(v) {
    const s = String(v == null ? '' : v).toLowerCase().replace(/[^a-z]/g, '');
    if (s.includes('mega')) return 'MegaCity';
    if (s.includes('main')) return 'Main';
    return 'Settlement';
  }

  function cleanPrice(rows) {
    const seen = new Set(), out = [];
    for (const r of Array.isArray(rows) ? rows : []) {
      const type = str(r && r.type);
      if (!type || seen.has(type)) continue;                 // one resource per row (as in the other editors)
      seen.add(type);
      out.push({ type, amount: Math.max(0, int(r.amount, 0)) });
    }
    return out;
  }

  function cleanOffsets(list) {
    const out = [];
    for (const d of Array.isArray(list) ? list : []) if (DIRS.includes(d) && !out.includes(d)) out.push(d);
    return out;
  }

  const whole = v => Math.min(MAX_INT, Math.max(0, int(v)));

  // The tap and economy fields of a level; a missing one is 0 or an empty list.
  function economy(lv) {
    const out = { tapCapacity: whole(lv.tapCapacity), tapRegen: whole(lv.tapRegen) };
    for (const key of RES_LISTS) out[key] = cleanPrice(lv[key]);
    return out;
  }

  // Special: a list of quest ids (an old single string is read as one id; blanks and case-insensitive repeats dropped).
  function questIds(v) {
    const src = Array.isArray(v) ? v : v ? [v] : [], seen = new Set(), out = [];
    for (const x of src) { const id = str(x); if (id && !seen.has(id.toLowerCase())) { seen.add(id.toLowerCase()); out.push(id); } }
    return out;
  }

  function blankLevel(n, prev) {
    return {
      level: n,
      price: prev ? cleanPrice(prev.price) : DEFAULT_PRICE(),
      changeFootprint: false, occupiedOffsets: [], changeType: '', special: [], premiumPrice: 0,
      ...economy(prev || {}),
    };
  }

  function blankSettlement(type) {
    const t = TYPES.includes(type) ? type : 'Settlement';
    return {
      id: '', textId: '', package: 'postapoc', type: t, biome: 'Summer', filterCategory: FILTER[t],
      startLevel: 1, maxLevel: 1, levels: [blankLevel(1)],
    };
  }

  // The one place that decides what a stored record may hold. Keys come out in a fixed order; normalizing twice changes nothing.
  function normalize(rec) {
    const r = rec || {};
    const type = TYPES.includes(r.type) ? r.type : typeOf(r.type);
    const src = Array.isArray(r.levels) && r.levels.length ? r.levels : [{}];
    const levels = src.map((l, i) => {
      const lv = l || {};
      const first = i === 0;
      const footprint = type !== 'MegaCity';   // a MegaCity has no footprint settings
      const changeFootprint = footprint && !first && !!lv.changeFootprint;
      const offsets = footprint && (first || changeFootprint) ? cleanOffsets(lv.occupiedOffsets) : [];
      return {
        level: i + 1,
        price: lv.price === undefined ? DEFAULT_PRICE() : cleanPrice(lv.price),
        changeFootprint,
        occupiedOffsets: offsets,
        changeType: changeFootprint && type === 'Settlement' && lv.changeType === 'MegaCity' ? 'MegaCity' : '',
        special: type !== 'MegaCity' ? questIds(lv.special) : [],
        premiumPrice: type !== 'MegaCity' ? Math.min(MAX_PREMIUM, Math.max(0, int(lv.premiumPrice))) : 0,
        ...economy(lv),
      };
    });
    const maxLevel = Math.min(MAX_LEVEL, Math.max(int(r.maxLevel, 1), levels.length, 1));
    const startLevel = Math.min(maxLevel, Math.max(1, int(r.startLevel, 1)));
    return {
      id: str(r.id), textId: str(r.textId), package: str(r.package) || 'postapoc', type,
      biome: str(r.biome) || 'Summer', filterCategory: FILTER[type], startLevel, maxLevel, levels,
    };
  }

  // settlement_database.json (the old local-only format) -> the new one; a record already in the new format is only normalized.
  function migrate(rec) {
    const r = rec || {};
    if (!('settlementType' in r) && !(Array.isArray(r.levels) && r.levels.some(l => l && 'upgradePriceGold' in l))) return normalize(r);
    const levels = (Array.isArray(r.levels) ? r.levels : []).map(l => {
      const price = [];
      if (int(l && l.upgradePriceGold) > 0) price.push({ type: 'Gold', amount: int(l.upgradePriceGold) });
      if (int(l && l.upgradePriceGems) > 0) price.push({ type: 'Gems', amount: int(l.upgradePriceGems) });
      return { price };
    });
    return normalize({
      id: r.id, textId: r.textId, package: r.package, type: typeOf(r.settlementType), biome: r.biome,
      startLevel: r.startLevel, maxLevel: Math.max(int(r.maxLevel, 1), 1), levels,
    });
  }

  function addLevel(s) {
    if (s.levels.length >= s.maxLevel) return false;
    s.levels.push(blankLevel(s.levels.length + 1, s.levels[s.levels.length - 1]));
    return true;
  }

  // Raising Max Level never touches existing levels; it cannot go below the levels that exist or below Start Level.
  function setMaxLevel(s, n) {
    n = int(n, NaN);
    if (!(n >= 1) || n > MAX_LEVEL || n < s.levels.length || n < s.startLevel) return false;
    s.maxLevel = n;
    return true;
  }
  function setStartLevel(s, n) {
    n = int(n, NaN);
    if (!(n >= 1) || n > s.maxLevel) return false;
    s.startLevel = n;
    return true;
  }

  // The footprint in force at `level`: level 1 holds the base; a later level that does not change it keeps the nearest earlier one.
  function footprintAt(s, level) {
    const lv = s.levels || [];
    if (!lv.length) return [];
    for (let i = Math.min(Math.max(int(level, 1), 1), lv.length) - 1; i >= 0; i--)
      if (i === 0 || lv[i].changeFootprint) return lv[i].occupiedOffsets || [];
    return [];
  }

  // The base records the game depends on: one Main, and the Settlement record every ordinary settlement reads.
  function canDelete(list, idx) {
    const s = list[idx];
    if (!s) return { ok: false, reason: 'Nothing selected.' };
    const same = list.filter(x => x.type === s.type).length;
    if (s.type === 'Main' && same <= 1) return { ok: false, reason: 'This is the only Main Settlement: the game needs one.' };
    if (s.type === 'Settlement' && same <= 1) return { ok: false, reason: 'This is the only Settlement record: every ordinary settlement on the map reads it.' };
    return { ok: true, reason: '' };
  }

  function problems(list) {
    const out = [], seen = new Map();
    list.forEach((s, i) => {
      if (!s.id) out.push({ index: i, id: s.id, msg: 'Settlement id is empty.' });
      const k = (s.package || 'postapoc') + '::' + s.id;
      if (s.id && seen.has(k)) out.push({ index: i, id: s.id, msg: `Id "${s.id}" is already used by another Settlement.` });
      seen.set(k, i);
    });
    const mains = list.map((s, i) => [s, i]).filter(([s]) => s.type === 'Main');
    if (mains.length > 1) for (const [s, i] of mains.slice(1)) out.push({ index: i, id: s.id, msg: 'Only one Main Settlement can exist.' });
    return out;
  }

  // Information only: what opens at `level`, from the Min Level of Buildings, Actions and Upgrades (not stored in the Settlement).
  // pkg (optional): only the buildings of that package; '' or undefined = every package. Actions and Upgrades have no package.
  function unlocksAt(level, src, pkg) {
    const buildings = {}, actions = [], upgrades = [];
    for (const b of (src && src.buildings) || []) {
      if (int(b.minLevel, 1) !== level) continue;
      if (pkg && (b.package || 'postapoc') !== pkg) continue;
      (buildings[b.package || 'postapoc'] || (buildings[b.package || 'postapoc'] = [])).push(b.id);
    }
    for (const a of (src && src.actions) || []) if (int(a.minLevel, 0) === level) actions.push(a.id);
    for (const u of (src && src.upgrades) || []) if (int(u.minLevel, 0) === level) upgrades.push(u.id);
    return { buildings, actions, upgrades };
  }

  function toFile(list) { return { version: 1, settlements: (list || []).map(normalize) }; }

  return { TYPES, FILTER, DIRS, MAX_LEVEL, MAX_PREMIUM, RES_LISTS, blankSettlement, blankLevel, normalize, migrate, addLevel, setMaxLevel, setStartLevel, footprintAt, canDelete, problems, unlocksAt, toFile, typeOf };
}));
