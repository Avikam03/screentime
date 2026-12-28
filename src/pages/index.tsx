import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { dateKey, dayTotal, hasRules, hostFromInput, monthDates, monthOffset, settleSettings, sumDays, weekDates, weekOffset } from "../../public/core.js";
import { LockButton, LockCountdown, LockPicker } from "../components/lock";
import SettingsView from "../components/settings";
import SiteRow from "../components/siterow";
import UsageGraph from "../components/usagegraph";
import WelcomeNote from "../components/welcomenote";
import {
  FOREVER, formatClock, formatDate, formatDuration, Guard, History, loadHistory, Message, refreshMs, send,
} from "../lib/client";

const iconButton = "rounded-lg p-2 text-muted hover:bg-control-hover hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent";

function Icon({ path }: { path: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

const ICONS = {
  left: "M15 5l-7 7 7 7",
  right: "M9 5l7 7-7 7",
  settings: "M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4",
};

export default function Home() {
  const [history, setHistory] = useState<History | null>(null);
  const [loaded, setGuard] = useState<Guard | null>(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [view, setView] = useState<"usage" | "settings">("usage");
  const [isLocking, setIsLocking] = useState(false);
  const [isMonth, setIsMonth] = useState(false);
  const [offset, setOffset] = useState(0); // weeks, or months in the month view
  const [selected, setSelected] = useState<string | null>(() => dateKey(Date.now()));
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => setHistory(await loadHistory()), []);

  const onSend = useCallback(async (message: Message) => {
    try {
      setGuard(await send(message));
      setNow(Date.now());
      setError("");
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  }, []);

  useEffect(() => {
    if (window.location.hash === "#settings") setView("settings");

    // getState also makes the worker count the time up to this moment.
    const refresh = () => onSend({ type: "getState" }).then(reload);
    refresh();
    const poll = setInterval(refresh, refreshMs);
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => { clearInterval(poll); clearInterval(clock); };
  }, [onSend, reload]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setView("usage");
        setTimeout(() => search.current?.focus());
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  // Changes can come due between refreshes.
  const guard = loaded && { ...loaded, settings: settleSettings(loaded.settings, now) as Guard["settings"] };
  const today = dateKey(now);
  const dates = useMemo(() => (isMonth ? monthDates : weekDates)(offset, now), [isMonth, offset, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const totals = dates.map((date) => dayTotal(history?.[date]));
  const hasEarlier = Object.keys(history ?? {}).some((date) => date < dates[0]);

  const usage = useMemo(
    () => sumDays(selected ? [history?.[selected]] : dates.map((date) => history?.[date])) as Record<string, number>,
    [history, selected, dates],
  );
  const total = dayTotal(usage);

  const blocked = guard?.blocked ?? {};
  const limits = guard?.settings.limits ?? {};
  const lockUntil = guard?.settings.lockUntil ?? 0;
  const canLock = !!guard && hasRules(guard) && lockUntil <= now;
  const pausedUntil = guard?.settings.pausedUntil ?? 0;
  const isCurrent = selected ? selected === today : offset === 0;
  const text = query.trim().toLowerCase();
  const typedHost = hostFromInput(query);
  const hasRule = (host: string) => !!blocked[host] || !!limits[host];
  // Past dates leave out websites that only have a rule, unless one is typed: it can't be added twice.
  const ruled = [...Object.keys(blocked), ...Object.keys(limits)].filter((host) => isCurrent || host === typedHost);
  const hosts = Array.from(new Set([...Object.keys(usage), ...ruled]))
    .filter((host) => host.includes(text) || host === typedHost)
    .sort((a, b) => (usage[b] ?? 0) - (usage[a] ?? 0));
  const groups: [string, string[]][] = [
    ["Limited and blocked", hosts.filter(hasRule)],
    [hosts.some(hasRule) ? "Other websites" : "Websites", hosts.filter((host) => !hasRule(host))],
  ];
  const busiest = Math.max(1, ...Object.values(usage));
  const isNew = Object.keys(history ?? {}).length === 0;

  const showDay = (date: string) => {
    setIsMonth(false);
    setOffset(weekOffset(date, now));
    setSelected(date);
  };

  const period = isMonth ? "Month" : selected ? "Day" : "Week";
  const showPeriod = (next: string) => {
    if (next === period) return;
    // Stay on the dates being looked at, but not on days that haven't happened.
    const last = dates[dates.length - 1];
    const date = selected ?? (last > today ? today : last);
    if (next === "Day") return showDay(date);
    setSelected(null);
    setIsMonth(next === "Month");
    setOffset(next === "Month" ? monthOffset(date, now) : weekOffset(date, now));
  };

  const goTo = (next: number) => {
    setOffset(next);
    // Keep the same weekday, but never land on a day that hasn't happened.
    if (selected) {
      const date = weekDates(next, now)[dates.indexOf(selected)];
      setSelected(date > today ? today : date);
    }
  };

  const heading = selected === null
    ? isMonth ? offset === 0 ? "This month" : "Month total" : offset === 0 ? "This week" : "Week total"
    : selected === today ? "Today" : formatDate(selected, { weekday: "long", month: "short", day: "numeric" });
  const countedDays = totals.filter((seconds) => seconds > 0).length;

  if (!history || !guard) {
    return (
      <main className="app p-5 text-sm text-muted">
        {error ? `Couldn't load your screen time. ${error}` : null}
      </main>
    );
  }

  return (
    <main className="app">
      <header className="flex items-center justify-between px-4 pb-3 pt-4">
        {view === "settings" ? (
          <button onClick={() => setView("usage")} className="flex items-center gap-1 rounded-lg p-1 pr-2 text-base font-semibold text-ink hover:bg-control">
            <Icon path={ICONS.left} /><h1>Settings</h1>
          </button>
        ) : (
          <div className="flex rounded-lg bg-control-hover p-0.5 text-[13px]">
            {["Day", "Week", "Month"].map((label) => (
              <button
                key={label}
                aria-pressed={period === label}
                onClick={() => showPeriod(label)}
                className={`rounded-md px-3 py-1 ${period === label ? "bg-raised font-medium text-ink shadow-sm" : "text-muted hover:text-ink"}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <div className="flex">
          {view === "usage" && canLock && (
            <LockButton isOpen={isLocking} onClick={() => setIsLocking(!isLocking)} />
          )}
          {view === "usage" && (
            <button onClick={() => setView("settings")} aria-label="Settings" className={iconButton}>
              <Icon path={ICONS.settings} />
            </button>
          )}
        </div>
      </header>

      {error && <p role="alert" className="mx-4 mb-3 text-[13px] text-danger-text">{error}</p>}

      {view === "settings" ? (
        <SettingsView guard={guard} history={history} now={now} onSend={onSend} onImported={reload} />
      ) : (
        <div className="px-4 pb-4">
          <WelcomeNote guard={guard} onSend={onSend} />
          {lockUntil > now && <LockCountdown until={lockUntil} now={now} />}
          {isLocking && canLock && (
            <LockPicker
              now={now}
              onLock={(until) => onSend({ type: "lock", until }).then(() => setIsLocking(false))}
              onClose={() => setIsLocking(false)}
            />
          )}
          {pausedUntil > now && (
            <div className="mb-4 flex items-center justify-between rounded-2xl bg-card px-4 py-3 text-[13px] text-ink">
              {pausedUntil === FOREVER ? "Tracking is paused" : `Tracking is paused until ${formatClock(pausedUntil)}`}
              <button
                className="font-medium text-link hover:underline"
                onClick={() => onSend({ type: "updateSettings", changes: { pausedUntil: 0 } })}
              >
                Resume
              </button>
            </div>
          )}
          {!isNew && (
            <section aria-label="Screen time" className="mb-4 rounded-2xl bg-card px-4 pb-3 pt-2">
              <div className="mb-4 flex items-start justify-between">
                <div className="pt-1.5">
                  <h1 className="text-[13px] text-muted">{heading}</h1>
                  <p className="text-[28px] font-semibold leading-tight tracking-tight text-ink">{formatDuration(total)}</p>
                </div>
                <div className="-mr-2 text-right text-[13px]">
                  <div className="flex items-center">
                    <button className={iconButton} disabled={!hasEarlier} onClick={() => goTo(offset - 1)} aria-label={isMonth ? "Previous month" : "Previous week"}>
                      <Icon path={ICONS.left} />
                    </button>
                    <span className="font-medium text-ink">
                      {isMonth
                        ? formatDate(dates[0], { month: "long", year: "numeric" })
                        : `${formatDate(dates[0], { month: "short", day: "numeric" })} – ${formatDate(dates[6], { month: "short", day: "numeric" })}`}
                    </span>
                    <button className={iconButton} disabled={offset === 0} onClick={() => goTo(offset + 1)} aria-label={isMonth ? "Next month" : "Next week"}>
                      <Icon path={ICONS.right} />
                    </button>
                  </div>
                  <p className="pr-2 tabular-nums text-muted">
                    {formatDuration(countedDays ? totals.reduce((a, b) => a + b, 0) / countedDays : 0)} a day on average
                  </p>
                </div>
              </div>
              <UsageGraph dates={dates} totals={totals} today={today} selected={selected} onSelect={showDay} />
            </section>
          )}

          <input
            ref={search}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search, or type a website to add"
            aria-label="Search websites, or type one to add"
            className="w-full rounded-xl bg-card px-4 py-3 text-sm text-ink placeholder:text-muted"
          />

          {typedHost && !hosts.includes(typedHost) && (
            <div className="mt-2">
              {([
                [`Limit ${typedHost} to 30 min a day`, { type: "setRule", host: typedHost, rule: 30 }],
                [`Block ${typedHost}`, { type: "setRule", host: typedHost, rule: "block" }],
              ] as [string, Message][]).map(([label, message]) => (
                <button
                  key={label}
                  onClick={() => onSend(message).then((ok) => { if (ok) setQuery(""); })}
                  className="w-full rounded-lg px-3 py-2 text-left text-sm text-link hover:bg-control"
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {hosts.length > 0 ? (
            groups.map(([title, items]) => items.length > 0 && (
              <section key={title}>
                <h2 className="mb-2 mt-5 px-1 text-[15px] font-semibold text-ink">{title}</h2>
                <ul className="divide-y divide-line rounded-2xl bg-card px-4">
                  {items.map((host) => (
                    <SiteRow
                      key={host}
                      host={host}
                      seconds={usage[host] ?? 0}
                      share={(usage[host] ?? 0) / busiest}
                      guard={guard}
                      isToday={selected === today}
                      spentToday={history[today]?.[host] ?? 0}
                      now={now}
                      onSend={onSend}
                    />
                  ))}
                </ul>
              </section>
            ))
          ) : !typedHost && (
            <div className="py-8 text-center text-sm text-muted">
              {query ? "No websites match." : isNew ? "Websites you visit will show up here." : "No browsing recorded."}
            </div>
          )}
        </div>
      )}
    </main>
  );
}
