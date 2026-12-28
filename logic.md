# How ScreenTime works

## Files

- `public/core.js`: pure logic (hosts, dates, merging, unblock rules). Tested by `npm test`.
- `tests/e2e/`: drives the built extension in the installed Chrome. Run with `npm run test:e2e` after `./build.sh`.
- `public/background.js`: the service worker. The only code that writes usage, blocks and settings.
- `public/blocked.*`: the page shown instead of a blocked website.
- `src/components/tour/`: the tour on the welcome page. It uses the popup's own components and the rules in
  `core.js` on made-up data, and never messages the worker.
- `src/`: the popup, and the welcome page that opens after installing. They read history from storage and send messages to the worker for everything else.

## Tracking

A session is only `{ host, lastAt }`: the website in front, and when we last saw it there.
Every browser event and a 30 second alarm run the same function, `tick()`, which:

1. counts the time since `lastAt` towards `host`
2. looks at which website is in front now and stores it as the new session

There is no "end" event to miss, so a lost event costs at most 30 seconds.

- **Sleep and shutdown**: if more than 150 seconds passed since `lastAt`, Chrome wasn't running.
  Only 30 seconds are counted. The session lives in `storage.session`, which Chrome clears on exit.
- **Idle**: after 2 minutes without input, time only counts if the tab is playing sound.
  A locked screen never counts.
- **Hosts**: `www.` and `m.` are dropped, so `www.youtube.com` and `youtube.com` are one site.
  Other subdomains are separate. Blocking uses the same rule.
- Time is split at local midnight. All work runs through one queue, so writes never interleave.

Pausing stops counting, but blocks stay on and websites with a daily limit are still counted. Otherwise
pausing would be a way around the limit. For the same reason a limit wins over the left-out list.

## Storage

Local (this device, kept forever):

- `day_YYYY-MM-DD`: `{ host: seconds }` for this device
- `remote_YYYY-MM-DD`: `{ deviceId: { host: seconds } }` for other devices
- `screentime_machine_id`, `screentime_schema`

Sync (shared):

- `limitify_blocked`: `{ host: true }`
- `screentime_settings`: see `DEFAULT_SETTINGS` in `core.js`
- `u2_<deviceId>_<weekday>`: `{ d: date, s: sites }`, the device's last 7 days

Each device writes only its own `u2_` slots, at most every 2 minutes, and copies everyone else's into
`remote_*`. Slots hold the largest sites up to about 3 KB because sync allows 8 KB per item and 100 KB
in total. Devices unseen for 30 days are removed from sync.

`migrate()` converts the week-only layout used up to 1.0.13. It drops entries longer than the day they
belong to, which older versions could record.

## Blocking

Tabs on a blocked website are sent to `blocked.html`, which returns to the page once it is unblocked.

- Each website has one rule: no limit, minutes a day, or blocked (`setRule` in `core.js`). Why it's this
  simple is in [docs/research.md](docs/research.md).
- Stricter rules apply at once and can be undone for a minute. `undo` in the settings holds what was there
  before, so undoing never leads to anything looser than a minute ago.
- Looser rules wait, 5 minutes unless the setting says 1 hour or 1 day. A limit then changes by itself.
  Unblocking has to be confirmed within 24 hours. The request is stored in the settings, so closing or
  switching tabs doesn't affect it. Shortening the wait takes as long as the current one.
- A visit opens a closed website for 2 minutes without removing the rule, 3 times a day per website, after
  a pause of 10 seconds that only runs while the tab is in front. `visits` in the settings holds the
  count and the end time, and an alarm closes the website on time.
- Settings from older versions are converted by `upgradeSettings`. The 4 difficulties of 1.2 become a wait
  that is at least as long: Easy and Medium 5 minutes, Hard 1 hour, Strict 1 day.
- A daily limit closes a website for the rest of the day once today's time, on all devices, reaches it.
  The time is counted first and limits are checked right after, and an alarm wakes the worker at the
  moment the limit is due. The toolbar icon counts down the last 5 minutes. Lowering a limit applies at once, raising or removing it waits.
- Trying to open a closed website adds to today's count in `screentime_attempts`. Tabs that were already
  open when a block began don't count.
- Locking in (`lockUntil`, "Lock in" in the UI) refuses every unblock and visit until it ends, and ends visits already running. It can
  be extended but not shortened.

Someone can still disable or remove the extension in Chrome. Extensions can't prevent that.

## Permissions

`notifications` is optional and requested when reminders are turned on. Adding it as a required
permission would make Chrome disable the extension for existing users until they accept it.
