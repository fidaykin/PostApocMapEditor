// daily-quests-model.js - the Daily Quests file (daily_quests.json, ClickUp 1an60e03hcp). Pure: no DOM, no editor globals,
// loadable by the page (<script>) and by `require`. Common data (not per package), published next to upgrade_quests.json.
//
//   settings.resetHourUtc   int 0..23, the hour (UTC) the day's quests are drawn again
//   settings.questsPerDay   int 1..20, how many quests the player gets a day (drawn by weight from those the Main Settlement level allows)
//   settings.maxTokens      int >= 1, the top of the token track
//   settings.chests         1..10 rows { tokens, rewardPackId }: tokens strictly increasing, 1..maxTokens; rewardPackId is free text
//                           (the Rewards editor does not exist yet, ClickUp 1an60e03j6a); empty = no reward yet
//   quest.event             ExploreTiles | BuildBuildings | BuildRoadsBridges | CollectSettlementTaxes | SpendGold | WatchAds
//   quest.target            int >= 1 (the game reads an int: max 2147483647)
//   quest.tokens            int >= 0, tokens a finished card adds to the track (default 6)
//   quest.weight            int >= 1, the chance of the draw (default 1)
//   quest.minLevel          int >= 1, the Main Settlement level from which the quest can appear (default 1)
//   quest.idDescription     Keys id of the text shown to the player
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  else root.DailyQuestsModel = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const MAX_INT = 2147483647;
  const EVENTS = ['ExploreTiles', 'BuildBuildings', 'BuildRoadsBridges', 'CollectSettlementTaxes', 'SpendGold', 'WatchAds'];
  const EVENT_HELP = {
    ExploreTiles: 'Reveal tiles',
    BuildBuildings: 'Build Ground or Water buildings',
    BuildRoadsBridges: 'Build roads or bridges',
    CollectSettlementTaxes: 'Taps on Settlements',
    SpendGold: 'Spend Gold',
    WatchAds: 'Watch ads',
  };
  const LIMITS = { resetHourUtc: [0, 23], questsPerDay: [1, 20], chestsMax: 10 };
  const DEFAULT_TOKENS = 6;
  // The six MVP quests of the "New file" default: [event, target]
  const MVP = [['ExploreTiles', 20], ['BuildBuildings', 5], ['BuildRoadsBridges', 20], ['CollectSettlementTaxes', 50], ['SpendGold', 100000], ['WatchAds', 3]];

  const str = v => String(v == null ? '' : v).trim();
  // A whole number: blank or not a number gives def; the result is clamped to [min, max]
  function num(v, def, min, max) {
    const n = (v === '' || v == null) ? NaN : Math.round(Number(v));
    return Math.min(max, Math.max(min, Number.isFinite(n) ? n : def));
  }
  const isWhole = v => typeof v === 'number' && Number.isInteger(v);

  function eventOf(v) { return EVENTS.find(e => e.toLowerCase() === str(v).toLowerCase()) || 'ExploreTiles'; }

  function normalizeQuest(q) {
    q = q || {};
    return {
      id: str(q.id),
      idDescription: str(q.idDescription),
      event: eventOf(q.event),
      target: num(q.target, 1, 1, MAX_INT),
      tokens: num(q.tokens, DEFAULT_TOKENS, 0, MAX_INT),
      weight: num(q.weight, 1, 1, MAX_INT),
      minLevel: num(q.minLevel, 1, 1, MAX_INT),
      spriteName: str(q.spriteName),
    };
  }

  function blank(n) { return normalizeQuest({ id: 'DQ_New_' + (n || 1), event: 'ExploreTiles', target: 1, tokens: DEFAULT_TOKENS, weight: 1, minLevel: 1 }); }

  const defaultChests = () => [20, 40, 60, 80, 100].map(tokens => ({ tokens, rewardPackId: '' }));

  function normalizeSettings(s) {
    s = s || {};
    const chests = Array.isArray(s.chests) ? s.chests.slice(0, LIMITS.chestsMax).map(c => ({
      tokens: num(c && c.tokens, 1, 1, MAX_INT), rewardPackId: str(c && c.rewardPackId),
    })) : defaultChests();
    return {
      resetHourUtc: num(s.resetHourUtc, 7, LIMITS.resetHourUtc[0], LIMITS.resetHourUtc[1]),
      questsPerDay: num(s.questsPerDay, 6, LIMITS.questsPerDay[0], LIMITS.questsPerDay[1]),
      maxTokens: num(s.maxTokens, 100, 1, MAX_INT),
      chests,
    };
  }

  // The "New file" default: the six MVP quests (tokens 6 each, ids DQ_<Event>) and the agreed settings
  function defaults() {
    return {
      version: 1,
      settings: normalizeSettings(null),
      quests: MVP.map(([event, target]) => normalizeQuest({ id: 'DQ_' + event, idDescription: '', event, target, tokens: DEFAULT_TOKENS, weight: 1, minLevel: 1 })),
    };
  }

  // The file as stored: every field present, in range, in a stable order. Never mutates its input.
  function normalize(file) {
    file = file || {};
    return { version: 1, settings: normalizeSettings(file.settings), quests: (Array.isArray(file.quests) ? file.quests : []).map(normalizeQuest) };
  }

  // Everything wrong with a file as written (raw values, nothing coerced): [{ index, id, msg, warn? }]. index = -1 for the settings and
  // the file as a whole. `keyIds` (optional): the ids in Keys; an idDescription outside them is a warning.
  function problems(file, keyIds) {
    const out = [], keys = keyIds ? new Set(keyIds) : null;
    const add = (index, id, msg, warn) => out.push(warn ? { index, id, msg, warn: true } : { index, id, msg });
    const st = (file && file.settings) || {}, quests = Array.isArray(file && file.quests) ? file.quests : [];
    if (!isWhole(st.resetHourUtc) || st.resetHourUtc < 0 || st.resetHourUtc > 23) add(-1, '', 'Reset hour (UTC) must be a whole number from 0 to 23.');
    if (!isWhole(st.questsPerDay) || st.questsPerDay < 1 || st.questsPerDay > 20) add(-1, '', 'Quests per day must be a whole number from 1 to 20.');
    else if (st.questsPerDay > quests.length) add(-1, '', `Quests per day is ${st.questsPerDay}, but there are only ${quests.length} quest(s): the player could not get that many.`);
    if (!isWhole(st.maxTokens) || st.maxTokens < 1 || st.maxTokens > MAX_INT) add(-1, '', 'Max tokens must be a whole number of at least 1.');
    const chests = Array.isArray(st.chests) ? st.chests : [];
    if (chests.length < 1 || chests.length > LIMITS.chestsMax) add(-1, '', `There must be 1 to ${LIMITS.chestsMax} chests (now ${chests.length}).`);
    chests.forEach((c, i) => {
      const t = c && c.tokens, n = i + 1;
      if (!isWhole(t) || t < 1) add(-1, '', `Chest ${n}: tokens must be a whole number of at least 1.`);
      else {
        if (isWhole(st.maxTokens) && t > st.maxTokens) add(-1, '', `Chest ${n}: ${t} tokens is above Max tokens (${st.maxTokens}).`);
        const prev = chests[i - 1] && chests[i - 1].tokens;
        if (i > 0 && isWhole(prev) && t <= prev) add(-1, '', `Chest ${n}: tokens (${t}) must be above chest ${i} (${prev}).`);
      }
    });
    const seen = new Map();
    quests.forEach((q, i) => {
      q = q || {};
      const id = typeof q.id === 'string' ? q.id.trim() : '';
      if (!id) add(i, id, `Quest ${i + 1}: id is empty.`);
      else {
        if (id !== q.id) add(i, id, `Id "${q.id}" has spaces at the ends (they are trimmed).`, true);
        if (/\s/.test(id)) add(i, id, `Id "${id}" has a space inside.`, true);
        const k = id.toLowerCase();
        seen.set(k, (seen.get(k) || 0) + 1);
        if (seen.get(k) === 2) quests.forEach((o, j) => { if (j !== i && o && typeof o.id === 'string' && o.id.trim().toLowerCase() === k) add(j, o.id.trim(), `Id "${o.id.trim()}" is already used by another quest.`); });
        if (seen.get(k) >= 2) add(i, id, `Id "${id}" is already used by another quest.`);
      }
      const label = id || `Quest ${i + 1}`;
      if (!EVENTS.includes(q.event)) add(i, id, `${label}: event "${q.event == null ? '' : q.event}" is not one of ${EVENTS.join(', ')}.`);
      if (!isWhole(q.target) || q.target < 1 || q.target > MAX_INT) add(i, id, `${label}: target must be a whole number of at least 1.`);
      if (!isWhole(q.tokens) || q.tokens < 0) add(i, id, `${label}: tokens must be a whole number of at least 0.`);
      if (!isWhole(q.weight) || q.weight < 1) add(i, id, `${label}: weight must be a whole number of at least 1.`);
      if (!isWhole(q.minLevel) || q.minLevel < 1) add(i, id, `${label}: min level must be a whole number of at least 1.`);
      const d = str(q.idDescription);
      if (!d) add(i, id, `${label}: idDescription is empty: the player would see no text.`, true);
      else if (keys && !keys.has(d)) add(i, id, `${label}: idDescription "${d}" is not in Keys.`, true);
    });
    return out;
  }

  // Human-readable errors (warnings left out); empty = the file is fine
  function validate(file, keyIds) { return problems(file, keyIds).filter(p => !p.warn).map(p => p.msg); }

  // The text of the published file: normalized, keys in a fixed order, 2-space indent (as the other JSON writers)
  function toJson(file) {
    const f = normalize(file);
    return JSON.stringify({
      version: 1,
      settings: { resetHourUtc: f.settings.resetHourUtc, questsPerDay: f.settings.questsPerDay, maxTokens: f.settings.maxTokens,
        chests: f.settings.chests.map(c => ({ tokens: c.tokens, rewardPackId: c.rewardPackId })) },
      quests: f.quests.map(q => ({ id: q.id, idDescription: q.idDescription, event: q.event, target: q.target, tokens: q.tokens, weight: q.weight, minLevel: q.minLevel, spriteName: q.spriteName })),
    }, null, 2);
  }

  // Text -> normalized file. Throws on text that is not JSON or not an object.
  function parse(text) {
    const data = typeof text === 'string' ? JSON.parse(text) : text;
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('not a Daily Quests file (an object is expected)');
    return normalize(data);
  }

  return { EVENTS, EVENT_HELP, LIMITS, MAX_INT, DEFAULT_TOKENS, defaults, defaultChests, blank, normalizeQuest, normalizeSettings, normalize, problems, validate, toJson, parse };
}));
