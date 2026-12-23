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

export const DEFAULT_SETTINGS = {
  trackMode: 'all', // 'all' = everything except `ignored`, 'only' = just `only`
  ignored: [],
  only: [],
  reminderMin: 0,
  unblockDelayMin: 5,
  pendingDelay: null, // { value, at } while a shorter delay waits to apply
  lockUntil: 0,
  pending: {}, // host -> timestamp when the unblock can be confirmed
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
// Guard = { blocked: { host: true }, settings }. These functions never mutate.

export function cleanBlocked(raw) {
  const blocked = {};
  if (!isObject(raw)) return blocked;
  for (const [key, on] of Object.entries(raw)) {
    const host = on === true ? hostFromUrl(`https://${key}`) : null;
    if (host) blocked[host] = true;
  }
  return blocked;
}

/** Fills defaults, applies a delay change that is due, drops stale requests. */
export function settleSettings(raw, now) {
  const settings = { ...DEFAULT_SETTINGS, ...(isObject(raw) ? raw : {}) };
  if (settings.pendingDelay && settings.pendingDelay.at <= now) {
    settings.unblockDelayMin = settings.pendingDelay.value;
    settings.pendingDelay = null;
  }
  settings.pending = Object.fromEntries(
    Object.entries(settings.pending || {}).filter(([, at]) => now < at + UNBLOCK_WINDOW_MS));
  return settings;
}

export const isLocked = (settings, now) => settings.lockUntil > now;

function withoutPending(settings, host) {
  const pending = { ...settings.pending };
  delete pending[host];
  return { ...settings, pending };
}

export function blockHost(guard, host) {
  return {
    blocked: { ...guard.blocked, [host]: true },
    settings: withoutPending(guard.settings, host),
  };
}

function removeBlock(guard, host) {
  const blocked = { ...guard.blocked };
  delete blocked[host];
  return { blocked, settings: withoutPending(guard.settings, host) };
}

export function requestUnblock(guard, host, now) {
  const { settings, blocked } = guard;
  if (!blocked[host]) return guard;
  if (isLocked(settings, now)) throw new Error('Blocks are locked right now.');
  if (settings.unblockDelayMin <= 0) return removeBlock(guard, host);
  if (settings.pending[host]) return guard;
  const readyAt = now + settings.unblockDelayMin * 60 * 1000;
  return { blocked, settings: { ...settings, pending: { ...settings.pending, [host]: readyAt } } };
}

export function cancelUnblock(guard, host) {
  return { ...guard, settings: withoutPending(guard.settings, host) };
}

export function confirmUnblock(guard, host, now) {
  if (isLocked(guard.settings, now)) throw new Error('Blocks are locked right now.');
  const readyAt = guard.settings.pending[host];
  if (!readyAt || now < readyAt) throw new Error('The wait is not over yet.');
  return removeBlock(guard, host);
}

/** Longer waits apply at once. Shorter ones have to sit out the current wait. */
export function setUnblockDelay(guard, minutes, now) {
  const { settings, blocked } = guard;
  const current = settings.unblockDelayMin;
  if (minutes >= current || Object.keys(blocked).length === 0) {
    return { blocked, settings: { ...settings, unblockDelayMin: minutes, pendingDelay: null } };
  }
  if (isLocked(settings, now)) throw new Error('Blocks are locked right now.');
  const pendingDelay = { value: minutes, at: now + current * 60 * 1000 };
  return { blocked, settings: { ...settings, pendingDelay } };
}

/** A lock can be extended but never shortened, and it voids pending unblocks. */
export function lockBlocks(guard, until, now) {
  const { settings, blocked } = guard;
  const lockUntil = Math.max(settings.lockUntil, Math.min(until, now + DAY_SECONDS * 1000));
  return { blocked, settings: { ...settings, lockUntil, pending: {}, pendingDelay: null } };
}
