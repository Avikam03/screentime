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
  const slow = core.requestUnblock(guard({ unblockMin: 1440 }), 'youtube.com', 0);
  assert.equal(slow.settings.pending['youtube.com'], 24 * 60 * MIN);
});

test('older settings never turn into a shorter wait', () => {
  const wait = (raw, now = 0) => core.settleSettings(raw, now).unblockMin;
  assert.deepEqual([0, 1, 5, 15, 60, 1440].map((unblockDelayMin) => wait({ unblockDelayMin })), [5, 5, 5, 60, 60, 1440]);
  assert.deepEqual([1, 2, 3, 4].map((difficulty) => wait({ difficulty })), [5, 5, 60, 1440]);
  assert.equal(wait({}), 5);
  assert.equal(wait({ unblockDelayMin: 1440, difficulty: 1 }), 5);
  // An easier difficulty that was still waiting keeps its clock.
  const waiting = { difficulty: 4, visitMin: 10, pendingVisitRules: { difficulty: { value: 2, at: 100 }, visitMin: { value: 2, at: 1 } } };
  assert.equal(wait(waiting, 99), 1440);
  assert.equal(wait(waiting, 100), 5);
  const upgraded = core.settleSettings(waiting, 99);
  assert.deepEqual([upgraded.difficulty, upgraded.visitMin, upgraded.pendingVisitRules], [undefined, undefined, undefined]);
  assert.deepEqual(core.settleSettings(upgraded, 99), upgraded);
});

test('a lock stops every way out and cannot be shortened', () => {
  const locked = core.lockBlocks(core.requestUnblock(guard(), 'youtube.com', 0), 60 * MIN, 0);
  assert.deepEqual(locked.settings.pending, {});
  assert.throws(() => core.requestUnblock(locked, 'youtube.com', MIN));
  assert.throws(() => core.confirmUnblock(locked, 'youtube.com', MIN));
  assert.throws(() => core.setUnblockMin(guard({ ...locked.settings, unblockMin: 60 }), 5, MIN));
  assert.equal(core.lockBlocks(locked, MIN, 0).settings.lockUntil, 60 * MIN);
  assert.ok(core.requestUnblock(locked, 'youtube.com', 61 * MIN).settings.pending['youtube.com']);
});

test('a visit opens a blocked site for 2 minutes, 3 times a day', () => {
  const day = at(2026, 11, 23, 12);
  const visit = (g, now) => core.startVisit({ ...g, settings: core.settleSettings(g.settings, now) }, 'youtube.com', now);
  let g = visit(guard(), day);
  assert.equal(g.blocked['youtube.com'], true);
  assert.equal(core.isClosed(g, 'youtube.com', day + 2 * MIN - 1), false);
  assert.equal(core.isClosed(g, 'youtube.com', day + 2 * MIN), true);
  // Starting again while it's open neither extends it nor uses another one.
  assert.equal(core.startVisit(g, 'youtube.com', day + MIN), g);
  assert.equal(core.visitsLeft(g.settings, 'youtube.com', day), 2);
  g = visit(visit(g, day + 5 * MIN), day + 8 * MIN);
  assert.throws(() => visit(g, day + 11 * MIN), /3 times today/);
  assert.equal(core.visitsLeft(g.settings, 'x.com', day), 3);
  assert.equal(core.visitsLeft(core.settleSettings(g.settings, at(2026, 11, 24)), 'youtube.com', at(2026, 11, 24)), 3);
});

test('a longer unblock wait is instant, a shorter one sits out the current one', () => {
  const set = (from, to, blocked) => core.setUnblockMin(guard({ unblockMin: from }, blocked), to, 0).settings;
  assert.equal(set(5, 1440).unblockMin, 1440);
  const shorter = set(1440, 5);
  assert.equal(core.settleSettings(shorter, 24 * 60 * MIN - 1).unblockMin, 1440);
  assert.equal(core.settleSettings(shorter, 24 * 60 * MIN).unblockMin, 5);
  assert.equal(set(1440, 5, {}).unblockMin, 5); // nothing to protect yet
  const g = { blocked: { 'x.com': true }, settings: shorter };
  assert.equal(core.setUnblockMin(g, 5, MIN), g);
});

test('one rule per site: stricter now, looser after the wait', () => {
  const free = guard({}, {});
  const limited = core.setRule(free, 'x.com', 30, 0);
  assert.equal(limited.settings.limits['x.com'], 30);
  const blocked = core.setRule(limited, 'x.com', core.BLOCK, 0);
  assert.equal(blocked.blocked['x.com'], true);
  // From blocked to an hour: still blocked, then an hour once it's confirmed.
  const asked = core.setRule(blocked, 'x.com', 60, 0);
  assert.equal(asked.blocked['x.com'], true);
  const later = core.confirmUnblock({ ...asked, settings: core.settleSettings(asked.settings, 5 * MIN) }, 'x.com', 5 * MIN);
  assert.equal(later.settings.limits['x.com'], 60);
  assert.equal(core.isClosed(later, 'x.com', 5 * MIN), false);
  // Choosing the current rule again takes a request back.
  assert.deepEqual(core.setRule(asked, 'x.com', core.BLOCK, MIN).settings.pending, {});
  assert.deepEqual(core.setRule(core.setRule(limited, 'x.com', 0, 0), 'x.com', 30, 0).settings.pendingLimits, {});
  // Nothing changes when a lock refuses it.
  assert.throws(() => core.setRule(core.lockBlocks(blocked, 60 * MIN, 0), 'x.com', 15, MIN), /locked/);
});

test('undo puts back the rule from before, for a minute, and nothing looser', () => {
  const limited = guard({ limits: { 'x.com': 30 } }, {});
  const blocked = core.setRule(limited, 'x.com', core.BLOCK, 0);
  const undone = core.undoRule(blocked, MIN - 1);
  assert.deepEqual([undone.blocked, undone.settings.limits, undone.settings.undo], [{}, { 'x.com': 30 }, null]);
  assert.throws(() => core.undoRule(blocked, MIN), /too late/);
  assert.equal(core.settleSettings(blocked.settings, MIN).undo, null);
  assert.deepEqual(core.undoRule(core.setRule(guard({}, {}), 'x.com', 15, 0), 1).settings.limits, {});
  // Loosening, or tightening a site that is blocked anyway, offers no undo.
  assert.equal(core.setRule(limited, 'x.com', 60, 0).settings.undo, null);
  assert.equal(core.setRule(guard({}, { 'x.com': true }), 'x.com', 15, 0).settings.undo, null);
  assert.throws(() => core.undoRule(core.lockBlocks(blocked, 60 * MIN, 0), 1), /too late/);
});

test('a visit across midnight runs to its end', () => {
  const late = at(2026, 11, 23, 23, 59);
  const g = core.startVisit(guard(), 'youtube.com', late);
  const settings = core.settleSettings(g.settings, late + 1.5 * MIN);
  assert.equal(core.isClosed({ ...g, settings }, 'youtube.com', late + 1.5 * MIN), false);
  assert.equal(core.visitsLeft(settings, 'youtube.com', late + 2 * MIN), 3);
});

test('visits cannot be used to get around a block', () => {
  const day = at(2026, 11, 23, 12);
  // Locking ends a running visit and refuses new ones and looser rules.
  const open = core.startVisit(guard(), 'youtube.com', day);
  const locked = core.lockBlocks(open, day + 60 * MIN, day);
  assert.equal(core.isClosed(locked, 'youtube.com', day), true);
  assert.throws(() => core.startVisit(locked, 'youtube.com', day), /locked/);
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
  assert.equal(core.isClosed(visiting, 'youtube.com', day + 2 * MIN), true);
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
