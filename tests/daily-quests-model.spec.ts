// DailyQuestsModel (daily-quests-model.js): the Daily Quests file, pure. ClickUp 1an60e03hcp.
import { test, expect } from '@playwright/test';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const D = require('../daily-quests-model.js');

const quest = (id: string, extra: Record<string, unknown> = {}) =>
  ({ id, idDescription: 'k_' + id, event: 'ExploreTiles', target: 1, tokens: 6, weight: 1, minLevel: 1, spriteName: '', ...extra });
const file = (quests: any[], settings: any = {}) => ({ version: 1, settings: { ...D.defaults().settings, ...settings }, quests });

test.describe('DailyQuestsModel.defaults', () => {
  test('six MVP quests, tokens 6, ids DQ_<Event>, and the agreed settings', () => {
    const d = D.defaults();
    expect(d.quests.map((q: any) => [q.id, q.event, q.target, q.tokens])).toEqual([
      ['DQ_ExploreTiles', 'ExploreTiles', 20, 6], ['DQ_BuildBuildings', 'BuildBuildings', 5, 6], ['DQ_BuildRoadsBridges', 'BuildRoadsBridges', 20, 6],
      ['DQ_CollectSettlementTaxes', 'CollectSettlementTaxes', 50, 6], ['DQ_SpendGold', 'SpendGold', 100000, 6], ['DQ_WatchAds', 'WatchAds', 3, 6]]);
    expect(d.settings).toEqual({ resetHourUtc: 7, questsPerDay: 6, maxTokens: 100, chests: [20, 40, 60, 80, 100].map(tokens => ({ tokens, rewardPackId: '' })) });
    expect(D.validate(d)).toEqual([]);
  });
});

test.describe('DailyQuestsModel.normalizeQuest', () => {
  test('a new quest: ExploreTiles, target 1, tokens 6, weight 1, min level 1', () => {
    expect(D.blank(2)).toEqual({ id: 'DQ_New_2', idDescription: '', event: 'ExploreTiles', target: 1, tokens: 6, weight: 1, minLevel: 1, spriteName: '' });
    expect(D.normalizeQuest({})).toMatchObject({ event: 'ExploreTiles', target: 1, tokens: 6, weight: 1, minLevel: 1 });
  });

  test('numbers are whole and in range; blank or text falls back to the default', () => {
    expect(D.normalizeQuest({ target: '25.4', tokens: '0', weight: '3', minLevel: '4' })).toMatchObject({ target: 25, tokens: 0, weight: 3, minLevel: 4 });
    expect(D.normalizeQuest({ target: 0, weight: -2, minLevel: 0, tokens: -5 })).toMatchObject({ target: 1, weight: 1, minLevel: 1, tokens: 0 });
    expect(D.normalizeQuest({ target: '', tokens: '', weight: 'x' })).toMatchObject({ target: 1, tokens: 6, weight: 1 });
    expect(D.normalizeQuest({ target: 9e12 }).target).toBe(2147483647);
  });

  test('ids are trimmed, the event is matched in any case, an unknown event becomes ExploreTiles; does not mutate its input', () => {
    const src = { id: '  DQ_A ', event: 'spendgold', idDescription: ' key ' };
    const q = D.normalizeQuest(src);
    expect(q).toMatchObject({ id: 'DQ_A', event: 'SpendGold', idDescription: 'key' });
    expect(D.normalizeQuest({ event: 'Dance' }).event).toBe('ExploreTiles');
    expect(src).toEqual({ id: '  DQ_A ', event: 'spendgold', idDescription: ' key ' });
  });
});

test.describe('DailyQuestsModel.normalizeSettings', () => {
  test('ranges: reset hour 0..23, quests per day 1..20, max tokens >= 1', () => {
    expect(D.normalizeSettings({ resetHourUtc: 30, questsPerDay: 99, maxTokens: 0 })).toMatchObject({ resetHourUtc: 23, questsPerDay: 20, maxTokens: 1 });
    expect(D.normalizeSettings({ resetHourUtc: -3, questsPerDay: 0 })).toMatchObject({ resetHourUtc: 0, questsPerDay: 1 });
    expect(D.normalizeSettings(null)).toMatchObject({ resetHourUtc: 7, questsPerDay: 6, maxTokens: 100 });
  });

  test('at most 10 chests; a missing chest list gets the default, an empty one stays empty', () => {
    const many = Array.from({ length: 14 }, (_, i) => ({ tokens: i + 1, rewardPackId: '' }));
    expect(D.normalizeSettings({ chests: many }).chests.length).toBe(10);
    expect(D.normalizeSettings({}).chests.length).toBe(5);
    expect(D.normalizeSettings({ chests: [] }).chests).toEqual([]);
    expect(D.normalizeSettings({ chests: [{ tokens: '15', rewardPackId: ' Pack_1 ' }] }).chests).toEqual([{ tokens: 15, rewardPackId: 'Pack_1' }]);
  });
});

test.describe('DailyQuestsModel.validate', () => {
  test('a good file has no errors', () => {
    expect(D.validate(file([quest('A'), quest('B')], { questsPerDay: 2 }))).toEqual([]);
  });

  test('empty and duplicate ids (any case)', () => {
    const errs = D.validate(file([quest('A'), quest('a'), quest('  ')], { questsPerDay: 1 }));
    expect(errs).toEqual(expect.arrayContaining([expect.stringContaining('already used'), expect.stringContaining('id is empty')]));
  });

  test('chests: strictly increasing, at least 1, not above Max tokens, 1 to 10 rows', () => {
    const mk = (tokens: number[], extra: any = {}) => D.validate(file([quest('A')], { questsPerDay: 1, chests: tokens.map(t => ({ tokens: t, rewardPackId: '' })), ...extra }));
    expect(mk([20, 20])).toEqual([expect.stringContaining('Chest 2')]);
    expect(mk([40, 20])).toEqual([expect.stringContaining('must be above chest 1')]);
    expect(mk([0])).toEqual([expect.stringContaining('at least 1')]);
    expect(mk([20, 120])).toEqual([expect.stringContaining('above Max tokens')]);
    expect(mk([])).toEqual([expect.stringContaining('1 to 10 chests')]);
    expect(mk([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])).toEqual([expect.stringContaining('1 to 10 chests')]);
    expect(mk([100], {})).toEqual([]);
  });

  test('quests per day larger than the number of quests', () => {
    expect(D.validate(file([quest('A')], { questsPerDay: 2 }))).toEqual([expect.stringContaining('only 1 quest')]);
  });

  test('range checks of the raw file: unknown event, target, weight, tokens, min level, settings', () => {
    const errs = D.validate(file([quest('A', { event: 'Dance', target: 0, weight: 0, tokens: -1, minLevel: 0 })],
      { questsPerDay: 1, resetHourUtc: 24, maxTokens: 0, chests: [{ tokens: 1, rewardPackId: '' }] }));
    for (const part of ['event "Dance"', 'target', 'weight', 'tokens must', 'min level', 'Reset hour', 'Max tokens'])
      expect(errs.join('\n')).toContain(part);
    expect(D.validate(file([quest('A', { target: 1.5 })], { questsPerDay: 1 }))).toEqual([expect.stringContaining('target')]);
    expect(D.validate({ quests: [] }).length).toBeGreaterThan(0);   // no settings at all
  });

  test('warnings (empty idDescription, key not in Keys) are not errors but come from problems()', () => {
    const f = file([quest('A', { idDescription: '' }), quest('B', { idDescription: 'nope' })], { questsPerDay: 2 });
    expect(D.validate(f, ['k_A'])).toEqual([]);
    const p = D.problems(f, ['k_A']);
    expect(p.filter((x: any) => x.warn).map((x: any) => x.msg)).toEqual([expect.stringContaining('empty'), expect.stringContaining('not in Keys')]);
  });
});

test.describe('DailyQuestsModel toJson / parse', () => {
  test('stable key order, 2-space indent, normalized', () => {
    const text = D.toJson({ quests: [{ spriteName: 'x', minLevel: 2, weight: 3, tokens: 4, target: 5, event: 'WatchAds', idDescription: 'd', id: ' DQ_W ' }], settings: { chests: [{ rewardPackId: 'P', tokens: 10 }], maxTokens: 50, questsPerDay: 1, resetHourUtc: 3 } });
    expect(text).toBe(JSON.stringify({
      version: 1,
      settings: { resetHourUtc: 3, questsPerDay: 1, maxTokens: 50, chests: [{ tokens: 10, rewardPackId: 'P' }] },
      quests: [{ id: 'DQ_W', idDescription: 'd', event: 'WatchAds', target: 5, tokens: 4, weight: 3, minLevel: 2, spriteName: 'x' }],
    }, null, 2));
  });

  test('parse(toJson(x)) round trips; parse rejects non-objects and bad JSON', () => {
    const d = D.defaults();
    expect(D.parse(D.toJson(d))).toEqual(d);
    expect(() => D.parse('[]')).toThrow();
    expect(() => D.parse('{oops')).toThrow();
    expect(D.parse('{}')).toEqual({ version: 1, settings: D.normalizeSettings(null), quests: [] });
  });
});
