# Uninstall feedback by version

Which version was live when people left, why they left, and whether it's fixed. Use it to check that a
release fixed what it was meant to fix.

Last updated 2026-12-23, with 460 responses up to 2026-12-22. 134 of them gave a reason about the product.

## Versions

Dates are from the Chrome Web Store "successfully published" emails (UTC).

| Version | Published | Notes |
|---|---|---|
| 1.0.9 | 2025-02-06 | |
| 1.0.10 | 2025-02-07 | |
| 1.0.11 | 2025-02-27 | Added the uninstall form |
| 1.0.12 | 2025-10-31 | New installs recorded nothing, see below |
| 1.0.13 | 2026-02-25 | First submission rejected 2026-01-17: "Screen time in Popup" didn't work |
| 1.1.0 | 2026-12-23 | Tracking rebuilt, blocked page, waits and locks, past weeks, export |
| 1.2.0 | not yet | Quick visits with difficulty levels, daily limits, attempt counts, averages, month view, pause, first screen |
| 1.3.0 | not yet | One menu per website, 2 minute visits, Lock in, interactive tour |

## Reasons

Responses by the version that was live that day. A response can have more than one reason.

| Reason | 1.0.11 | 1.0.12 | 1.0.13 | Total | Status |
|---|---|---|---|---|---|
| `wrong-time` | 46 | 4 | 12 | 62 | Tracking rebuilt in 1.1.0, to be confirmed |
| `time-limit` wanted one per site | 14 | 1 | 5 | 20 | Daily limits in 1.2.0 |
| `not-working` no details | 6 | 12 | 1 | 19 | Mostly 1.0.12, see below |
| `nothing-recorded` | 1 | 8 | 0 | 9 | Fixed in 1.0.13 |
| `hard-to-use` | 3 | 2 | 2 | 7 | Tour and one menu per website in 1.3.0, see [research.md](research.md), to be confirmed |
| `history-export` | 1 | 1 | 4 | 6 | Past weeks and export in 1.1.0, months in 1.2.0 |
| `closes-tabs` | 1 | 1 | 1 | 3 | Blocked page in 1.1.0 |
| `privacy` | 2 | 1 | 0 | 3 | Open |
| `easy-to-bypass` | 1 | 0 | 1 | 2 | Waits and locks in 1.1.0 |
| `reminders` | 1 | 0 | 1 | 2 | Break reminders in 1.1.0, none per site |
| `password` | 2 | 0 | 0 | 2 | Not planned, locks cover most of it |
| `schedule` | 2 | 0 | 0 | 2 | Built, then removed before 1.2.0 to keep the app simple |
| `slow` | 2 | 0 | 0 | 2 | Open, not reproduced |
| `pause` | 0 | 0 | 1 | 1 | 1.2.0 |
| **All responses, with or without a reason** | 250 | 98 | 112 | 460 | |

## What happened in 1.0.12

New installs recorded nothing until the weekly reset on Sunday. A day without data was read as `[]`, and
Chrome drops named entries when it saves a list, so every save stored an empty list. Reproduced on
2026-12-23 with fresh installs: 1.0.11 records, 1.0.12 and the rejected 1.0.13 don't. Complaints about it
stopped once 1.0.13 was published.

## Checking 1.1.0 and later

- `wrong-time` should drop to about zero. If it doesn't, the rebuild missed something.
- `nothing-recorded` should stay at zero.
- People update over a few days, so ignore the first week after a release.

## Updating this

1. Export the form responses as CSV. Don't commit it: it has people's words and email addresses, and
   this repo is public.
2. Tag each new response that gives a reason, using the names above, and add it to `feedback-tags.csv`.
   `live_version` is the last version published on or before that date.
3. Add new versions from the publish emails, then update the counts.

Tags were assigned by hand from the text, so treat small differences as noise.
