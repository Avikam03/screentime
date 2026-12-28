# How ScreenTime works

## Files

- `public/core.js`: pure logic (hosts, dates, merging, unblock rules). Tested by `npm test`.
- `tests/e2e/`: drives the built extension in the installed Chrome. Run with `npm run test:e2e` after `./build.sh`.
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

- Blocking is instant. Unblocking starts a wait, then has to be confirmed within 24 hours. The
  request is stored in the settings, so closing or switching tabs doesn't affect it.
- A quick visit opens a blocked website for 2, 5 or 10 minutes without removing the block. Each
  website gets 3 a day. `visits` in the settings holds the count and the end time, and an
  alarm closes the website on time.
- The difficulty (`LEVELS` in `core.js`) is one choice that decides both. The wait before a visit only runs while the tab is in front. The reason isn't stored.

  | Difficulty | A visit asks for | Then waits | Unblocking takes |
  |---|---|---|---|
  | Easy | nothing | 10 seconds | 1 minute |
  | Medium (default) | a reason | 30 seconds times the number of the visit | 5 minutes |
  | Hard | a reason and typing out random letters | 60 seconds times the number of the visit | 1 hour |
  | Strict | no visits | | 24 hours |

- 1.1.0 had a setting for the unblock wait. Until a difficulty is picked, `settleSettings` uses the easiest
  one that waits at least as long.
- Stricter visit rules apply at once. Looser ones apply after the current unblock wait has passed.
- A daily limit closes a website for the rest of the day once today's time, on all devices, reaches it.
  The time is counted first and limits are checked right after, and an alarm wakes the worker at the
  moment the limit is due. Lowering a limit applies at once, raising or removing it waits.
- Trying to open a closed website adds to today's count in `screentime_attempts`. Tabs that were already
  open when a block began don't count.
- A lock refuses every unblock and quick visit until it ends, and ends visits already running. It can
  be extended but not shortened.

Someone can still disable or remove the extension in Chrome. Extensions can't prevent that.

## Permissions

`notifications` is optional and requested when reminders are turned on. Adding it as a required
permission would make Chrome disable the extension for existing users until they accept it.
