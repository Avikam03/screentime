// Pure logic shared by the service worker, the popup and the blocked page.
// Nothing in here touches chrome.*, so all of it is covered by `npm test`.

export const HEARTBEAT_MS = 30 * 1000;
// If we haven't heard from Chrome for longer than this, the machine was asleep
// or Chrome was suspended, so the gap is not screen time.
export const MAX_GAP_MS = 150 * 1000;
export const UNBLOCK_WINDOW_MS = 10 * 60 * 1000;

const DAY_SECONDS = 24 * 60 * 60;
const DAY_PREFIX = 'day_';
const REMOTE_PREFIX = 'remote_';

// How hard it is to open a blocked site for a few minutes. `steps` is what the
// blocked page asks for, `wait` is in seconds. Higher is harder.
export const EASY = 1;
export const MEDIUM = 2;
export const HARD = 3;
export const STRICT = 4;
const VISIT_LEVELS = {
  [EASY]: { steps: ['wait'], wait: 10, grows: false },
  [MEDIUM]: { steps: ['reason', 'wait'], wait: 30, grows: true },
  [HARD]: { steps: ['reason', 'copy', 'wait'], wait: 60, grows: true },
  [STRICT]: null, // no visits
};

export const DEFAULT_SETTINGS = {
  trackMode: 'all', // 'all' = everything except `ignored`, 'only' = just `only`
  ignored: [],
  only: [],
  reminderMin: 0,
  unblockDelayMin: 5,
  pendingDelay: null, // { value, at } while a shorter delay waits to apply
  lockUntil: 0,
  schedules: {}, // id -> { hosts, days: [0-6], start, end }, times in minutes after midnight
  pendingSchedules: {}, // id -> { value, at } while a looser schedule waits, value null = removed
  pending: {}, // host -> timestamp when the unblock can be confirmed
  difficulty: MEDIUM,
  visitMin: 5, // how long a quick visit opens a blocked site
  visitsPerDay: 3, // per site
  pendingVisitRules: {}, // difficulty/visitMin/visitsPerDay -> { value, at } while a looser rule waits
  visits: {}, // host -> { date, used, until }
  limits: {}, // host -> minutes a day
  pendingLimits: {}, // host -> { value, at } while a looser limit waits, value 0 = none
  pausedUntil: 0,
};

export function isObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

// ---------- Hosts ----------

function stripAlias(hostname) {
  const stripped = hostname.replace(/^(www\d*|m)\./, '');
  return stripped.includes('.') ? stripped : hostname;
}

/** Hostname used for tracking and blocking, or null for non-web pages. */
export function hostFromUrl(rawUrl) {
  try {
    const { protocol, hostname } = new URL(rawUrl);
    if (protocol !== 'http:' && protocol !== 'https:') return null;
    return hostname ? stripAlias(hostname.replace(/\.$/, '')) : null;
  } catch {
    return null;
  }
}

/** Turns what a person types ("https://www.reddit.com/r/all") into a host. */
export function hostFromInput(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  const host = hostFromUrl(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  return host && /\.[a-z0-9-]{2,}$/i.test(host) ? host : null;
}

/** Pausing skips sites with a limit, or it would be a way around the limit. */
export function isCounted(host, settings, now) {
  if (!host) return false;
  if (settings.limits[host]) return true;
  return settings.pausedUntil <= now && shouldTrack(host, settings);
}

export function shouldTrack(host, settings) {
  if (!host) return false;
  return settings.trackMode === 'only'
    ? settings.only.includes(host)
    : !settings.ignored.includes(host);
}

// ---------- Dates ----------

export function dateKey(date) {
  const d = new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The seven local dates (Sunday first) of the week `offset` weeks from now. */
export function weekDates(offset = 0, now = Date.now()) {
  const d = new Date(now);
  const sunday = d.getDate() - d.getDay() + offset * 7;
  return Array.from({ length: 7 }, (_, i) =>
    dateKey(new Date(d.getFullYear(), d.getMonth(), sunday + i)));
}

const dayStart = (key) => {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
};

export function monthDates(offset = 0, now = Date.now()) {
  const d = new Date(now);
  const days = new Date(d.getFullYear(), d.getMonth() + offset + 1, 0).getDate();
  return Array.from({ length: days }, (_, i) =>
    dateKey(new Date(d.getFullYear(), d.getMonth() + offset, i + 1)));
}

/** How many weeks away from this one a date is. 0 = this week, -1 = last week. */
export function weekOffset(key, now = Date.now()) {
  const sunday = dayStart(weekDates(0, now)[0]);
  const days = Math.round((dayStart(key) - sunday) / (DAY_SECONDS * 1000));
  return Math.floor(days / 7);
}

export function monthOffset(key, now = Date.now()) {
  const d = new Date(now);
  const day = dayStart(key);
  return (day.getFullYear() - d.getFullYear()) * 12 + day.getMonth() - d.getMonth();
}

/** Splits [from, to) at local midnights into { date, seconds } chunks. */
export function splitByDay(from, to) {
  const chunks = [];
  let cursor = from;
  while (cursor < to) {
    const d = new Date(cursor);
    const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
    const end = Math.min(to, midnight);
    chunks.push({ date: dateKey(cursor), seconds: (end - cursor) / 1000 });
    cursor = end;
  }
  return chunks;
}

/** End of the period that can honestly be counted for a session last seen at `lastAt`. */
export function creditEnd(lastAt, now) {
  if (!(now > lastAt)) return lastAt; // clock moved backwards, or bad data
  return now - lastAt > MAX_GAP_MS ? lastAt + HEARTBEAT_MS : now;
}

// ---------- Usage data ----------

export const dayStorageKey = (date) => DAY_PREFIX + date;
export const remoteStorageKey = (date) => REMOTE_PREFIX + date;

/** Keeps valid entries only, merging www./m. variants of the same site. */
export function cleanDay(raw, maxSeconds = DAY_SECONDS) {
  const day = {};
  if (!isObject(raw)) return day;
  for (const [key, seconds] of Object.entries(raw)) {
    // Old versions stored a running "total" beside the sites.
    if (key === 'total') continue;
    if (typeof seconds !== 'number' || !(seconds > 0) || seconds > maxSeconds) continue;
    const host = hostFromUrl(`https://${key}`);
    if (host) day[host] = Math.min(maxSeconds, (day[host] || 0) + seconds);
  }
  return day;
}

/** Turns the old data_0..data_6 + week layout into { 'YYYY-MM-DD': day }. */
export function migrateLegacyWeek(weekStart, getDay, now = Date.now()) {
  const result = {};
  const start = new Date(weekStart);
  for (let i = 0; i < 7; i++) {
    const dayStart = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i).getTime();
    if (dayStart > now) break;
    // Nobody can spend more time on a site than has passed that day. Older
    // versions recorded such values, so drop them instead of keeping them.
    const possible = Math.min(DAY_SECONDS, (now - dayStart) / 1000);
    const day = cleanDay(getDay(i), possible);
    if (Object.keys(day).length) result[dateKey(dayStart)] = day;
  }
  return result;
}

export function dayTotal(day) {
  return Object.values(day || {}).reduce((sum, seconds) => sum + seconds, 0);
}

export function sumDays(days) {
  const result = {};
  for (const day of days) {
    for (const [host, seconds] of Object.entries(day || {})) {
      result[host] = (result[host] || 0) + seconds;
    }
  }
  return result;
}

/**
 * Combines this device and the others into { date: { host: seconds } }.
 * @returns {Record<string, Record<string, number>>}
 */
export function buildHistory(local) {
  const history = {};
  for (const [key, value] of Object.entries(local)) {
    if (!isObject(value)) continue;
    if (key.startsWith(DAY_PREFIX)) {
      const date = key.slice(DAY_PREFIX.length);
      history[date] = sumDays([history[date], value]);
    } else if (key.startsWith(REMOTE_PREFIX)) {
      const date = key.slice(REMOTE_PREFIX.length);
      history[date] = sumDays([history[date], ...Object.values(value)]);
    }
  }
  return history;
}

/** Largest sites first until the slot would exceed sync's per-item limit. */
export function compactDay(day, maxBytes = 3000) {
  const result = {};
  let bytes = 0;
  for (const [host, seconds] of Object.entries(day).sort((a, b) => b[1] - a[1])) {
    const rounded = Math.round(seconds);
    bytes += host.length + String(rounded).length + 4;
    if (rounded < 1 || bytes > maxBytes) break;
    result[host] = rounded;
  }
  return result;
}

// ---------- Formatting ----------

export function formatDuration(seconds) {
  const minutes = Math.floor(seconds / 60);
  if (minutes >= 60) return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return minutes > 0 ? `${minutes}m` : `${Math.floor(seconds)}s`;
}

export function formatLimit(minutes) {
  return minutes % 60 === 0 ? `${minutes / 60}h` : `${minutes}m`;
}

export function formatCountdown(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const pad = (n) => String(n).padStart(2, '0');
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(total % 60)}`
    : `${minutes}:${pad(total % 60)}`;
}

// ---------- Export / import ----------

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function buildBackup(local, machineId) {
  const devices = {};
  const put = (id, date, day) => {
    (devices[id] = devices[id] || {})[date] = day;
  };
  for (const [key, value] of Object.entries(local)) {
    if (!isObject(value)) continue;
    if (key.startsWith(DAY_PREFIX)) put(machineId, key.slice(DAY_PREFIX.length), value);
    if (key.startsWith(REMOTE_PREFIX)) {
      for (const [id, day] of Object.entries(value)) put(id, key.slice(REMOTE_PREFIX.length), day);
    }
  }
  return { app: 'screentime', version: 1, devices };
}

/**
 * Storage writes needed to merge a backup. Takes the larger value per site, so
 * importing the same file twice never double counts. Throws if it isn't ours.
 */
export function mergeBackup(backup, local, machineId) {
  if (!isObject(backup) || backup.app !== 'screentime' || !isObject(backup.devices)) {
    throw new Error("This isn't a ScreenTime backup file.");
  }
  const writes = {};
  const current = (key) => writes[key] || local[key] || {};
  const maxMerge = (a, b) => {
    const merged = { ...a };
    for (const [host, s] of Object.entries(b)) merged[host] = Math.max(merged[host] || 0, s);
    return merged;
  };
  for (const [id, days] of Object.entries(backup.devices)) {
    if (!isObject(days)) continue;
    for (const [date, raw] of Object.entries(days)) {
      if (!DATE_PATTERN.test(date)) continue;
      const day = cleanDay(raw);
      if (!Object.keys(day).length) continue;
      if (id === machineId) {
        const key = dayStorageKey(date);
        writes[key] = maxMerge(current(key), day);
      } else {
        const key = remoteStorageKey(date);
        writes[key] = { ...current(key), [id]: maxMerge(current(key)[id], day) };
      }
    }
  }
  return writes;
}

export function buildCsv(history) {
  const rows = ['date,website,seconds'];
  for (const date of Object.keys(history).sort()) {
    const sites = Object.entries(history[date]).sort((a, b) => b[1] - a[1]);
    for (const [host, seconds] of sites) rows.push(`${date},${host},${Math.round(seconds)}`);
  }
  return `${rows.join('\n')}\n`;
}

// ---------- Blocking ----------
// Guard = { blocked: { host: true }, settings, spent: today's { host: seconds } }.
// These functions never mutate.

export function cleanBlocked(raw) {
  const blocked = {};
  if (!isObject(raw)) return blocked;
  for (const [key, on] of Object.entries(raw)) {
    const host = on === true ? hostFromUrl(`https://${key}`) : null;
    if (host) blocked[host] = true;
  }
  return blocked;
}

/** Fills defaults, applies changes that are due, drops stale requests and visits. */
export function settleSettings(raw, now) {
  const settings = { ...DEFAULT_SETTINGS, ...(isObject(raw) ? raw : {}) };
  if (settings.pendingDelay && settings.pendingDelay.at <= now) {
    settings.unblockDelayMin = settings.pendingDelay.value;
    settings.pendingDelay = null;
  }
  settings.pending = Object.fromEntries(
    Object.entries(settings.pending || {}).filter(([, at]) => now < at + UNBLOCK_WINDOW_MS));
  settings.pendingVisitRules = { ...settings.pendingVisitRules };
  for (const [rule, { value, at }] of Object.entries(settings.pendingVisitRules)) {
    if (at > now) continue;
    settings[rule] = value;
    delete settings.pendingVisitRules[rule];
  }
  settings.limits = { ...settings.limits };
  settings.pendingLimits = { ...settings.pendingLimits };
  for (const [host, { value, at }] of Object.entries(settings.pendingLimits)) {
    if (at > now) continue;
    if (value > 0) settings.limits[host] = value;
    else delete settings.limits[host];
    delete settings.pendingLimits[host];
  }
  settings.schedules = { ...settings.schedules };
  settings.pendingSchedules = { ...settings.pendingSchedules };
  for (const [id, { value, at }] of Object.entries(settings.pendingSchedules)) {
    if (at > now) continue;
    if (value) settings.schedules[id] = value;
    else delete settings.schedules[id];
    delete settings.pendingSchedules[id];
  }
  const today = dateKey(now);
  settings.visits = Object.fromEntries(
    Object.entries(settings.visits || {}).filter(([, v]) => v.date === today || v.until > now));
  return settings;
}

export const hasRules = ({ blocked, settings }) =>
  [blocked, settings.limits, settings.schedules].some((rules) => Object.keys(rules).length > 0);

export const isLocked = (settings, now) => settings.lockUntil > now;

function refuseWhileLocked(settings, now) {
  if (isLocked(settings, now)) throw new Error('Blocks are locked right now.');
}

function withoutPending(settings, host) {
  const pending = { ...settings.pending };
  delete pending[host];
  return { ...settings, pending };
}

export function blockHost(guard, host) {
  return {
    ...guard,
    blocked: { ...guard.blocked, [host]: true },
    settings: withoutPending(guard.settings, host),
  };
}

function removeBlock(guard, host) {
  const blocked = { ...guard.blocked };
  delete blocked[host];
  // Otherwise blocking the site again right away would leave it open.
  const { settings } = endVisit(guard, host);
  return { ...guard, blocked, settings: withoutPending(settings, host) };
}

// A quick visit opens a blocked site for a few minutes without removing the
// block. The blocked page asks for a reason and makes you wait a moment first.

export function visitsLeft(settings, host, now) {
  if (settings.difficulty === STRICT) return 0;
  const visit = settings.visits[host];
  const used = visit?.date === dateKey(now) ? visit.used : 0;
  return Math.max(0, settings.visitsPerDay - used);
}

/** What the blocked page asks for before a visit, in order. */
export const visitSteps = (settings) => VISIT_LEVELS[settings.difficulty]?.steps ?? [];

/** Seconds to sit through before a visit. Unless it's easy, every visit that day takes longer. */
export function visitWait(settings, host, now) {
  const { wait, grows } = VISIT_LEVELS[settings.difficulty];
  return grows ? wait * (settings.visitsPerDay - visitsLeft(settings, host, now) + 1) : wait;
}

export const isVisiting = (settings, host, now) => (settings.visits[host]?.until || 0) > now;

export function secondsLeft({ settings, spent }, host) {
  const minutes = settings.limits[host];
  return minutes ? minutes * 60 - (spent?.[host] || 0) : Infinity;
}

// Half a second of slack, so an alarm set for the exact moment isn't too early.
export const isLimitReached = (guard, host) => secondsLeft(guard, host) < 0.5;

/** What keeps the site closed right now: 'block', 'schedule', 'limit', or null if it's open. */
export function closedBy(guard, host, now) {
  const { blocked, settings } = guard;
  if (isVisiting(settings, host, now)) return null;
  if (blocked[host]) return 'block';
  if (scheduledUntil(settings, host, now)) return 'schedule';
  return isLimitReached(guard, host) ? 'limit' : null;
}

export const isClosed = (guard, host, now) => closedBy(guard, host, now) !== null;

export function startVisit(guard, host, now) {
  const { settings } = guard;
  if (!isClosed(guard, host, now)) return guard;
  refuseWhileLocked(settings, now);
  if (settings.difficulty === STRICT) throw new Error('Quick visits are turned off.');
  const left = visitsLeft(settings, host, now);
  if (left <= 0) throw new Error('No quick visits left today.');
  const visit = {
    date: dateKey(now),
    used: settings.visitsPerDay - left + 1,
    until: now + settings.visitMin * 60 * 1000,
  };
  return { ...guard, settings: { ...settings, visits: { ...settings.visits, [host]: visit } } };
}

/** Closes the site early. The visit still counts towards the day. */
export function endVisit(guard, host) {
  const { settings } = guard;
  const visit = settings.visits[host];
  if (!visit) return guard;
  return { ...guard, settings: { ...settings, visits: { ...settings.visits, [host]: { ...visit, until: 0 } } } };
}

/** Stricter visit rules apply at once. Looser ones sit out the unblock wait. */
export function setVisitRule(guard, rule, value, now) {
  const { settings } = guard;
  const pendingVisitRules = { ...settings.pendingVisitRules };
  delete pendingVisitRules[rule];
  const isStricter = rule === 'difficulty' ? value >= settings[rule] : value <= settings[rule];
  if (isStricter || settings.unblockDelayMin <= 0 || !hasRules(guard)) {
    return { ...guard, settings: { ...settings, [rule]: value, pendingVisitRules } };
  }
  refuseWhileLocked(settings, now);
  pendingVisitRules[rule] = { value, at: now + settings.unblockDelayMin * 60 * 1000 };
  return { ...guard, settings: { ...settings, pendingVisitRules } };
}

/** Minutes a day, 0 for no limit. Like visits, only a looser limit has to wait. */
export function setLimit(guard, host, minutes, now) {
  const { settings } = guard;
  const current = settings.limits[host] || Infinity;
  const pendingLimits = { ...settings.pendingLimits };
  delete pendingLimits[host];
  if ((minutes || Infinity) <= current || settings.unblockDelayMin <= 0) {
    const limits = { ...settings.limits, [host]: minutes };
    if (!minutes) delete limits[host];
    return { ...guard, settings: { ...settings, limits, pendingLimits } };
  }
  refuseWhileLocked(settings, now);
  pendingLimits[host] = { value: minutes, at: now + settings.unblockDelayMin * 60 * 1000 };
  return { ...guard, settings: { ...settings, pendingLimits } };
}

export function requestUnblock(guard, host, now) {
  const { settings, blocked } = guard;
  if (!blocked[host]) return guard;
  refuseWhileLocked(settings, now);
  if (settings.unblockDelayMin <= 0) return removeBlock(guard, host);
  if (settings.pending[host]) return guard;
  const readyAt = now + settings.unblockDelayMin * 60 * 1000;
  return { ...guard, settings: { ...settings, pending: { ...settings.pending, [host]: readyAt } } };
}

export function cancelUnblock(guard, host) {
  return { ...guard, settings: withoutPending(guard.settings, host) };
}

export function confirmUnblock(guard, host, now) {
  refuseWhileLocked(guard.settings, now);
  const readyAt = guard.settings.pending[host];
  if (!readyAt || now < readyAt) throw new Error('The wait is not over yet.');
  return removeBlock(guard, host);
}

/** Longer waits apply at once. Shorter ones have to sit out the current wait. */
export function setUnblockDelay(guard, minutes, now) {
  const { settings } = guard;
  const current = settings.unblockDelayMin;
  if (minutes >= current || !hasRules(guard)) {
    return { ...guard, settings: { ...settings, unblockDelayMin: minutes, pendingDelay: null } };
  }
  refuseWhileLocked(settings, now);
  const pendingDelay = { value: minutes, at: now + current * 60 * 1000 };
  return { ...guard, settings: { ...settings, pendingDelay } };
}

/** A lock can be extended but never shortened. It voids anything pending and ends visits. */
export function lockBlocks(guard, until, now) {
  const { settings } = guard;
  const lockUntil = Math.max(settings.lockUntil, Math.min(until, now + DAY_SECONDS * 1000));
  const visits = Object.fromEntries(
    Object.entries(settings.visits).map(([host, visit]) => [host, { ...visit, until: 0 }]));
  return {
    ...guard,
    settings: {
      ...settings, lockUntil, visits, pending: {}, pendingDelay: null, pendingVisitRules: {}, pendingLimits: {},
      pendingSchedules: {},
    },
  };
}

// ---------- Averages ----------

/** Seconds a day on a site over the last 7 days, without today and days with no browsing. */
export function siteAverage(history, host, now) {
  const today = new Date(now);
  const days = Array.from({ length: 7 }, (_, i) =>
    history[dateKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - i - 1).getTime())])
    .filter((day) => day && Object.keys(day).length > 0);
  return days.length ? days.reduce((sum, day) => sum + (day[host] || 0), 0) / days.length : 0;
}

// ---------- Schedules ----------
// A schedule belongs to the day it starts on. If it ends at or before its start
// time, it runs into the next day.

const DAY_MINUTES = 24 * 60;
const WEEK_MINUTES = 7 * DAY_MINUTES;

/** When the schedule's run that starts `offset` days from today begins and ends, or null. */
function scheduleRun({ days, start, end }, offset, now) {
  const today = new Date(now);
  const at = (day, minutes) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() + day, 0, minutes).getTime();
  if (!days.includes(new Date(at(offset, 0)).getDay())) return null;
  return { from: at(offset, start), to: at(end > start ? offset : offset + 1, end) };
}

/** When schedules next leave the site open: 0 if none is running, Infinity if they never do. */
export function scheduledUntil(settings, host, now) {
  const schedules = Object.values(settings.schedules).filter(({ hosts }) => hosts.includes(host));
  let until = 0;
  // One run can lead straight into the next. They repeat every week.
  for (let time = now; time < now + 8 * DAY_SECONDS * 1000; time = until) {
    const runs = schedules.flatMap((schedule) => [-1, 0].map((offset) => scheduleRun(schedule, offset, time)));
    const ends = runs.filter((run) => run && run.from <= time && time < run.to).map(({ to }) => to);
    if (ends.length === 0) return until;
    until = Math.max(...ends);
  }
  return Infinity;
}

/** A clock time, with the weekday if it's a day or more away. */
export function formatUntil(time, now) {
  const weekday = time - now >= DAY_SECONDS * 1000 ? { weekday: 'long' } : {};
  return new Date(time).toLocaleTimeString([], { ...weekday, hour: 'numeric', minute: '2-digit' });
}

/** When the next schedule starts, looking as far as the end of tomorrow. */
export function nextScheduleStart(settings, now) {
  const runs = Object.values(settings.schedules)
    .flatMap((schedule) => [0, 1].map((offset) => scheduleRun(schedule, offset, now)));
  return Math.min(Infinity, ...runs.filter((run) => run && run.from > now).map(({ from }) => from));
}

/** Whether `next` blocks at least everything that `current` does. */
function coversSchedule(next, current) {
  const minutesOfWeek = ({ days, start, end }) => {
    const minutes = new Set();
    const length = end > start ? end - start : end + DAY_MINUTES - start;
    for (const day of days) {
      for (let i = 0; i < length; i++) minutes.add((day * DAY_MINUTES + start + i) % WEEK_MINUTES);
    }
    return minutes;
  };
  const covered = minutesOfWeek(next);
  return current.hosts.every((host) => next.hosts.includes(host))
    && [...minutesOfWeek(current)].every((minute) => covered.has(minute));
}

/** Adds, changes or (with null) removes a schedule. Only blocking less has to wait. */
export function setSchedule(guard, id, schedule, now) {
  const { settings } = guard;
  const current = settings.schedules[id];
  const pendingSchedules = { ...settings.pendingSchedules };
  delete pendingSchedules[id];
  if (!current || (schedule && coversSchedule(schedule, current)) || settings.unblockDelayMin <= 0) {
    const schedules = { ...settings.schedules, [id]: schedule };
    if (!schedule) delete schedules[id];
    return { ...guard, settings: { ...settings, schedules, pendingSchedules } };
  }
  refuseWhileLocked(settings, now);
  pendingSchedules[id] = { value: schedule, at: now + settings.unblockDelayMin * 60 * 1000 };
  return { ...guard, settings: { ...settings, pendingSchedules } };
}
