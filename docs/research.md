# Making ScreenTime simple: research notes

Written 2026-12-28, for the version after 1.2.1. What we read, what it means for us, and what we changed.

## The problem

To understand blocking in 1.2.1 you had to learn all of this:

> block, unblock request, unblock wait, confirming, quick visits, visit length, visits a day, waits that
> grow, 4 difficulties, typing a reason, copying letters, daily limits, locks

Two controls on each row (a switch and a hidden limit menu) did nearly the same thing, and nothing
explained any of it. "Hard to use" is one of the reasons people give for uninstalling
([feedback.md](feedback.md)). "Too easy to bypass" was given by 2 people out of 460.

## Why scrolling is hard to stop

| What feeds do | Evidence | What we do about it |
|---|---|---|
| **No stopping point.** Infinite scroll removes the moment where you'd ask "am I done?" | Expert commentary, plausible more than proven [1] | Put the stopping point back: a daily limit, and a clear end after 2 minutes |
| **Zoning out.** People get absorbed and stop noticing time | 43 Twitter users; built-in stops were liked by some, "for other people" to others [2] | Time today on the blocked page, a countdown on the icon |
| **Opening on autopilot.** Habit opens the site, not a decision | one sec users opened apps less, and more on purpose, over 13 weeks [3] | A 10 second pause before a blocked site opens |
| **Unpredictable rewards.** The next post might be the good one | Slot machine comparison, common but mostly theoretical [1] | Nothing to win here: no streaks, points or badges |
| **Now beats later.** We plan to use less, then don't | Self-control problems explain about 31% of social media use; limits cut it by 22 minutes a day [4] | Decide once, calmly. Stricter is instant, looser takes a wait |

Not all of it is bad. Purposeful use feels meaningful and passive browsing doesn't [5], even inside one
app. So the target is the autopilot, not the website.

## What works in blockers

1. **An easy way out beats a hard way in.** one sec tested its parts on 500 people [6]. A button to back out
   was the strongest. A 10 second delay helped, but added nothing measurable on top of the button. A message
   alone did nothing. All of it together looked slightly weaker, perhaps from overload.
   → "Close tab" is the big button. Reasons, letters and growing waits are gone.
2. **A short pause is enough.** With the pause and the button, people backed out 36% of the time, tried 37%
   less after 6 weeks, and opened the apps 57% less overall [6]. Most one sec users keep a 6 second pause [3].
   → One pause of 10 seconds, always the same.
3. **People keep the defaults.** Few customise, and some felt overwhelmed by the options [3].
   → One good default instead of difficulty levels.
4. **Breaks are fine.** A quarter of one sec users took breaks, and use dropped again within hours [3].
   → Being let in for a moment doesn't undo the habit.
5. **Too strict fails too.** Reviews criticise blockers that are easy to override and ones that punish [7].
   → A fair way in, plus locking in, if you want it.
6. **Generous limits can backfire** by becoming a target (second-hand report, not checked) [8].
   → We suggest 30 minutes, not hours.

Limits of this evidence: one of the one sec authors makes the app, its field study kept 280 of 719 people,
and most of it is about phones, not browsers.

## What other blockers do

| | How you get in anyway | What we took from it |
|---|---|---|
| **Opal** (iPhone, Mac) [10] | Pick apps, sit through a "Waiting Room" (breathing, puzzles or math), pick how long. Easy, Increasing or Hard Mode. One Emergency Pass a week opens everything for an hour | Heads-up before a limit runs out. Not the games, the 3 modes or picking a duration |
| **ScreenZen** (phone) [11] | A wait that can grow, a limited number of opens a day | The closest to ours: pause, short visit, a few a day. We leave out the growing wait |
| **one sec** (phone, browser) [12] | Many kinds of pause: breathing, typing, journaling | One kind of pause |
| **StayFocusd** (Chrome) [13] | Nothing described. Settings sit behind a challenge, and the "Nuclear Option" can't be cancelled | Locking in ends within a day and asks twice |
| **BlockSite** (Chrome) [14] | Nothing described. Free for 3 websites, then paid | No sign-up and no paywall in the setup |
| **LeechBlock** (Chrome) [15] | Up to 30 sets of websites with their own times and modes | The opposite of what we want |
| **Cold Turkey** (computer) [16] | Hard to get around by design. Reviews mention locking yourself out and trouble uninstalling | A fair way in, undo, and a lock with an end |

Most of them add ways to be stricter. Being the simple one is the open spot. This comes from their own
pages and a few reviews, not from using the apps. Opal's setup and its critical reviews weren't available.

## When someone really needs in

| Need | Example | Answer |
|---|---|---|
| One thing, now | A friend's post, a message, a login code | **Open for 2 minutes**, on the exact page they were going to |
| A real task | A 20 minute tutorial for work | **Unblock**, 5 minutes later |
| Some every day | Keeping up with a group | A **daily limit** instead of a block |
| A mistake | Picked the wrong website | **Undo**, for a minute |

3 times 2 minutes is 6 minutes a day per website at most. That is enough to look something up and too short
to sink into a feed. The 2 and the 3 are judgement calls, not from a study.

## The rules, in three sentences

> Give a website a daily limit, or block it.
> Need something? Open it for 2 minutes, 3 times a day.
> Changing your mind takes 5 minutes.

If a feature can't be explained by these, it needs a very good reason to exist.

## What changed

| 1.2.1 | Now |
|---|---|
| Block switch, and a daily limit hidden behind the name | One menu per website: No limit, 2 hours … 10 minutes, Blocked |
| 4 difficulties and 3 visit lengths | Gone. One setting: how long unblocking takes |
| Open anyway → Quick visit → reason → letters → wait → confirm | Open for 2 minutes → 10 seconds → open |
| Waits that grow with every visit | Always 10 seconds |
| No way back from a mistake | Undo for a minute |
| Attempts and averages in the list | Gone. The blocked page has one line about today |
| 6 settings sections | 3 settings. Tracking and data are behind "More" |
| No onboarding | A tour you try out on a fake ScreenTime, then your own websites |
| Lock | Lock in |

Locking in stays as the only way to make things harder, because people asked for a password or something
harder to get around.

## Onboarding

NN/g compared people who read an app's tutorial with people who skipped it [9]. Success was the same (91%
and 94%), and readers found the tasks *harder*. Their advice is to let people do things instead, so nothing
in our tour is only for reading. Our first version asked one question and explained too little.

1. **Tour, 4 steps.** Each one explains a feature next to a fake ScreenTime, and asks you to try it: look at
   another day, set a limit and a block, open a closed website for 2 minutes, lock in. It uses the real
   popup and rules with made-up numbers, so it can't go out of date or change anything.
2. **Your turn.** Which websites eat your time, and how much a day is okay. Nothing is picked for you.
3. **All set.** How to pin it, and the smaller features in one line each.

The tour can be skipped at any step, and opened again from the settings.

## Audit of our own screens

Every screen and state, looked at in the real popup size, with checks for contrast (4.5 to 1), click targets
(24 px), names for screen readers and sideways scrolling.

| Found | Fixed |
|---|---|
| The chart pushed the websites below the fold | Chart is a third smaller, 3 websites show at once |
| A limit closed a website without warning | The icon counts down the last 5 minutes |
| The limit page didn't say when it opens again | "30m used, opens again tomorrow" |
| Asking to unblock couldn't be taken back there | "Keep it blocked" |
| "Unblocking takes" also decides raising a limit | Says so |
| Menus looked different in the list and in settings | One menu style |
| Small links, no heading in settings | Fixed |

Still open: nobody outside the project has tried it yet. Watching 5 people install it and block one website
would tell us more than this audit. People who don't pin the icon won't see its countdown.

## Not doing

- **Streaks, points, badges.** The same hooks we're trying to undo.
- **Guilt.** We show the numbers, without comments.
- **Schedules.** Already built and removed once for simplicity.
- **A warning inside the page before time is up.** The icon counts down instead. A warning in the page would need access to every website, and Chrome would
  disable the extension until people accept it.

## Sources

"Read" means the paper or article itself, "summary" means search results only.

1. Infinite scroll: [Deakin University](https://www.deakin.edu.au/research/research-news-and-publications/article/cant-stop-endlessly-scrolling),
   [ASMC article](https://riviste.unime.it/index.php/ASMC/article/view/5321/pdf) (summary)
2. Baughan et al., CHI 2022, ["I Don't Even Remember What I Read"](https://www.washington.edu/news/2022/05/23/people-enter-a-dissociative-state-when-using-social-media/) (summary)
3. Haliburton et al., CHI 2024, [Design frictions, 1,039 users](https://www.medien.ifi.lmu.de/pubdb/publications/pub/haliburton2024chi/haliburton2024chi.pdf) (read in part)
4. Allcott, Gentzkow and Song, AER 2022, [Digital Addiction](https://www.nber.org/system/files/working_papers/w28936/w28936.pdf) (summary)
5. Lukoff et al., IMWUT 2018, [Meaningful or meaningless](https://faculty.washington.edu/alexisr/meaninglessPhoneUse.pdf) (summary)
6. Grüning, Riedel and Lorenz-Spreen, PNAS 2023, [one sec](https://pmc.ncbi.nlm.nih.gov/articles/PMC9974409) (read)
7. Lyngs et al., [Review of 367 self-control tools](https://arxiv.org/pdf/1902.00157) (summary)
8. GCN, [App limits that backfire](https://gcn.com/phone-flags-minute-app-limit-meant/24002/) (summary)
9. NN/g, [Mobile tutorials](https://www.nngroup.com/articles/mobile-tutorials/), 70 people, 4 apps (read)
10. Opal help: [sessions](https://help.opalapp.com/article/how-to-use-sessions), [time limits](https://help.opalapp.com/article/how-to-use-time-limits),
    [Waiting Room](https://help.opalapp.com/article/how-to-choose-your-waiting-room), [Emergency Pass](https://help.opalapp.com/article/how-to-use-your-emergency-pass) (read).
    The heads-up is from its [App Store](https://apps.apple.com/us/app/opal-screen-time-control/id1497465230) release notes (summary)
11. [ScreenZen](https://www.screenzen.co/) and its [App Store page](https://apps.apple.com/us/app/-/id1541027222) (read)
12. [one sec](https://one-sec.app/) (read)
13. [StayFocusd](https://chromewebstore.google.com/detail/stayfocusd/laankejkbhbdhmipfmgcngdelahlfoji) (read)
14. [TechRadar on BlockSite](https://www.techradar.com/reviews/blocksite), 2022 (read)
15. [LeechBlock](https://www.proginosko.com/leechblock/) (read)
16. [Cold Turkey reviews](https://www.trustpilot.com/review/getcoldturkey.com) (read)
