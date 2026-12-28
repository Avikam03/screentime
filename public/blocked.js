import {
  BLOCK, buildHistory, closedBy, dateKey, formatCountdown, formatDuration, formatLimit, hostFromUrl, isLocked, PAUSE_SECONDS,
  settleSettings, visitsLeft,
} from './core.js';
import { findIcon } from './icon.js';

const readTarget = () => decodeURIComponent(location.hash.slice(1));
let target = readTarget();
const host = hostFromUrl(target);
const $ = (id) => document.getElementById(id);
const isInFront = () => document.visibilityState === 'visible';

let guard = null;
let secondsSpent = 0; // on this site today
let isPausing = false; // the moment between asking to open the site and opening it
let secondsToWait = 0;

async function send(type, rest = {}) {
  let error = '';
  try {
    const response = await chrome.runtime.sendMessage({ type, host, ...rest });
    if (response?.ok) guard = response.data;
    else error = response?.error || 'Something went wrong. Try again.';
  } catch {
    // Happens when the extension was updated while this page was open.
    error = 'Something went wrong. Reload this page and try again.';
  }
  // Refreshes in the background don't wipe the answer to a click.
  if (error || type !== 'getState') $('error').textContent = error;
  render();
}

function setPausing(next) {
  isPausing = next;
  secondsToWait = PAUSE_SECONDS;
  render();
}

function render() {
  if (!guard) return;
  const now = Date.now();
  guard = { ...guard, settings: settleSettings(guard.settings, now) }; // changes can come due between refreshes
  const reason = closedBy(guard, host, now);
  if (!reason) {
    // Only the tab in front opens. Others open if they're switched to.
    // hostFromUrl only accepts http(s), so this can't run a javascript: URL.
    if (host && isInFront()) location.replace(target);
    return;
  }

  const { settings } = guard;
  const locked = isLocked(settings, now);
  const left = visitsLeft(settings, host, now);
  const readyAt = settings.pending[host];
  const canUnblock = !locked && readyAt <= now; // the only way in on offer by then
  if (locked || left === 0 || canUnblock) isPausing = false;

  $('title').textContent = reason === 'limit' ? `That's it for ${host} today` : `${host} is blocked`;
  document.title = $('title').textContent;
  $('start').hidden = isPausing;
  $('pause').hidden = !isPausing;

  $('today').textContent = todayText(reason);
  $('keep').hidden = locked || !(readyAt > now);
  $('status').textContent = statusText({ now, reason, locked, readyAt, left });
  $('look').hidden = locked || left === 0 || canUnblock;
  $('left').textContent = `${left} left today`;
  $('unblock').hidden = locked || reason === 'limit' || readyAt > now;
  $('unblock').textContent = readyAt ? 'Unblock' : `Unblock (takes ${formatLimit(settings.unblockMin)})`;

  $('open').disabled = secondsToWait > 0;
  $('open').textContent = secondsToWait > 0 ? `Open in ${secondsToWait}` : 'Open for 2 minutes';
}

function todayText(reason) {
  const attempts = guard.attempts[host] || 0;
  return [
    reason === 'block' && secondsSpent >= 60 && `${formatDuration(secondsSpent)} here today`,
    attempts > 1 && `opened ${attempts} times while closed`,
  ].filter(Boolean).join(', ');
}

function statusText({ now, reason, locked, readyAt, left }) {
  const { settings } = guard;
  if (locked) {
    const until = new Date(settings.lockUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return `Locked in until ${until}.`;
  }
  if (readyAt) {
    return now < readyAt ? `You can unblock it in ${formatCountdown(readyAt - now)}.` : 'Still want to unblock it?';
  }
  if (now - (settings.visits[host]?.until || 0) < 60000) return 'Your 2 minutes are up.';
  if (reason === 'limit') return `${formatLimit(settings.limits[host])} used, opens again tomorrow.`;
  return left === 0 ? 'You can open it for 2 minutes again tomorrow.' : '';
}

function everySecond() {
  // Only counts while this tab is in front, so it can't run out in the background.
  if (isPausing && secondsToWait > 0 && isInFront()) secondsToWait -= 1;
  render();
}

async function loadUsage() {
  const date = dateKey(Date.now());
  const history = buildHistory(await chrome.storage.local.get([`day_${date}`, `remote_${date}`]));
  secondsSpent = history[date]?.[host] || 0;
  render();
}

for (const button of document.querySelectorAll('[data-action=close]')) {
  button.onclick = async () => chrome.tabs.remove((await chrome.tabs.getCurrent()).id);
}
$('look').onclick = () => setPausing(true);
$('back').onclick = () => setPausing(false);
$('open').onclick = () => send('startVisit');
$('keep').onclick = () => send('setRule', { rule: BLOCK });
$('unblock').onclick = () => send(guard.settings.pending[host] ? 'confirmUnblock' : 'requestUnblock');

findIcon(host, 64).then((url) => {
  if (url) $('icon').src = url;
  $('icon').hidden = !url;
}, () => {});
loadUsage();
send('getState');
setInterval(everySecond, 1000);
// Limits start over at midnight, and changes made in settings can come due.
setInterval(() => { if (isInFront()) send('getState'); }, 30000);
// A tab sent here again while already here only gets a new hash, without a reload.
window.addEventListener('hashchange', () => {
  target = readTarget();
  if (hostFromUrl(target) !== host) location.reload();
});
document.addEventListener('visibilitychange', () => { if (isInFront()) send('getState'); });
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && (changes.limitify_blocked || changes.screentime_settings)) send('getState');
});
