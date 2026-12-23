import { buildHistory, dateKey, formatCountdown, formatDuration, hostFromUrl } from './core.js';
import { findIcon } from './icon.js';

const target = decodeURIComponent(location.hash.slice(1));
const host = hostFromUrl(target);
const $ = (id) => document.getElementById(id);
let guard = null;

async function send(type) {
  const response = await chrome.runtime.sendMessage({ type, host });
  if (response?.ok) guard = response.data;
  render();
}

function render() {
  if (!guard) return;
  if (!guard.blocked[host]) {
    // hostFromUrl only accepts http(s), so this can't run a javascript: URL.
    if (host) location.replace(target);
    return;
  }
  const now = Date.now();
  const { lockUntil, pending } = guard.settings;
  const locked = lockUntil > now;
  const readyAt = pending[host];
  const button = $('unblock');

  button.hidden = locked || (readyAt && now < readyAt);
  button.textContent = readyAt ? 'Unblock' : 'Ask to unblock';
  button.onclick = () => send(readyAt ? 'confirmUnblock' : 'requestUnblock');

  if (locked) {
    const until = new Date(lockUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    $('status').textContent = `Blocks are locked until ${until}.`;
  } else if (readyAt) {
    $('status').textContent = now < readyAt
      ? `You can unblock it in ${formatCountdown(readyAt - now)}.`
      : 'Still want to unblock it?';
  } else {
    $('status').textContent = '';
  }
}

async function showUsage() {
  const date = dateKey(Date.now());
  const history = buildHistory(await chrome.storage.local.get([`day_${date}`, `remote_${date}`]));
  const seconds = history[date]?.[host] || 0;
  if (seconds < 60) return;
  $('usage').textContent = `You've already spent ${formatDuration(seconds)} there today.`;
}

findIcon(host, 64).then((url) => { $('icon').src = url; }, () => {});
$('title').textContent = `${host} is blocked`;
document.title = `${host} is blocked`;
$('close').onclick = async () => chrome.tabs.remove((await chrome.tabs.getCurrent()).id);

showUsage();
send('getState');
setInterval(render, 1000);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && (changes.limitify_blocked || changes.screentime_settings)) send('getState');
});
