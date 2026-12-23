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
  // Unconfirmed requests expire.
  assert.deepEqual(core.settleSettings(asked.settings, 16 * MIN).pending, {});
  assert.deepEqual(core.requestUnblock(guard({ unblockDelayMin: 0 }), 'youtube.com', 0).blocked, {});
});

test('shortening the wait has to sit out the current wait', () => {
  const changed = core.setUnblockDelay(guard({ unblockDelayMin: 60 }), 0, 0);
  assert.equal(changed.settings.unblockDelayMin, 60);
  assert.equal(core.settleSettings(changed.settings, 59 * MIN).unblockDelayMin, 60);
  assert.equal(core.settleSettings(changed.settings, 60 * MIN).unblockDelayMin, 0);
  assert.equal(core.setUnblockDelay(guard(), 60, 0).settings.unblockDelayMin, 60);
});

test('a lock stops every way out and cannot be shortened', () => {
  const locked = core.lockBlocks(core.requestUnblock(guard(), 'youtube.com', 0), 60 * MIN, 0);
  assert.deepEqual(locked.settings.pending, {});
  assert.throws(() => core.requestUnblock(locked, 'youtube.com', MIN));
  assert.throws(() => core.confirmUnblock(locked, 'youtube.com', MIN));
  assert.throws(() => core.setUnblockDelay(locked, 0, MIN));
  assert.equal(core.lockBlocks(locked, MIN, 0).settings.lockUntil, 60 * MIN);
  assert.ok(core.requestUnblock(locked, 'youtube.com', 61 * MIN).settings.pending['youtube.com']);
});
