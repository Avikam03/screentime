import {
  buildHistory, closedBy, dateKey, formatCountdown, formatDuration, formatLimit, hostFromUrl, isLocked, settleSettings, STRICT,
  unblockWaitMs, visitsLeft, visitSteps, visitWait,
} from './core.js';
import { findIcon } from './icon.js';

const MIN_REASON = 10;
const COPY_LETTERS = 'abcdefghjkmnpqrstuvwxyz'; // without i, l and o, which look like digits

const readTarget = () => decodeURIComponent(location.hash.slice(1));
let target = readTarget();
const host = hostFromUrl(target);
const $ = (id) => document.getElementById(id);
const isInFront = () => document.visibilityState === 'visible';

let guard = null;
let step = 'start'; // start -> choose -> the difficulty's visitSteps -> confirm
let difficulty = null; // when the visit was started
let copyText = '';
let secondsToWait = 0;

async function send(type) {
  let error = '';
  try {
    const response = await chrome.runtime.sendMessage({ type, host });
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

function go(next) {
  step = next;
  if (next === 'start') $('reason').value = '';
  if (next === 'copy') {
    copyText = randomText();
    $('copy').value = '';
  }
  if (next === 'wait') secondsToWait = visitWait(guard.settings, host, Date.now());
  render();
  if (next === 'reason' || next === 'copy') $(next).focus();
}

function goToNextStep() {
  if (step === 'choose') difficulty = guard.settings.difficulty;
  const steps = [...visitSteps(guard.settings), 'confirm'];
  go(steps[steps.indexOf(step) + 1]);
}

/** Six groups of five letters. */
function randomText() {
  const letters = [...crypto.getRandomValues(new Uint32Array(30))].map((n) => COPY_LETTERS[n % COPY_LETTERS.length]);
  return letters.join('').match(/.{5}/g).join(' ');
}

const withoutSpaces = (text) => text.toLowerCase().replace(/\s/g, '');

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
  const canRemove = reason === 'block' && !readyAt;
  const canUnblock = reason === 'block' && !locked && readyAt <= now;
  const isVisitStep = step !== 'start' && step !== 'choose';
  // Changing the difficulty halfway starts over.
  if (locked || (isVisitStep && (left === 0 || difficulty !== settings.difficulty))) step = 'start';
  if (step === 'choose' && canUnblock) step = 'start'; // that's where the button is

  $('title').textContent = reason === 'limit' ? `That's it for ${host} today` : `${host} is blocked`;
  document.title = $('title').textContent;
  for (const section of document.querySelectorAll('section')) section.hidden = section.dataset.step !== step;

  $('status').textContent = statusText({ now, reason, locked, readyAt });
  const times = guard.attempts[host] || 0;
  $('attempts').textContent = times > 1 ? `You've tried to open it ${times} times today.` : '';
  $('unblock').hidden = !canUnblock;
  $('unlock').hidden = locked || canUnblock || (left === 0 && !canRemove);

  $('visit').disabled = left === 0;
  $('visit').hidden = settings.difficulty === STRICT;
  $('visit-note').textContent = left === 0
    ? 'None left today'
    : `${settings.visitMin} minutes, ${left} left today`;
  $('request').hidden = !canRemove;
  $('request-note').textContent = `Takes ${formatLimit(unblockWaitMs(settings) / 60000)}, then you confirm`;

  $('reason-label').textContent = `What do you need on ${host}?`;
  $('continue').disabled = $('reason').value.trim().length < MIN_REASON;
  for (const line of document.querySelectorAll('.reason')) {
    line.hidden = !$('reason').value;
    line.textContent = `“${$('reason').value.trim()}”`;
  }
  $('copy-text').textContent = copyText;
  $('copy-continue').disabled = withoutSpaces($('copy').value) !== withoutSpaces(copyText);
  $('countdown').textContent = formatCountdown(secondsToWait * 1000);
  $('open').textContent = `Open for ${settings.visitMin} minutes`;
}

function statusText({ now, reason, locked, readyAt }) {
  const { settings } = guard;
  if (reason === 'limit') return `Your limit is ${formatLimit(settings.limits[host])} a day.`;
  if (locked) {
    const until = new Date(settings.lockUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return `Blocks are locked until ${until}.`;
  }
  if (readyAt) {
    return now < readyAt ? `You can unblock it in ${formatCountdown(readyAt - now)}.` : 'Still want to unblock it?';
  }
  return now - (settings.visits[host]?.until || 0) < 60000 ? "Time's up." : '';
}

function everySecond() {
  // Only counts while this tab is in front, so it can't run out in the background.
  if (step === 'wait' && isInFront()) {
    secondsToWait -= 1;
    if (secondsToWait <= 0) return goToNextStep();
  }
  render();
}

async function showUsage() {
  const date = dateKey(Date.now());
  const history = buildHistory(await chrome.storage.local.get([`day_${date}`, `remote_${date}`]));
  const seconds = history[date]?.[host] || 0;
  if (seconds < 60) return;
  $('usage').textContent = `You've already spent ${formatDuration(seconds)} there today.`;
}

for (const button of document.querySelectorAll('[data-go]')) button.onclick = () => go(button.dataset.go);
for (const button of document.querySelectorAll('[data-action=close]')) {
  button.onclick = async () => chrome.tabs.remove((await chrome.tabs.getCurrent()).id);
}
$('unblock').onclick = () => send('confirmUnblock');
$('request').onclick = () => { step = 'start'; send('requestUnblock'); };
$('open').onclick = () => send('startVisit');
$('visit').onclick = goToNextStep;
$('copy').onpaste = (event) => event.preventDefault();
$('copy').ondrop = (event) => event.preventDefault();
for (const form of document.querySelectorAll('form')) {
  form.oninput = render;
  form.onsubmit = (event) => {
    event.preventDefault();
    if (!form.querySelector('button').disabled) goToNextStep();
  };
}

findIcon(host, 64).then((url) => { $('icon').src = url; }, () => {});
showUsage();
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
