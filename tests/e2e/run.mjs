// End to end checks of blocking and unblocking, in the installed Chrome.
// Run ./build.sh first, then `npm run test:e2e`. Set WAIT=1 to also sit through
// a real 5 minute unblock. Elsewhere time passes by moving stored timestamps back.
import assert from 'node:assert/strict';
import http from 'node:http';
import { resolve } from 'node:path';
import { launch, sleep, until } from './chrome.mjs';

const EXTENSION = resolve(process.argv[2] || 'out');
const server = http.createServer((request, response) => {
  response.setHeader('content-type', 'text/html');
  // Like a real site, /slow is still loading when the tab gets redirected.
  setTimeout(() => response.end(`<title>real</title><h1>${request.headers.host}</h1>`),
    request.url.startsWith('/slow') ? 1500 : 0);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const RULES = `MAP *.test 127.0.0.1:${server.address().port}`;
const SITE = 'http://site.test/page?q=100%25&x=a%20b#part';
const MIN = 60000;
const AT_ONCE = 4;
const checks = [];
const results = [];

function dayKey(daysAgo) {
  const day = new Date();
  day.setDate(day.getDate() - daysAgo);
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
}

/** Each check gets its own browser, so nothing carries over. */
function check(name, body) {
  if (!process.env.ONLY || name.includes(process.env.ONLY)) checks.push(() => runCheck(name, body));
}

async function runCheck(name, body) {
  const browser = await launch(EXTENSION, RULES);
  try {
    const popup = await browser.open(`chrome-extension://${browser.extensionId}/index.html`);
    await until(() => popup.evaluate('!!document.querySelector("header")'), 'popup loads');
    await body(helpers(browser, popup));
    assert.deepEqual(browser.exceptions, [], 'uncaught errors in a page');
    results.push(true);
    console.log(`ok    ${name}`);
  } catch (error) {
    results.push(false);
    console.log(`FAIL  ${name}\n      ${error.message.split('\n').slice(0, 6).join('\n      ')}`);
  } finally {
    await browser.stop();
  }
}

function helpers(browser, popup) {
  const send = async (type, rest = {}) => {
    const message = JSON.stringify({ type, host: 'site.test', ...rest });
    const response = await popup.evaluate(`chrome.runtime.sendMessage(${message})`);
    if (!response.ok) throw new Error(response.error);
    return response.data;
  };
  const settings = () => popup.evaluate(
    'chrome.storage.sync.get("screentime_settings").then((s) => s.screentime_settings)');
  const h = {
    browser, popup, send, settings,
    /** Moves every stored moment into the past, as if this long went by. */
    pass: (ms) => popup.evaluate(`(async () => {
      const { screentime_settings: s } = await chrome.storage.sync.get('screentime_settings');
      for (const host in s.pending) s.pending[host] -= ${ms};
      for (const visit of Object.values(s.visits)) visit.until -= ${ms};
      for (const rules of [s.pendingLimits, s.pendingVisitRules]) for (const key in rules) rules[key].at -= ${ms};
      if (s.lockUntil) s.lockUntil -= ${ms};
      await chrome.storage.sync.set({ screentime_settings: s });
    })()`),
    text: (page) => page.evaluate('document.body.innerText'),
    buttons: (page) => page.evaluate(`[...document.querySelectorAll('button')]
      .filter((b) => b.offsetParent && !b.disabled).map((b) => b.innerText.trim().split('\\n')[0])`),
    click: (page, label) => until(() => page.evaluate(`(() => {
      const button = [...document.querySelectorAll('button')]
        .find((b) => b.offsetParent && !b.disabled && b.innerText.trim().startsWith(${JSON.stringify(label)}));
      button?.click();
      return !!button;
    })()`), `button "${label}"`),
    shows: (page, text, ms) => until(async () => (await h.text(page)).includes(text), `text "${text}"`, ms),
    isOpen: (page, url = SITE) => until(async () => (await page.evaluate('location.href')) === url, `${url} opens`),
    isBlocked: (page, host = 'site.test') => h.shows(page, `${host} is blocked`),
    async blockedTab(url = SITE) {
      const tab = await browser.open(url);
      await h.isBlocked(tab, new URL(url).hostname);
      return tab;
    },
    async ask(tab) {
      await h.click(tab, 'Open anyway');
      await h.click(tab, 'Remove the block');
      await h.shows(tab, 'You can unblock it in');
    },
    // Not awaited: it only answers once the site has, and the tab may be redirected before that.
    // The worker looks at the tabs halfway, as it does on a heartbeat or a tab switch.
    async visit(page, url) {
      page.cdp('Page.navigate', { url }).catch(() => {});
      await sleep(400);
      await send('getState');
    },
    type: (page, id, value) => page.evaluate(`(() => {
      const input = document.getElementById('${id}');
      input.value = ${JSON.stringify(value)};
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`),
    /** Types into one of the popup's React fields. */
    fill: (page, label, value) => until(() => page.evaluate(`(() => {
      const input = [...document.querySelectorAll('input, select')]
        .find((i) => i.getAttribute('aria-label')?.startsWith('${label}') || i.closest('label')?.innerText.startsWith('${label}'));
      if (!input) return false;
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, ${JSON.stringify(value)});
      input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
      return true;
    })()`), `field "${label}"`),
    press: (page, label) => until(() => page.evaluate(`(() => {
      const button = document.querySelector('button[aria-label="${label}"]:not(:disabled)');
      button?.click();
      return !!button;
    })()`), `button "${label}"`),
    spend: (host, seconds, daysAgo = 0) => popup.evaluate(
      `chrome.storage.local.set({ 'day_${dayKey(daysAgo)}': { '${host}': ${seconds} } })`),
    spent: () => popup.evaluate(`chrome.storage.local.get('day_${dayKey(0)}').then((d) => Object.values(d)[0] || {})`),
    async stopWorker() {
      const running = async () => (await browser.targets()).some(({ type }) => type === 'service_worker');
      await popup.cdp('ServiceWorker.enable');
      await popup.cdp('ServiceWorker.stopAllWorkers');
      await until(async () => !(await running()), 'worker stops');
    },
  };
  return h;
}

// ---------- Removing a block ----------

check('ask, wait, unblock in the same tab', async (h) => {
  await h.send('block');
  const tab = await h.blockedTab();
  await h.ask(tab);
  await h.pass(4.9 * MIN);
  await sleep(300);
  assert.ok(!(await h.buttons(tab)).includes('Unblock'), 'too early');
  await h.pass(0.1 * MIN);
  await h.click(tab, 'Unblock');
  await h.isOpen(tab);
  await h.isOpen(await h.browser.open(SITE));
});

check('a finished wait is still there an hour later', async (h) => {
  await h.send('block');
  const tab = await h.blockedTab();
  await h.ask(tab);
  await h.pass(65 * MIN);
  await h.shows(tab, 'Still want to unblock it?');
  await h.click(tab, 'Unblock');
  await h.isOpen(tab);
});

check('a finished wait does not last forever', async (h) => {
  await h.send('block');
  const tab = await h.blockedTab();
  await h.ask(tab);
  await h.pass(25 * 60 * MIN);
  await sleep(500);
  assert.deepEqual(await h.buttons(tab), ['Close tab', 'Open anyway']);
});

check('once the wait is over, Unblock is the only way in on offer', async (h) => {
  await h.send('block');
  const tab = await h.blockedTab();
  await h.ask(tab);
  await h.click(tab, 'Open anyway');
  await h.pass(5 * MIN);
  await until(async () => (await h.buttons(tab)).join() === 'Close tab,Unblock', 'only Close tab and Unblock');
});

check('closing the tab while waiting', async (h) => {
  await h.send('block');
  const tab = await h.blockedTab();
  await h.ask(tab);
  await tab.close();
  const again = await h.blockedTab();
  await h.shows(again, 'You can unblock it in');
  await again.close();
  await h.pass(5 * MIN);
  const last = await h.blockedTab();
  await h.click(last, 'Unblock');
  await h.isOpen(last);
});

check('switching tabs while waiting, with a second blocked tab', async (h) => {
  await h.send('block');
  const tab = await h.blockedTab();
  const other = await h.blockedTab('http://site.test/other');
  await tab.front();
  await h.ask(tab);
  await h.popup.front();
  await h.pass(20 * MIN);
  await tab.front();
  await h.click(tab, 'Unblock');
  await h.isOpen(tab);
  // The one behind opens once it's switched to.
  assert.match(await other.evaluate('location.href'), /^chrome-extension:/);
  await other.front();
  await h.isOpen(other, 'http://site.test/other');
});

check('the worker being stopped while waiting', async (h) => {
  await h.send('block');
  const tab = await h.blockedTab();
  await h.ask(tab);
  await h.stopWorker();
  await h.pass(5 * MIN);
  await h.shows(tab, 'Still want to unblock it?');
  await h.stopWorker();
  await h.click(tab, 'Unblock');
  await h.isOpen(tab);
});

check('typing another blocked site into a blocked tab', async (h) => {
  await h.send('block');
  await h.send('block', { host: 'second.test' });
  const tab = await h.blockedTab();
  await h.visit(tab, 'http://second.test/slow');
  await h.isBlocked(tab, 'second.test');
  await h.ask(tab);
  assert.deepEqual(Object.keys((await h.settings()).pending), ['second.test']);
  await h.pass(5 * MIN);
  await h.click(tab, 'Unblock');
  await h.isOpen(tab, 'http://second.test/slow');
});

check('typing another page of the same site opens that page', async (h) => {
  await h.send('block');
  const tab = await h.blockedTab();
  await h.ask(tab);
  await h.visit(tab, 'http://site.test/slow');
  await until(async () => decodeURIComponent(await tab.evaluate('location.hash')).endsWith('/slow'), 'new address');
  await h.pass(5 * MIN);
  await h.click(tab, 'Unblock');
  await h.isOpen(tab, 'http://site.test/slow');
});

check('asking twice keeps the first clock, Keep blocked drops it', async (h) => {
  await h.send('block');
  const first = (await h.send('requestUnblock')).settings.pending['site.test'];
  await sleep(50);
  assert.equal((await h.send('requestUnblock')).settings.pending['site.test'], first);
  const tab = await h.blockedTab();
  await h.popup.front();
  await h.popup.evaluate('location.reload()');
  await h.click(h.popup, 'Keep blocked');
  await tab.front();
  await until(async () => (await h.buttons(tab)).join() === 'Close tab,Open anyway', 'request dropped');
});

check('unblocking from the popup opens the tab', async (h) => {
  await h.send('block');
  const tab = await h.blockedTab();
  await h.send('requestUnblock');
  await h.pass(5 * MIN);
  await h.popup.front();
  await h.popup.evaluate('location.reload()');
  await h.shows(h.popup, 'Still want to unblock it?');
  await h.click(h.popup, 'Unblock');
  await until(async () => !(await h.text(h.popup)).includes('Still want'), 'popup updates');
  await tab.front();
  await h.isOpen(tab);
});

check('confirming twice is harmless, a refused click says why', async (h) => {
  await h.send('block');
  const tab = await h.blockedTab();
  await h.ask(tab);
  await assert.rejects(h.send('confirmUnblock'), /not over/);
  await tab.evaluate('document.getElementById("unblock").click()');
  await h.shows(tab, 'The wait is not over yet.');
  await h.pass(5 * MIN);
  await h.send('confirmUnblock');
  await h.send('confirmUnblock');
  await h.isOpen(tab);
});

check('a lock drops the request and refuses new ones', async (h) => {
  await h.send('block');
  const tab = await h.blockedTab();
  await h.ask(tab);
  await h.send('lock', { until: Date.now() + 30 * MIN });
  await h.shows(tab, 'Blocks are locked until');
  assert.deepEqual(await h.buttons(tab), ['Close tab']);
  await assert.rejects(h.send('requestUnblock'), /locked/);
  await h.pass(31 * MIN);
  await h.ask(tab);
});

for (const [difficulty, minutes] of [[1, 1], [2, 5], [3, 60], [4, 1440]]) {
  check(`difficulty ${difficulty} unblocks after ${minutes} minutes`, async (h) => {
    await h.send('setVisitRule', { rule: 'difficulty', value: difficulty });
    await h.send('block');
    const tab = await h.blockedTab();
    await h.ask(tab);
    await h.pass((minutes - 0.2) * MIN);
    await assert.rejects(h.send('confirmUnblock'), /not over/);
    await h.pass(30 * MIN);
    await h.click(tab, 'Unblock');
    await h.isOpen(tab);
  });
}

// ---------- Quick visits ----------

check('quick visit: timer stops while away, opens, then closes again', async (h) => {
  await h.send('setVisitRule', { rule: 'difficulty', value: 1 });
  await h.send('block');
  const tab = await h.blockedTab();
  await h.click(tab, 'Open anyway');
  await h.click(tab, 'Quick visit');
  await sleep(3000);
  await h.popup.front();
  await sleep(200);
  const left = await tab.evaluate('document.getElementById("countdown").textContent');
  await sleep(3000);
  assert.equal(await tab.evaluate('document.getElementById("countdown").textContent'), left);
  await tab.front();
  await until(async () => (await h.buttons(tab)).includes('Open for 5 minutes'), 'timer finishes', 15000);
  await h.click(tab, 'Open for 5 minutes');
  await h.isOpen(tab);
  await h.pass(5 * MIN);
  await h.isBlocked(tab);
  await h.shows(tab, "Time's up.");
});

check('quick visit on hard: reason, letters, wait', async (h) => {
  await h.send('setVisitRule', { rule: 'difficulty', value: 3 });
  await h.send('block');
  const tab = await h.blockedTab();
  await h.click(tab, 'Open anyway');
  await h.click(tab, 'Quick visit');
  await h.type(tab, 'reason', 'short');
  assert.ok(!(await h.buttons(tab)).includes('Continue'));
  await h.type(tab, 'reason', 'a proper reason');
  await h.click(tab, 'Continue');
  await h.type(tab, 'copy', 'wrong');
  assert.ok(!(await h.buttons(tab)).includes('Continue'));
  await h.type(tab, 'copy', await tab.evaluate('document.getElementById("copy-text").textContent'));
  await h.click(tab, 'Continue');
  await h.shows(tab, '0:5');
  await h.click(tab, 'Never mind');
  await h.click(tab, 'Close tab');
  await until(async () => !(await h.browser.targets()).some(({ targetId }) => targetId === tab.targetId), 'tab closes');
});

check('three visits a day, and ending one early', async (h) => {
  await h.send('block');
  for (let i = 0; i < 3; i += 1) {
    await h.send('startVisit');
    const tab = await h.browser.open(SITE);
    await h.isOpen(tab);
    await h.send('endVisit');
    await h.isBlocked(tab);
    await tab.close();
  }
  await assert.rejects(h.send('startVisit'), /left today/);
});

// ---------- Blocks and limits ----------

check('blocking closes open tabs and leaves other sites alone', async (h) => {
  const tab = await h.browser.open(SITE);
  const www = await h.browser.open('http://www.site.test/');
  const other = await h.browser.open('http://second.test/');
  await h.isOpen(tab);
  await h.isOpen(www, 'http://www.site.test/');
  await h.send('block');
  await h.isBlocked(tab);
  await h.isBlocked(www);
  await h.isOpen(other, 'http://second.test/');
});

check('a used up limit closes the site, removing it takes the wait', async (h) => {
  const day = new Date();
  const key = `day_${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  await h.popup.evaluate(`chrome.storage.local.set({ '${key}': { 'site.test': 1800 } })`);
  await h.send('setLimit', { minutes: 30 });
  const tab = await h.browser.open(SITE);
  await h.shows(tab, "That's it for site.test today");
  await h.send('setLimit', { minutes: 0 });
  await sleep(300);
  await h.shows(tab, "That's it for site.test today");
  await h.pass(5 * MIN);
  await h.isOpen(tab);
});

check('time in front is counted', async (h) => {
  const tab = await h.browser.open('http://second.test/');
  await sleep(4000);
  await h.send('getState');
  const total = await h.popup.evaluate(`chrome.storage.local.get(null).then((all) => Object.entries(all)
    .filter(([key]) => key.startsWith('day_')).reduce((sum, [, day]) => sum + (day['second.test'] || 0), 0))`);
  assert.ok(total > 2 && total < 8, `counted ${total}s`);
  await tab.close();
});

check('the Back button does not get around a block', async (h) => {
  const tab = await h.browser.open('http://second.test/');
  await tab.cdp('Page.navigate', { url: SITE });
  await h.isOpen(tab);
  await h.send('block');
  await h.isBlocked(tab);
  await tab.evaluate('history.back()');
  await sleep(1500);
  await h.isBlocked(tab);
});

check('attempts count openings, not tabs that were already open', async (h) => {
  const tab = await h.browser.open(SITE);
  await h.isOpen(tab);
  await sleep(300);
  await h.send('block');
  await h.isBlocked(tab);
  assert.equal((await h.send('getState')).attempts['site.test'], undefined);
  await h.blockedTab();
  const last = await h.blockedTab();
  await h.shows(last, "You've tried to open it 2 times today.");
});

check('a limit closes the site the moment it is reached', async (h) => {
  await h.spend('site.test', 1800 - 4);
  await h.send('setLimit', { minutes: 30 });
  const tab = await h.browser.open(SITE);
  await h.isOpen(tab);
  await h.shows(tab, "That's it for site.test today", 40000);
});

check('blocking during a limit visit closes the site', async (h) => {
  await h.spend('site.test', 1800);
  await h.send('setLimit', { minutes: 30 });
  await h.send('startVisit');
  const tab = await h.browser.open(SITE);
  await h.isOpen(tab);
  await h.send('block');
  await h.isBlocked(tab);
});

// ---------- Popup and settings ----------

check('popup: pasting the address of a blocked site finds it and keeps its request', async (h) => {
  await h.send('block');
  const { pending } = (await h.send('requestUnblock')).settings;
  await h.send('block');
  assert.deepEqual((await h.settings()).pending, pending);
  await h.popup.evaluate('location.reload()');
  await h.fill(h.popup, 'Search websites', 'https://www.site.test/page');
  await h.shows(h.popup, 'You can unblock in');
});

check('popup: block by typing, then the switch asks to unblock', async (h) => {
  await h.fill(h.popup, 'Search websites', 'www.site.test');
  await h.click(h.popup, 'Block site.test');
  await h.press(h.popup, 'Block site.test');
  await h.shows(h.popup, 'You can unblock in');
  assert.ok((await h.settings()).pending['site.test']);
});

check('popup: a reached limit shows in the week view too', async (h) => {
  await h.spend('site.test', 1800);
  await h.send('setLimit', { minutes: 30 });
  await h.popup.evaluate('location.reload()');
  const isOn = () => h.popup.evaluate('document.querySelector("[role=switch]")?.getAttribute("aria-checked") === "true"');
  await until(isOn, 'on in the day view');
  await h.click(h.popup, 'Week');
  await sleep(300);
  assert.ok(await isOn(), 'switch is off in the week view');
});

check('asking for the same looser rule again keeps the clock', async (h) => {
  await h.send('block');
  await h.send('setLimit', { minutes: 30 });
  const ask = async () => {
    await h.send('setLimit', { minutes: 60 });
    const { settings } = await h.send('setVisitRule', { rule: 'difficulty', value: 1 });
    return [settings.pendingLimits['site.test'].at, settings.pendingVisitRules.difficulty.at];
  };
  const first = await ask();
  await sleep(50);
  assert.deepEqual(await ask(), first);
});

check('a looser rule shows as soon as its wait is over', async (h) => {
  await h.spend('site.test', 1800);
  await h.send('setLimit', { minutes: 30 });
  const tab = await h.browser.open(SITE);
  await h.shows(tab, "That's it for site.test today");
  // 2 seconds before both waits end, without anything else happening after.
  await h.send('setLimit', { minutes: 60 });
  await h.send('setVisitRule', { rule: 'difficulty', value: 1 });
  await h.pass(5 * MIN - 3000);
  await h.popup.evaluate('location.hash = "settings"; location.reload()');
  await h.shows(h.popup, 'Changes to easy');
  await h.isOpen(tab);
  await until(async () => !(await h.text(h.popup)).includes('Changes to easy'), 'popup shows the change', 5000);
});

check('popup: lock asks twice, then nothing can be undone', async (h) => {
  await h.send('block');
  await h.popup.evaluate('location.reload()');
  await h.press(h.popup, 'Lock blocks');
  await h.click(h.popup, '1 hour');
  await h.shows(h.popup, "You can't undo this.");
  await h.click(h.popup, 'Lock');
  await h.shows(h.popup, 'Blocks are locked until');
  assert.ok(await h.popup.evaluate('document.querySelector("[role=switch]").disabled'));
  await assert.rejects(h.send('startVisit'), /locked/);
  await assert.rejects(h.send('setVisitRule', { rule: 'difficulty', value: 1 }), /locked/);
});

check('settings: left out sites and pausing stop counting', async (h) => {
  await h.press(h.popup, 'Settings');
  await h.fill(h.popup, 'Website to leave out', 'https://www.second.test/x');
  await h.click(h.popup, 'Add');
  await h.shows(h.popup, 'second.test');
  await sleep(300);
  assert.deepEqual((await h.settings()).ignored, ['second.test']);
  const tab = await h.browser.open('http://second.test/');
  await sleep(2000);
  await h.send('getState');
  assert.equal((await h.spent())['second.test'], undefined);
  await tab.close();
  await h.click(h.popup, 'Until I resume');
  await h.shows(h.popup, 'Paused');
  const other = await h.browser.open('http://third.test/');
  await sleep(2000);
  await h.send('getState');
  assert.equal((await h.spent())['third.test'], undefined);
  await h.click(h.popup, 'Resume');
  await other.front();
  await sleep(2500);
  await h.send('getState');
  assert.ok((await h.spent())['third.test'] > 1);
});

check('backup: importing twice changes nothing, bad files are refused', async (h) => {
  const backup = { app: 'screentime', version: 1, devices: { old: { [dayKey(3)]: { 'site.test': 600 } } } };
  assert.equal((await h.send('import', { backup })).days, 1);
  const stored = () => h.popup.evaluate(`chrome.storage.local.get('remote_${dayKey(3)}')`);
  const once = await stored();
  await h.send('import', { backup });
  assert.deepEqual(await stored(), once);
  await assert.rejects(h.send('import', { backup: { a: 1 } }), /backup file/);
});

check('popup: week, month and earlier weeks', async (h) => {
  await h.spend('site.test', 3600, 40);
  await h.popup.evaluate('location.reload()');
  await h.click(h.popup, 'Month');
  await h.shows(h.popup, 'This month');
  await h.press(h.popup, 'Previous month');
  await h.press(h.popup, 'Next month');
  await h.click(h.popup, 'Week');
  for (let i = 0; i < 5; i += 1) await h.press(h.popup, 'Previous week');
  await h.shows(h.popup, 'Week total');
  await h.click(h.popup, 'Day');
  await h.shows(h.popup, 'Daily average');
});

check('upgrading from 1.0.13 keeps history and blocks', async (h) => {
  const start = new Date();
  start.setDate(start.getDate() - 1);
  await h.popup.evaluate(`(async () => {
    await chrome.storage.local.remove('screentime_schema');
    await chrome.storage.local.set({ limitify_curweek: { start: ${start.getTime()} }, data_0: { 'www.site.test': 120, total: 120 } });
    await chrome.storage.sync.set({ limitify_blocked: { 'www.second.test': true } });
  })()`);
  await h.stopWorker();
  assert.deepEqual((await h.send('getState')).blocked, { 'second.test': true });
  assert.deepEqual(await h.popup.evaluate(`chrome.storage.local.get('day_${dayKey(1)}').then((d) => Object.values(d)[0])`), { 'site.test': 120 });
});

if (process.env.WAIT) {
  check('a real 2 minute visit closes on time', async (h) => {
    await h.send('setVisitRule', { rule: 'visitMin', value: 2 });
    await h.send('block');
    await h.send('startVisit');
    const tab = await h.browser.open(SITE);
    await h.isOpen(tab);
    await h.popup.evaluate('location.href = "about:blank"');
    await tab.front();
    await sleep(1.9 * MIN);
    await h.isOpen(tab);
    await h.shows(tab, "Time's up.", 15000);
  });
  check('a real 5 minute wait, with the tab closed', async (h) => {
    await h.send('block');
    const tab = await h.blockedTab();
    await h.ask(tab);
    await tab.close();
    await h.popup.evaluate('location.href = "about:blank"');
    await sleep(5 * MIN);
    const again = await h.blockedTab();
    await h.click(again, 'Unblock');
    await h.isOpen(again);
  });
}

await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  while (checks.length) await checks.shift()();
}));
server.close();
console.log(`\n${results.filter(Boolean).length} of ${results.length} passed`);
process.exitCode = results.every(Boolean) ? 0 : 1;
