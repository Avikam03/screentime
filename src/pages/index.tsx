import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { dateKey, dayTotal, hasRules, hostFromInput, monthDates, monthOffset, siteAverage, sumDays, weekDates, weekOffset } from "../../public/core.js";
import { LockCountdown, LockPicker } from "../components/lock";
import SettingsView from "../components/settings";
import SiteRow from "../components/siterow";
import UsageGraph from "../components/usagegraph";
import {
  FOREVER, formatClock, formatDate, formatDuration, Guard, History, loadHistory, Message, refreshMs, send,
} from "../lib/client";

type SortField = "website" | "time" | "blocked";

const iconButton = "rounded-lg p-2 text-muted hover:bg-control hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent";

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
  moon: "M20.35 15.35A9 9 0 018.65 3.65 9 9 0 1020.35 15.35z",
  sun: "M12 3v1m0 16v1m9-9h-1M4 12H3m15.36 6.36l-.7-.7M6.34 6.34l-.7-.7m12.72 0l-.7.7M6.34 17.66l-.7.7M16 12a4 4 0 11-8 0 4 4 0 018 0z",
  lock: "M7 11V8a5 5 0 0110 0v3M6 11h12a1 1 0 011 1v7a1 1 0 01-1 1H6a1 1 0 01-1-1v-7a1 1 0 011-1z",
  settings: "M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4",
};

export default function Home() {
  const [history, setHistory] = useState<History | null>(null);
  const [guard, setGuard] = useState<Guard | null>(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [view, setView] = useState<"usage" | "settings">("usage");
  const [isLocking, setIsLocking] = useState(false);
  const [isMonth, setIsMonth] = useState(false);
  const [offset, setOffset] = useState(0); // weeks, or months in the month view
  const [selected, setSelected] = useState<string | null>(() => dateKey(Date.now()));
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ field: SortField; desc: boolean }>({ field: "time", desc: true });
  const [dark, setDark] = useState(false);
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
    setDark(document.documentElement.classList.contains("dark"));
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
  const hosts = Array.from(new Set([...Object.keys(usage), ...(isCurrent ? [...Object.keys(blocked), ...Object.keys(limits)] : [])]))
    .filter((host) => host.includes(text))
    .sort((a, b) => {
      const byTime = (usage[b] ?? 0) - (usage[a] ?? 0);
      const direction = sort.desc ? 1 : -1;
      if (sort.field === "website") return direction * b.localeCompare(a);
      if (sort.field === "blocked") return direction * (Number(!!blocked[b]) - Number(!!blocked[a])) || byTime;
      return direction * byTime;
    });
  const busiest = Math.max(1, ...Object.values(usage));
  const typedHost = hostFromInput(query);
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

  const toggleTheme = () => {
    document.documentElement.classList.toggle("dark", !dark);
    localStorage.setItem("theme", dark ? "light" : "dark");
    setDark(!dark);
  };

  const sortBy = (field: SortField) => {
    setSort((s) => (s.field === field ? { field, desc: !s.desc } : { field, desc: field !== "website" }));
  };

  const sortButton = (field: SortField, label: string) => (
    <button onClick={() => sortBy(field)} className={sort.field === field ? "text-ink" : "hover:text-ink"}>
      {label}{sort.field === field && (sort.desc ? " ↓" : " ↑")}
    </button>
  );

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
      <header className="flex items-center justify-between pb-4 pl-6 pr-4 pt-4">
        {view === "settings" ? (
          <button onClick={() => setView("usage")} className="-ml-2 flex items-center gap-1 rounded-lg p-1 pr-2 text-base font-semibold text-ink hover:bg-control">
            <Icon path={ICONS.left} />Settings
          </button>
        ) : (
          <div className="flex rounded-lg bg-control p-0.5 text-[13px]">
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
            <button onClick={() => setIsLocking(!isLocking)} aria-expanded={isLocking} aria-label="Lock blocks" title="Lock blocks" className={iconButton}>
              <Icon path={ICONS.lock} />
            </button>
          )}
          <button onClick={toggleTheme} aria-label={dark ? "Use light theme" : "Use dark theme"} className={iconButton}>
            <Icon path={dark ? ICONS.sun : ICONS.moon} />
          </button>
          {view === "usage" && (
            <button onClick={() => setView("settings")} aria-label="Settings" className={iconButton}>
              <Icon path={ICONS.settings} />
            </button>
          )}
        </div>
      </header>

      {error && <p role="alert" className="mx-6 mb-3 text-[13px] text-danger-text">{error}</p>}

      {view === "settings" ? (
        <SettingsView guard={guard} history={history} now={now} onSend={onSend} onImported={reload} />
      ) : (
        <div className="px-6 pb-6">
          {lockUntil > now && <LockCountdown until={lockUntil} now={now} />}
          {isLocking && canLock && (
            <LockPicker
              now={now}
              onLock={(until) => onSend({ type: "lock", until }).then(() => setIsLocking(false))}
              onClose={() => setIsLocking(false)}
            />
          )}
          {pausedUntil > now && (
            <div className="mb-5 flex items-center justify-between rounded-lg bg-control px-3 py-2 text-[13px] text-ink">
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
            <>
              <div className="flex items-end justify-between">
                <div>
                  <h1 className="text-[13px] text-muted">{heading}</h1>
                  <p className="text-[34px] font-semibold leading-tight tracking-tight text-ink">{formatDuration(total)}</p>
                </div>
                <p className="pb-1.5 text-right text-[13px] text-muted">
                  Daily average<br />
                  <span className="tabular-nums text-ink">
                    {formatDuration(countedDays ? totals.reduce((a, b) => a + b, 0) / countedDays : 0)}
                  </span>
                </p>
              </div>

              <div className="mb-4 mt-5 flex items-center justify-between">
                <button className={`${iconButton} -ml-2`} disabled={!hasEarlier} onClick={() => goTo(offset - 1)} aria-label={isMonth ? "Previous month" : "Previous week"}>
                  <Icon path={ICONS.left} />
                </button>
                <span className="text-[13px] text-muted">
                  {isMonth
                    ? formatDate(dates[0], { month: "long", year: "numeric" })
                    : `${formatDate(dates[0], { month: "short", day: "numeric" })} – ${formatDate(dates[6], { month: "short", day: "numeric" })}`}
                </span>
                <button className={`${iconButton} -mr-2`} disabled={offset === 0} onClick={() => goTo(offset + 1)} aria-label={isMonth ? "Next month" : "Next week"}>
                  <Icon path={ICONS.right} />
                </button>
              </div>

              <UsageGraph dates={dates} totals={totals} today={today} selected={selected} onSelect={showDay} />
            </>
          )}

          <input
            ref={search}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search, or type a website to block"
            aria-label="Search websites, or type one to block"
            className={`${isNew ? "mt-1" : "mt-6"} w-full rounded-lg bg-control px-3.5 py-2.5 text-sm text-ink placeholder:text-muted`}
          />

          {typedHost && !hosts.includes(typedHost) && (
            <div className="mt-2">
              {([
                [blocked[typedHost] ? `${typedHost} is already blocked` : `Block ${typedHost}`, { type: "block", host: typedHost }],
                [`Limit ${typedHost} to 30 minutes a day`, { type: "setLimit", host: typedHost, minutes: 30 }],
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
            <>
              <div className="mb-1 mt-5 flex justify-between text-xs text-muted">
                {sortButton("website", "Website")}
                <span className="flex gap-4">
                  {sortButton("time", "Time")}
                  {sortButton("blocked", "Block")}
                </span>
              </div>
              <ul>
                {hosts.map((host) => (
                  <SiteRow
                    key={host}
                    host={host}
                    seconds={usage[host] ?? 0}
                    share={(usage[host] ?? 0) / busiest}
                    blocked={!!blocked[host]}
                    settings={guard.settings}
                    isToday={selected === today}
                    average={siteAverage(history, host, now)}
                    attempts={guard.attempts[host] ?? 0}
                    now={now}
                    onBlock={() => onSend({ type: "block", host })}
                    onRequestUnblock={() => onSend({ type: "requestUnblock", host })}
                    onCancelUnblock={() => onSend({ type: "cancelUnblock", host })}
                    onConfirmUnblock={() => onSend({ type: "confirmUnblock", host })}
                    onEndVisit={() => onSend({ type: "endVisit", host })}
                    onSetLimit={(minutes) => onSend({ type: "setLimit", host, minutes })}
                  />
                ))}
              </ul>
            </>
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
