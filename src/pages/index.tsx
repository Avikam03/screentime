import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { dateKey, dayTotal, hostFromInput, sumDays, weekDates } from "../../public/core.js";
import SettingsView from "../components/settings";
import SiteRow from "../components/siterow";
import WeekGraph from "../components/weekgraph";
import {
  formatDate, formatDuration, Guard, History, loadHistory, Message, refreshMs, send,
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
  settings: "M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4",
};

export default function Home() {
  const [history, setHistory] = useState<History | null>(null);
  const [guard, setGuard] = useState<Guard | null>(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [view, setView] = useState<"usage" | "settings">("usage");
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<string | null>(() => dateKey(Date.now()));
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ field: SortField; desc: boolean }>({ field: "time", desc: true });
  const [dark, setDark] = useState(false);
  const search = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => setHistory(await loadHistory()), []);

  const onSend = useCallback(async (message: Message) => {
    try {
      setGuard(await send(message));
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
  const dates = useMemo(() => weekDates(offset, now), [offset, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const totals = dates.map((date) => dayTotal(history?.[date]));
  const hasEarlier = Object.keys(history ?? {}).some((date) => date < dates[0]);

  const usage = useMemo(
    () => sumDays(selected ? [history?.[selected]] : dates.map((date) => history?.[date])) as Record<string, number>,
    [history, selected, dates],
  );
  const total = dayTotal(usage);

  const blocked = guard?.blocked ?? {};
  const isCurrent = selected ? selected === today : offset === 0;
  const text = query.trim().toLowerCase();
  const hosts = Array.from(new Set([...Object.keys(usage), ...(isCurrent ? Object.keys(blocked) : [])]))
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

  const goToWeek = (next: number) => {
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
    ? offset === 0 ? "This week" : "Week total"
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
      <header className="flex items-center justify-between py-3 pl-5 pr-3">
        {view === "settings" ? (
          <button onClick={() => setView("usage")} className="-ml-2 flex items-center gap-1 rounded-lg p-1 pr-2 text-base font-semibold text-ink hover:bg-control">
            <Icon path={ICONS.left} />Settings
          </button>
        ) : (
          <div className="flex rounded-lg bg-control p-0.5 text-[13px]">
            {([["Day", selected !== null], ["Week", selected === null]] as const).map(([label, active]) => (
              <button
                key={label}
                aria-pressed={active}
                onClick={() => {
                  if (active) return;
                  setSelected(label === "Week" ? null : offset === 0 ? today : dates[6]);
                }}
                className={`rounded-md px-3 py-1 ${active ? "bg-raised font-medium text-ink shadow-sm" : "text-muted hover:text-ink"}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <div className="flex">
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

      {error && <p role="alert" className="mx-5 mb-3 text-[13px] text-danger-text">{error}</p>}

      {view === "settings" ? (
        <SettingsView guard={guard} history={history} now={now} onSend={onSend} onImported={reload} />
      ) : (
        <div className="px-5 pb-4">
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

          <div className="mb-3 mt-3 flex items-center justify-between">
            <button className={`${iconButton} -ml-2`} disabled={!hasEarlier} onClick={() => goToWeek(offset - 1)} aria-label="Previous week">
              <Icon path={ICONS.left} />
            </button>
            <span className="text-[13px] text-muted">
              {formatDate(dates[0], { month: "short", day: "numeric" })} – {formatDate(dates[6], { month: "short", day: "numeric" })}
            </span>
            <button className={`${iconButton} -mr-2`} disabled={offset === 0} onClick={() => goToWeek(offset + 1)} aria-label="Next week">
              <Icon path={ICONS.right} />
            </button>
          </div>

          <WeekGraph dates={dates} totals={totals} today={today} selected={selected} onSelect={setSelected} />

          <input
            ref={search}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search, or type a website to block"
            aria-label="Search websites, or type one to block"
            className="mt-4 w-full rounded-lg bg-control px-3 py-2 text-sm text-ink placeholder:text-muted"
          />

          {typedHost && !hosts.includes(typedHost) && (
            <button
              onClick={() => onSend({ type: "block", host: typedHost }).then((ok) => { if (ok) setQuery(""); })}
              className="mt-2 w-full rounded-lg px-3 py-2 text-left text-sm text-link hover:bg-control"
            >
              {blocked[typedHost] ? `${typedHost} is already blocked` : `Block ${typedHost}`}
            </button>
          )}

          {hosts.length > 0 ? (
            <>
              <div className="mt-3 flex justify-between text-xs text-muted">
                {sortButton("website", "Website")}
                <span className="flex gap-4">
                  {sortButton("time", "Time")}
                  {sortButton("blocked", "Block")}
                </span>
              </div>
              <ul className="mt-1 divide-y divide-line">
                {hosts.map((host) => (
                  <SiteRow
                    key={host}
                    host={host}
                    seconds={usage[host] ?? 0}
                    share={(usage[host] ?? 0) / busiest}
                    blocked={!!blocked[host]}
                    settings={guard.settings}
                    now={now}
                    onBlock={() => onSend({ type: "block", host })}
                    onRequestUnblock={() => onSend({ type: "requestUnblock", host })}
                    onCancelUnblock={() => onSend({ type: "cancelUnblock", host })}
                    onConfirmUnblock={() => onSend({ type: "confirmUnblock", host })}
                  />
                ))}
              </ul>
            </>
          ) : !typedHost && (
            <p className="py-10 text-center text-sm text-muted">
              {query ? "No websites match." : "No browsing recorded."}
            </p>
          )}
        </div>
      )}
    </main>
  );
}
