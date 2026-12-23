# How ScreenTime works

## Files

- `public/core.js`: pure logic (hosts, dates, merging, unblock rules). Tested by `npm test`.
- `public/background.js`: the service worker. The only code that writes usage, blocks and settings.
- `public/blocked.*`: the page shown instead of a blocked website.
- `src/`: the popup. It reads history from storage and sends messages to the worker for everything else.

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

- Blocking is instant. Unblocking starts a wait (5 minutes by default), then has to be confirmed
  within 10 minutes.
- A longer wait applies at once. A shorter one applies after the current wait has passed.
- A lock refuses every unblock until it ends. It can be extended but not shortened.

Someone can still disable or remove the extension in Chrome. Extensions can't prevent that.

## Permissions

`notifications` is optional and requested when reminders are turned on. Adding it as a required
permission would make Chrome disable the extension for existing users until they accept it.
