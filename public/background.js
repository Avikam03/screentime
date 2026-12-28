import {
  BLOCK,
  HEARTBEAT_MS,
  buildHistory,
  cleanBlocked,
  cleanDay,
  compactDay,
  confirmUnblock,
  creditEnd,
  dateKey,
  dayStorageKey,
  endVisit,
  hostFromInput,
  hasRules,
  hostFromUrl,
  isClosed,
  isCounted,
  isLocked,
  lockBlocks,
  isObject,
  isVisiting,
  mergeBackup,
  migrateLegacyWeek,
  remoteStorageKey,
  requestUnblock,
  secondsLeft,
  setRule,
  setUnblockMin,
  settleSettings,
  splitByDay,
  startVisit,
  undoRule,
} from './core.js';

// How tracking works: a session only remembers which site was in front and when
// we last saw it there. Every event and every 30s heartbeat runs tick(), which
// counts the time since then and looks again. See logic.md.

const DEBUG = false;
const HEARTBEAT_ALARM = 'heartbeat';
const DEADLINE_ALARM = 'deadline'; // something is about to close or open
const IDLE_SECONDS = 120;
const WARN_SECONDS = 5 * 60; // before a daily limit closes the site
const STREAK_RESET_MS = 5 * 60 * 1000;
const PUBLISH_INTERVAL_MS = 2 * 60 * 1000;
const STALE_DEVICE_MS = 30 * 24 * 60 * 60 * 1000;

const BLOCKED = 'limitify_blocked'; // sync; name kept so existing blocks survive
const SETTINGS = 'screentime_settings'; // sync
const MACHINE_ID = 'screentime_machine_id'; // local
const SCHEMA = 'screentime_schema'; // local
const ATTEMPTS = 'screentime_attempts'; // local: { date, counts: { host: times } }
const SLOT_PREFIX = 'u2_'; // sync: u2_<machine>_<weekday> = { d: date, s: sites }

const { local, sync, session: memory } = chrome.storage;

let machineId = null;
let ready = null;
let queue = Promise.resolve();
const navigated = new Set(); // tabs that went to a new address since the last tick

function log(...args) {
  if (DEBUG) console.log(new Date().toLocaleTimeString(), ...args);
}

/** Runs tasks one at a time so storage reads and writes never interleave. */
function enqueue(task) {
  const result = queue.then(async () => {
    ready = ready || setup().catch((error) => { ready = null; throw error; });
    await ready;
    return task();
  });
  queue = result.catch(() => {}); // callers report errors; the queue goes on
  return result;
}

const run = (task) => {
  enqueue(task).catch((error) => console.warn('ScreenTime:', error));
};
const queueTick = () => run(tick);

// ---------- Setup and migration ----------

async function setup() {
  const stored = await local.get([MACHINE_ID, SCHEMA]);
  machineId = stored[MACHINE_ID];
  if (!machineId) {
    machineId = crypto.randomUUID();
    await local.set({ [MACHINE_ID]: machineId });
  }
  if (stored[SCHEMA] !== 2) await migrate();

  chrome.idle.setDetectionInterval(IDLE_SECONDS);
  // Re-creating an alarm restarts its countdown, so only do it when missing.
  if (!(await chrome.alarms.get(HEARTBEAT_ALARM))) {
    await chrome.alarms.create(HEARTBEAT_ALARM, { periodInMinutes: HEARTBEAT_MS / 60000 });
  }
  await importSlots(await sync.get(null));
}

/** Moves the week-only layout used up to 1.0.13 to one entry per date. */
async function migrate() {
  const dayKeys = Array.from({ length: 7 }, (_, i) => `data_${i}`);
  const legacyKeys = ['limitify_curweek', ...dayKeys];
  const old = await local.get(legacyKeys);
  const synced = await sync.get(null);

  const source = isObject(old.limitify_curweek) ? old : synced;
  const week = source.limitify_curweek;
  const writes = {};
  if (typeof week?.start === 'number') {
    const days = migrateLegacyWeek(week.start, (i) => source[`data_${i}`]);
    for (const [date, day] of Object.entries(days)) writes[dayStorageKey(date)] = day;
  }

  // Week snapshots that other devices published in the old format.
  const syncRemovals = [...legacyKeys];
  const index = isObject(synced.screentime_sync_usage_machines)
    ? { ...synced.screentime_sync_usage_machines } : {};
  for (const [id, meta] of Object.entries(index)) {
    const prefix = `screentime_sync_usage_${id}`;
    if (id !== machineId && typeof meta?.weekStart === 'number') {
      const days = migrateLegacyWeek(meta.weekStart, (i) => synced[`${prefix}_data_${i}`]);
      for (const [date, day] of Object.entries(days)) {
        const key = remoteStorageKey(date);
        writes[key] = { ...writes[key], [id]: day };
      }
    }
    if (id === machineId || Date.now() - (meta?.updatedAt || 0) > STALE_DEVICE_MS) {
      delete index[id];
      syncRemovals.push(`${prefix}_meta`, ...dayKeys.map((key) => `${prefix}_${key}`));
    }
  }

  await local.set({ ...writes, [SCHEMA]: 2 });
  await local.remove([...legacyKeys, 'limitify_curtab']);
  await sync.remove(syncRemovals);
  await sync.set({
    [BLOCKED]: cleanBlocked(synced[BLOCKED]),
    screentime_sync_usage_machines: index,
  });
}

/** Asks new people which sites to limit, unless their other devices already did. */
async function welcome() {
  const guard = await readGuard(Date.now());
  if (guard.settings.welcomed || hasRules(guard)) return;
  await chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
}

// ---------- Tracking ----------

async function getActiveTab() {
  const idleState = await chrome.idle.queryState(IDLE_SECONDS);
  if (idleState === 'locked') return null;

  const win = await chrome.windows.getLastFocused().catch(() => null);
  if (!win?.focused) return null;

  const [tab] = await chrome.tabs.query({ active: true, windowId: win.id });
  // No input for a while only counts if something is playing.
  if (!tab || (idleState === 'idle' && !tab.audible)) return null;
  return tab;
}

async function tick() {
  const now = Date.now();
  const { session, streak } = await memory.get(['session', 'streak']);
  const end = session?.host ? creditEnd(session.lastAt, now) : 0;
  const counted = end > session?.lastAt;
  if (counted) {
    // Cleared before counting: if the worker dies in between we lose a few
    // seconds instead of counting them twice.
    await memory.set({ session: null });
    // Blocks still have to be enforced if this fails.
    await credit(session.host, session.lastAt, end)
      .catch((error) => console.warn('ScreenTime: could not save time', error));
  }

  // Read after counting, so a limit takes effect the moment it is reached.
  const guard = await readGuard(now);
  await enforceBlocks(guard, now);

  const tab = await getActiveTab();
  const host = hostFromUrl(tab?.url);
  const tracked = isCounted(host, guard.settings, now) && !isClosed(guard, host, now);
  await memory.set({ session: tracked ? { host, lastAt: now } : null });

  await scheduleDeadline(guard, tracked ? host : null, now);
  await showCountdown(guard, host, now);
  if (counted && guard.settings.pausedUntil <= now) {
    await updateStreak(streak, session.lastAt, end, guard.settings);
  }
  await publish(now).catch((error) => log('publish failed', error));
}

async function credit(host, from, to) {
  const chunks = splitByDay(from, to);
  const stored = await local.get(chunks.map(({ date }) => dayStorageKey(date)));
  for (const { date, seconds } of chunks) {
    const day = stored[dayStorageKey(date)] || (stored[dayStorageKey(date)] = {});
    day[host] = (day[host] || 0) + seconds;
  }
  await local.set(stored);
  log(`+${((to - from) / 1000).toFixed(1)}s`, host);
}

async function updateStreak(streak, from, to, settings) {
  const continued = streak && from - streak.lastAt < STREAK_RESET_MS;
  const next = { ms: (continued ? streak.ms : 0) + (to - from), lastAt: to };
  if (settings.reminderMin > 0 && next.ms >= settings.reminderMin * 60 * 1000) {
    next.ms = 0;
    await remind(settings.reminderMin).catch((error) => log('reminder failed', error));
  }
  await memory.set({ streak: next });
}

async function remind(minutes) {
  if (!(await chrome.permissions.contains({ permissions: ['notifications'] }))) return;
  const span = minutes % 60 === 0 ? `${minutes / 60} hour${minutes === 60 ? '' : 's'}` : `${minutes} minutes`;
  await chrome.notifications.create('screentime-break', {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: 'Time for a break?',
    message: `You've been browsing for ${span} without stopping.`,
  });
}

// ---------- Blocking ----------

async function readGuard(now) {
  const stored = await sync.get([BLOCKED, SETTINGS]);
  const today = dateKey(now);
  const usage = await local.get([dayStorageKey(today), remoteStorageKey(today)]);
  return {
    spent: buildHistory(usage)[today] || {},
    blocked: cleanBlocked(stored[BLOCKED]),
    settings: settleSettings(stored[SETTINGS], now),
  };
}

async function writeGuard(guard) {
  await sync.set({ [BLOCKED]: guard.blocked, [SETTINGS]: guard.settings });
}

async function enforceBlocks(guard, now) {
  const tabs = await chrome.tabs.query({});
  const opening = new Set(navigated);
  navigated.clear();
  if (!hasRules(guard)) return;

  const closing = tabs.map((tab) => ({ tab, url: tab.pendingUrl || tab.url }))
    .filter(({ url }) => isClosed(guard, hostFromUrl(url), now));
  // Tabs that were already open when a block began aren't attempts.
  await countAttempts(closing.filter(({ tab }) => tab.pendingUrl || opening.has(tab.id))
    .map(({ url }) => hostFromUrl(url)), now);
  await Promise.all(closing.map(async ({ tab, url }) => {
    const page = chrome.runtime.getURL(`blocked.html#${encodeURIComponent(url)}`);
    try {
      await chrome.tabs.update(tab.id, { url: page });
    } catch {
      // Extension pages can't open in incognito tabs, so close those.
      await chrome.tabs.remove(tab.id).catch(() => {});
    }
  }));
}

async function countAttempts(hosts, now) {
  if (hosts.length === 0) return;
  const date = dateKey(now);
  const { [ATTEMPTS]: stored } = await local.get(ATTEMPTS);
  const counts = stored?.date === date ? stored.counts : {};
  for (const host of hosts) counts[host] = (counts[host] || 0) + 1;
  await local.set({ [ATTEMPTS]: { date, counts } });
}

/** Wakes the worker when a site has to close, rather than up to 30s later. */
async function scheduleDeadline(guard, host, now) {
  const { visits, lockUntil } = guard.settings;
  const ends = [...Object.values(visits).map(({ until }) => until), lockUntil].filter((until) => until > now);
  const left = host ? secondsLeft(guard, host) : Infinity;
  if (left > 0 && left < Infinity) ends.push(now + left * 1000);
  const when = ends.length ? Math.min(...ends) : null;
  const alarm = await chrome.alarms.get(DEADLINE_ALARM);
  // Chrome may push back an alarm set less than 30s ahead, so never set it twice.
  if (alarm && when && Math.abs(alarm.scheduledTime - when) < 1000) return;
  if (when) await chrome.alarms.create(DEADLINE_ALARM, { when });
  else if (alarm) await chrome.alarms.clear(DEADLINE_ALARM);
}

/** When the site in front closes, or now if that isn't soon. */
function closesAt(guard, host, now) {
  const { visits } = guard.settings;
  if (isVisiting(guard.settings, host, now)) return visits[host].until;
  const left = guard.blocked[host] ? 0 : secondsLeft(guard, host);
  return left > 0 && left <= WARN_SECONDS ? now + left * 1000 : now;
}

/** Shows the time left on the toolbar icon: for a lock, a visit, or a limit that is almost used up. */
async function showCountdown(guard, host, now) {
  const { settings } = guard;
  const locked = isLocked(settings, now);
  const until = locked ? settings.lockUntil : closesAt(guard, host, now);
  const minutes = Math.ceil((until - now) / 60000);
  const text = minutes > 99 ? `${Math.round(minutes / 60)}h` : minutes > 0 ? `${minutes}m` : '';
  await chrome.action.setBadgeText({ text });
  if (text) await chrome.action.setBadgeBackgroundColor({ color: locked ? '#3b82f7' : '#dc3b34' });
}

// ---------- Other devices ----------

/** Shares the last 7 days through sync, writing only days that changed. */
async function publish(now, force = false) {
  const { publishedAt = 0 } = await memory.get('publishedAt');
  if (!force && now - publishedAt < PUBLISH_INTERVAL_MS) return;
  await memory.set({ publishedAt: now });

  const today = new Date(now);
  const dates = Array.from({ length: 7 }, (_, i) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() - i));
  const slotKey = (date) => `${SLOT_PREFIX}${machineId}_${date.getDay()}`;
  const days = await local.get(dates.map((date) => dayStorageKey(dateKey(date))));
  const slots = await sync.get(dates.map(slotKey));

  const writes = {};
  for (const date of dates) {
    const d = dateKey(date);
    const s = compactDay(days[dayStorageKey(d)] || {});
    if (Object.keys(s).length === 0) continue;
    const previous = slots[slotKey(date)];
    const changed = previous?.d !== d
      || Object.keys(s).length !== Object.keys(previous.s).length
      || Object.entries(s).some(([host, seconds]) => previous.s[host] !== seconds);
    if (changed) writes[slotKey(date)] = { d, s };
  }
  if (Object.keys(writes).length) await sync.set(writes);
}

/** Copies other devices' days into local storage, where they are kept for good. */
async function importSlots(items) {
  const incoming = {};
  for (const [key, slot] of Object.entries(items)) {
    if (!key.startsWith(SLOT_PREFIX) || !slot?.d) continue;
    const id = key.slice(SLOT_PREFIX.length, key.lastIndexOf('_'));
    if (id === machineId) continue;
    (incoming[slot.d] = incoming[slot.d] || {})[id] = cleanDay(slot.s);
  }
  const keys = Object.keys(incoming).map(remoteStorageKey);
  if (keys.length === 0) return;
  const stored = await local.get(keys);
  for (const [date, devices] of Object.entries(incoming)) {
    const key = remoteStorageKey(date);
    stored[key] = { ...stored[key], ...devices };
  }
  await local.set(stored);
}

async function pruneStaleDevices() {
  const items = await sync.get(null);
  const newest = {};
  for (const [key, slot] of Object.entries(items)) {
    if (!key.startsWith(SLOT_PREFIX)) continue;
    const id = key.slice(SLOT_PREFIX.length, key.lastIndexOf('_'));
    newest[id] = [newest[id] || '', slot?.d || ''].sort()[1];
  }
  const cutoff = dateKey(Date.now() - STALE_DEVICE_MS);
  const stale = Object.keys(items).filter((key) => key.startsWith(SLOT_PREFIX)
    && newest[key.slice(SLOT_PREFIX.length, key.lastIndexOf('_'))] < cutoff);
  if (stale.length) await sync.remove(stale);
}

// ---------- Messages from the popup and blocked page ----------

const PLAIN_SETTINGS = ['trackMode', 'ignored', 'only', 'reminderMin', 'pausedUntil', 'welcomed'];

const actions = {
  getState: (guard) => guard,
  setRule: (guard, { host, rule }, now) => {
    const clean = hostFromInput(host) || hostFromUrl(`http://${host}`);
    if (!clean) throw new Error("That doesn't look like a website.");
    if (rule !== BLOCK && !(rule >= 0)) throw new Error(`Unknown rule: ${rule}`);
    return setRule(guard, clean, rule, now);
  },
  undoRule: (guard, message, now) => undoRule(guard, now),
  requestUnblock: (guard, { host }, now) => requestUnblock(guard, host, now),
  confirmUnblock: (guard, { host }, now) => confirmUnblock(guard, host, now),
  startVisit: (guard, { host }, now) => startVisit(guard, host, now),
  endVisit: (guard, { host }) => endVisit(guard, host),
  setUnblockMin: (guard, { value }, now) => setUnblockMin(guard, value, now),
  lock: (guard, { until }, now) => lockBlocks(guard, until, now),
  updateSettings: (guard, { changes }) => ({
    ...guard,
    settings: {
      ...guard.settings,
      ...Object.fromEntries(Object.entries(changes).filter(([key]) => PLAIN_SETTINGS.includes(key))),
    },
  }),
};

async function handleMessage(message) {
  if (message.type === 'import') {
    const writes = mergeBackup(message.backup, await local.get(null), machineId);
    await local.set(writes);
    return { days: Object.keys(writes).length };
  }
  const action = actions[message.type];
  if (!action) throw new Error(`Unknown message: ${message.type}`);

  const now = Date.now();
  const before = await readGuard(now);
  const after = action(before, message, now);
  if (after !== before) await writeGuard(after);
  // The change is saved by now, so a failure here must not look like it wasn't.
  await tick().catch((error) => console.warn('ScreenTime:', error));
  const { [ATTEMPTS]: attempts } = await local.get(ATTEMPTS);
  return {
    ...after,
    attempts: attempts?.date === dateKey(now) ? attempts.counts : {},
  };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  enqueue(() => handleMessage(message)).then(
    (data) => sendResponse({ ok: true, data }),
    (error) => sendResponse({ ok: false, error: error.message }),
  );
  return true;
});

// ---------- Events ----------
// Each one just means "look again"; tick() works out what actually changed.

chrome.runtime.onInstalled.addListener(({ reason }) => {
  queueTick();
  if (reason === 'install') run(welcome);
});
chrome.runtime.onStartup.addListener(() => {
  run(pruneStaleDevices);
  queueTick();
});
chrome.alarms.onAlarm.addListener(({ name }) => {
  if (name === HEARTBEAT_ALARM || name === DEADLINE_ALARM) queueTick();
  else chrome.alarms.clear(name); // weeklyReset from older versions
});
chrome.idle.onStateChanged.addListener(queueTick);
chrome.windows.onFocusChanged.addListener(queueTick);
chrome.tabs.onActivated.addListener(queueTick);
chrome.tabs.onRemoved.addListener(queueTick);
chrome.tabs.onReplaced.addListener(queueTick);
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.url) navigated.add(tabId);
  if (change.url || change.audible !== undefined) queueTick();
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'sync') return;
  if (changes[BLOCKED] || changes[SETTINGS]) queueTick();
  const slots = Object.fromEntries(Object.entries(changes)
    .filter(([key]) => key.startsWith(SLOT_PREFIX))
    .map(([key, { newValue }]) => [key, newValue]));
  if (Object.keys(slots).length) run(() => importSlots(slots));
});

chrome.runtime.setUninstallURL('https://forms.gle/3f8MTHYmVVpL9jCK9');
