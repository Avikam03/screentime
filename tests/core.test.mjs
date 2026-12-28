import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../public/core.js';

const MIN = 60 * 1000;
const at = (...args) => new Date(...args).getTime();
const guard = (settings = {}, blocked = { 'youtube.com': true }) =>
  ({ blocked, settings: core.settleSettings(settings, 0) });

test('hosts: aliases merge, real subdomains stay separate', () => {
  assert.equal(core.hostFromUrl('https://www.youtube.com/watch?v=1'), 'youtube.com');
  assert.equal(core.hostFromUrl('https://m.youtube.com/'), 'youtube.com');
  assert.equal(core.hostFromUrl('https://mail.google.com/'), 'mail.google.com');
  assert.equal(core.hostFromUrl('https://m.co/'), 'm.co');
  assert.equal(core.hostFromUrl('chrome://extensions'), null);
  assert.equal(core.hostFromUrl(undefined), null);
  assert.equal(core.hostFromInput('https://www.reddit.com/r/all'), 'reddit.com');
  assert.equal(core.hostFromInput('reddit'), null);
  assert.equal(core.hostFromInput('hello world.com'), null);
});

test('sleep is not counted: a long gap credits one heartbeat at most', () => {
  assert.equal(core.creditEnd(0, 30_000), 30_000);
  assert.equal(core.creditEnd(0, 8 * 60 * MIN), core.HEARTBEAT_MS);
  assert.equal(core.creditEnd(50_000, 10_000), 50_000);
});

test('time is split at local midnight', () => {
  const chunks = core.splitByDay(at(2026, 11, 22, 23, 59, 50), at(2026, 11, 23, 0, 0, 20));
  assert.deepEqual(chunks, [{ date: '2026-12-22', seconds: 10 }, { date: '2026-12-23', seconds: 20 }]);
});

test('weeks run Sunday to Saturday, across year ends', () => {
  const now = at(2026, 11, 29, 12);
  assert.deepEqual([core.weekDates(0, now)[0], core.weekDates(0, now)[6]], ['2026-12-27', '2027-01-02']);
  assert.equal(core.weekDates(-1, now)[0], '2026-12-20');
});

test('migration keeps good data, merges www and drops impossible hours', () => {
  const days = [{ total: 9e9, 'www.youtube.com': 60, 'youtube.com': 30, 'chatgpt.com': 288 * 3600 }, {}, { 'a.com': 7 * 3600, 'b.com': 60 }];
  const result = core.migrateLegacyWeek(at(2026, 11, 20), (i) => days[i], at(2026, 11, 22, 6));
  assert.deepEqual(result, { '2026-12-20': { 'youtube.com': 90 }, '2026-12-22': { 'b.com': 60 } });
});

test('history adds devices together', () => {
  assert.deepEqual(core.buildHistory({
    'day_2026-12-22': { 'a.com': 10 },
    'remote_2026-12-22': { x: { 'a.com': 5 }, y: { 'b.com': 1 } },
    screentime_schema: 2,
  }), { '2026-12-22': { 'a.com': 15, 'b.com': 1 } });
});

test('sync slots stay small', () => {
  const day = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`site-number-${i}.example.com`, i + 1]));
  const compact = core.compactDay(day);
  assert.ok(JSON.stringify(compact).length < 3100);
  assert.equal(compact['site-number-499.example.com'], 500);
});

test('backup restores on a new device and importing twice changes nothing', () => {
  const old = { 'day_2026-12-01': { 'a.com': 10 }, 'remote_2026-12-01': { y: { 'a.com': 5 } } };
  const backup = JSON.parse(JSON.stringify(core.buildBackup(old, 'old')));
  const once = core.mergeBackup(backup, {}, 'new');
  assert.deepEqual(core.buildHistory(once), { '2026-12-01': { 'a.com': 15 } });
  assert.deepEqual(core.mergeBackup(backup, once, 'new'), once);
  assert.deepEqual(core.mergeBackup(backup, old, 'old'), old);
  assert.throws(() => core.mergeBackup({ nope: 1 }, {}, 'new'));
});

test('tracking lists', () => {
  const all = { ...core.DEFAULT_SETTINGS, ignored: ['a.com'] };
  assert.equal(core.shouldTrack('a.com', all), false);
  assert.equal(core.shouldTrack('b.com', all), true);
  assert.equal(core.shouldTrack('b.com', { ...all, trackMode: 'only', only: ['c.com'] }), false);
});

test('unblocking takes a wait and then a confirmation', () => {
  const asked = core.requestUnblock(guard(), 'youtube.com', 0);
  assert.equal(asked.blocked['youtube.com'], true);
  assert.throws(() => core.confirmUnblock(asked, 'youtube.com', 4 * MIN));
  // Asking again must not restart the clock.
  assert.equal(core.requestUnblock(asked, 'youtube.com', MIN), asked);
  assert.deepEqual(core.confirmUnblock(asked, 'youtube.com', 5 * MIN).blocked, {});
  // Someone who comes back later can still confirm, but not days later.
  assert.ok(core.settleSettings(asked.settings, 23 * 60 * MIN).pending['youtube.com']);
  assert.deepEqual(core.settleSettings(asked.settings, 25 * 60 * MIN).pending, {});
  // Two tabs can confirm the same request.
  const open = core.confirmUnblock(asked, 'youtube.com', 5 * MIN);
  assert.equal(core.confirmUnblock(open, 'youtube.com', 6 * MIN), open);
  assert.throws(() => core.confirmUnblock(guard(), 'youtube.com', 0), /Ask to unblock/);
  const strict = core.requestUnblock(guard({ difficulty: core.STRICT }), 'youtube.com', 0);
  assert.equal(strict.settings.pending['youtube.com'], 24 * 60 * MIN);
});

test('the wait picked in 1.1.0 becomes a difficulty that is at least as long', () => {
  const level = (raw) => core.settleSettings(raw, 0).difficulty;
  assert.deepEqual([0, 1, 5, 15, 60, 1440].map((unblockDelayMin) => level({ unblockDelayMin })),
    [core.EASY, core.EASY, core.MEDIUM, core.HARD, core.HARD, core.STRICT]);
  assert.equal(level({}), core.MEDIUM);
  assert.equal(level({ unblockDelayMin: 1440, difficulty: core.EASY }), core.EASY);
});

test('a lock stops every way out and cannot be shortened', () => {
  const locked = core.lockBlocks(core.requestUnblock(guard(), 'youtube.com', 0), 60 * MIN, 0);
  assert.deepEqual(locked.settings.pending, {});
  assert.throws(() => core.requestUnblock(locked, 'youtube.com', MIN));
  assert.throws(() => core.confirmUnblock(locked, 'youtube.com', MIN));
  assert.throws(() => core.setVisitRule(locked, 'difficulty', core.EASY, MIN));
  assert.equal(core.lockBlocks(locked, MIN, 0).settings.lockUntil, 60 * MIN);
  assert.ok(core.requestUnblock(locked, 'youtube.com', 61 * MIN).settings.pending['youtube.com']);
});

test('a quick visit opens a blocked site for a few minutes, a few times a day', () => {
  const day = at(2026, 11, 23, 12);
  const visit = (g, now) => core.startVisit({ ...g, settings: core.settleSettings(g.settings, now) }, 'youtube.com', now);
  let g = visit(guard({ visitMin: 2 }), day);
  assert.equal(g.blocked['youtube.com'], true);
  assert.equal(core.isClosed(g, 'youtube.com', day + 2 * MIN - 1), false);
  assert.equal(core.isClosed(g, 'youtube.com', day + 2 * MIN), true);
  // Starting again while it's open neither extends it nor uses another one.
  assert.equal(core.startVisit(g, 'youtube.com', day + MIN), g);
  assert.equal(core.visitsLeft(g.settings, 'youtube.com', day), 2);
  assert.equal(core.visitWait(guard().settings, 'youtube.com', day), 30);
  assert.equal(core.visitWait(g.settings, 'youtube.com', day), 60);
  g = visit(visit(g, day + 5 * MIN), day + 8 * MIN);
  assert.throws(() => visit(g, day + 11 * MIN), /left today/);
  assert.equal(core.visitsLeft(g.settings, 'x.com', day), 3);
  assert.equal(core.visitsLeft(core.settleSettings(g.settings, at(2026, 11, 24)), 'youtube.com', at(2026, 11, 24)), 3);
  assert.throws(() => visit(guard({ difficulty: core.STRICT }), day), /turned off/);
});

test('each difficulty asks for more, and only an easier one has to wait', () => {
  const day = at(2026, 11, 23, 12);
  const visits = { 'youtube.com': { date: '2026-12-23', used: 1, until: 0 } };
  const ask = (difficulty) => {
    const settings = { ...guard({ difficulty }).settings, visits };
    return [core.visitSteps(settings), core.visitWait(settings, 'x.com', day), core.visitWait(settings, 'youtube.com', day)];
  };
  assert.deepEqual(ask(core.EASY), [['wait'], 10, 10]);
  assert.deepEqual(ask(core.MEDIUM), [['reason', 'wait'], 30, 60]);
  assert.deepEqual(ask(core.HARD), [['reason', 'copy', 'wait'], 60, 120]);
  assert.equal(core.visitsLeft(guard({ difficulty: core.STRICT }).settings, 'x.com', day), 0);

  const set = (from, to) => core.setVisitRule(guard({ difficulty: from }), 'difficulty', to, day).settings;
  assert.equal(set(core.MEDIUM, core.STRICT).difficulty, core.STRICT);
  const easier = set(core.STRICT, core.EASY);
  assert.equal(easier.difficulty, core.STRICT);
  assert.equal(core.settleSettings(easier, day + 24 * 60 * MIN - 1).difficulty, core.STRICT);
  assert.equal(core.settleSettings(easier, day + 24 * 60 * MIN).difficulty, core.EASY);
});

test('a visit across midnight runs to its end', () => {
  const late = at(2026, 11, 23, 23, 59);
  const g = core.startVisit(guard(), 'youtube.com', late);
  const settings = core.settleSettings(g.settings, late + 2 * MIN);
  assert.equal(core.isClosed({ ...g, settings }, 'youtube.com', late + 2 * MIN), false);
  assert.equal(core.visitsLeft(settings, 'youtube.com', late + 2 * MIN), 3);
});

test('quick visits cannot be used to get around a block', () => {
  const day = at(2026, 11, 23, 12);
  // A longer visit sits out the unblock wait, lowering it does not.
  const raised = core.setVisitRule(guard(), 'visitMin', 10, day);
  assert.equal(raised.settings.visitMin, 5);
  assert.equal(core.settleSettings(raised.settings, day + 5 * MIN).visitMin, 10);
  const lowered = core.setVisitRule(raised, 'visitMin', 2, day);
  assert.equal(lowered.settings.visitMin, 2);
  assert.deepEqual(lowered.settings.pendingVisitRules, {});
  // Locking ends a running visit and refuses new ones and looser rules.
  const open = core.startVisit(guard(), 'youtube.com', day);
  const locked = core.lockBlocks(open, day + 60 * MIN, day);
  assert.equal(core.isClosed(locked, 'youtube.com', day), true);
  assert.throws(() => core.startVisit(locked, 'youtube.com', day), /locked/);
  assert.throws(() => core.setVisitRule(locked, 'visitMin', 10, day), /locked/);
  // Asking for the same change again must not restart its wait.
  assert.equal(core.setVisitRule(raised, 'visitMin', 10, day + MIN), raised);
  // A site that is only over its limit closes too when it gets blocked during a visit.
  const limited = core.startVisit({ ...guard({ limits: { 'x.com': 1 } }, {}), spent: { 'x.com': 60 } }, 'x.com', day);
  assert.equal(core.isClosed(core.blockHost(limited, 'x.com'), 'x.com', day), true);
  // Unblocking and blocking again closes the site and keeps the count.
  const unblocked = core.confirmUnblock(core.requestUnblock(open, 'youtube.com', day), 'youtube.com', day + 5 * MIN);
  const again = core.blockHost(unblocked, 'youtube.com');
  assert.equal(core.isClosed(again, 'youtube.com', day + MIN), true);
  assert.equal(core.visitsLeft(again.settings, 'youtube.com', day), 2);
});

test('a daily limit closes the site once it is used up', () => {
  const day = at(2026, 11, 23, 12);
  const limited = (spent, extra) => ({ ...guard({ limits: { 'youtube.com': 30 }, ...extra }, {}), spent: { 'youtube.com': spent } });
  assert.equal(core.isClosed(limited(29 * 60), 'youtube.com', day), false);
  assert.equal(core.isClosed(limited(30 * 60), 'youtube.com', day), true);
  assert.equal(core.isClosed(limited(30 * 60), 'x.com', day), false);
  assert.equal(core.secondsLeft(limited(29 * 60), 'youtube.com'), 60);
  // A quick visit works here too.
  const visiting = core.startVisit(limited(30 * 60), 'youtube.com', day);
  assert.equal(core.isClosed(visiting, 'youtube.com', day + MIN), false);
  assert.equal(core.isClosed(visiting, 'youtube.com', day + 5 * MIN), true);
});

test('raising or removing a limit sits out the wait, lowering it does not', () => {
  const g = guard({ limits: { 'youtube.com': 30 } }, {});
  for (const minutes of [60, 0]) {
    const changed = core.setLimit(g, 'youtube.com', minutes, 0);
    assert.equal(changed.settings.limits['youtube.com'], 30);
    assert.equal(core.settleSettings(changed.settings, 4 * MIN).limits['youtube.com'], 30);
    assert.equal(core.settleSettings(changed.settings, 5 * MIN).limits['youtube.com'], minutes || undefined);
  }
  assert.equal(core.setLimit(g, 'youtube.com', 15, 0).settings.limits['youtube.com'], 15);
  assert.equal(core.setLimit(g, 'x.com', 15, 0).settings.limits['x.com'], 15);
  // With only limits set, an easier difficulty still has to wait.
  assert.equal(core.setVisitRule(g, 'difficulty', core.EASY, 0).settings.difficulty, core.MEDIUM);
  const locked = core.lockBlocks(core.setLimit(g, 'youtube.com', 0, 0), 60 * MIN, 0);
  assert.deepEqual(locked.settings.pendingLimits, {});
  assert.throws(() => core.setLimit(locked, 'youtube.com', 0, MIN), /locked/);
  assert.equal(core.DEFAULT_SETTINGS.limits['youtube.com'], undefined);
});

test('pausing stops counting, except for sites with a limit', () => {
  const settings = { ...core.DEFAULT_SETTINGS, limits: { 'youtube.com': 30 }, pausedUntil: 100 };
  assert.equal(core.isCounted('x.com', settings, 99), false);
  assert.equal(core.isCounted('youtube.com', settings, 99), true);
  assert.equal(core.isCounted('x.com', settings, 100), true);
});

test('months, and moving between views', () => {
  const now = at(2026, 11, 23, 12);
  assert.equal(core.monthDates(0, now).length, 31);
  assert.deepEqual([core.monthDates(-10, now)[0], core.monthDates(-10, now).length], ['2026-02-01', 28]);
  assert.equal(core.monthDates(1, now)[0], '2027-01-01');
  for (const offset of [0, -1, -9, -40]) {
    for (const date of core.weekDates(offset, now)) assert.equal(core.weekOffset(date, now), offset);
    assert.equal(core.monthOffset(core.monthDates(offset, now)[5], now), offset);
  }
});

test("a site's average leaves out today and days without browsing", () => {
  const history = {
    '2026-12-23': { 'x.com': 9999 }, '2026-12-22': { 'x.com': 600 }, '2026-12-20': { 'a.com': 60 }, '2026-12-01': { 'x.com': 9999 },
  };
  assert.equal(core.siteAverage(history, 'x.com', at(2026, 11, 23, 12)), 300);
  assert.equal(core.siteAverage({}, 'x.com', at(2026, 11, 23, 12)), 0);
});
