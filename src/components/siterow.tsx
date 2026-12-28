import { useEffect, useState } from "react";
import { closedBy } from "../../public/core.js";
import { findIcon } from "../../public/icon.js";
import { formatClock, formatCountdown, formatDuration, formatLimit, Settings } from "../lib/client";
import { LIMITS, PendingChange, Select } from "./controls";

type Props = {
  host: string;
  seconds: number;
  share: number; // 0..1 of the busiest site
  blocked: boolean;
  settings: Settings;
  isToday: boolean;
  spentToday: number;
  average: number; // seconds a day over the last week
  attempts: number; // times it was opened today while blocked
  now: number;
  onBlock: () => void;
  onRequestUnblock: () => void;
  onCancelUnblock: () => void;
  onConfirmUnblock: () => void;
  onEndVisit: () => void;
  onSetLimit: (minutes: number) => void;
};

export default function SiteRow(props: Props) {
  const { host, seconds, share, blocked, settings, now } = props;
  const [open, setOpen] = useState(false);
  const [icon, setIcon] = useState<string>();
  const locked = blocked && settings.lockUntil > now;
  const readyAt = blocked ? settings.pending[host] : undefined;
  const limit = settings.limits[host] ?? 0;
  const reached = props.isToday && limit > 0 && seconds >= limit * 60;
  const guard = { blocked: { [host]: blocked }, settings, spent: { [host]: props.spentToday } };
  const reason = closedBy({ ...guard, settings: { ...settings, visits: {} } }, host, now);
  const visitUntil = reason ? settings.visits[host]?.until ?? 0 : 0;
  const notes = props.isToday && visitUntil <= now ? [
    reason === "limit" && "Limit reached, blocked until tomorrow",
    props.attempts > 0 && `Tried to open ${props.attempts === 1 ? "once" : `${props.attempts} times`} today`,
  ].filter(Boolean) : [];
  const ready = readyAt !== undefined && now >= readyAt;

  useEffect(() => {
    let current = true;
    findIcon(host, 32).then((url) => current && setIcon(url), () => {});
    return () => { current = false; };
  }, [host]);

  return (
    <li className="px-4 py-3">
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-control">
          <img src={icon} width={20} height={20} alt="" className="h-5 w-5 drop-shadow-[0_0_1px_var(--muted)]" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <button
              aria-expanded={open}
              aria-label={`${host}, daily limit`}
              onClick={() => setOpen(!open)}
              className="group flex min-w-0 items-center gap-1 text-sm font-medium text-ink"
            >
              <span className="truncate" title={host}>{host}</span>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
                strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
                className={`shrink-0 text-muted transition-transform group-hover:text-ink ${open ? "rotate-180" : ""}`}>
                <path d="M6 9l6 6 6-6" />
              </svg>
            </button>
            <span className={`shrink-0 text-sm tabular-nums ${reached ? "font-medium text-danger-text" : "text-ink"}`}>
              {formatDuration(seconds)}{props.isToday && limit > 0 && ` of ${formatLimit(limit)}`}
            </span>
          </div>
          <div className="mt-2 h-1.5 rounded-full bg-track">
            <div className="h-1.5 rounded-full bg-accent" style={{ width: `${share * 100}%` }} />
          </div>
        </div>
        <button
          role="switch"
          aria-checked={reason !== null}
          aria-label={`Block ${host}`}
          title={locked ? `Locked until ${formatClock(settings.lockUntil)}` : reason === "limit" ? "Daily limit reached" : undefined}
          disabled={locked || readyAt !== undefined || reason === "limit"}
          onClick={blocked ? props.onRequestUnblock : props.onBlock}
          className={`relative ml-1 h-[22px] w-9 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
            reason ? "bg-danger" : "bg-switch"
          }`}
        >
          <span
            className={`absolute left-0.5 top-0.5 h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-transform ${
              reason ? "translate-x-3.5" : ""
            }`}
          />
        </button>
      </div>

      {open && (
        <div className="mt-3 pl-12">
          <Select label="Daily limit" value={limit} options={LIMITS} onChange={props.onSetLimit} />
          <PendingChange change={settings.pendingLimits[host]} options={LIMITS} now={now} />
          {props.average >= 60 && (
            <p className="mt-2 text-[13px] text-muted">You average {formatDuration(props.average)} a day here.</p>
          )}
        </div>
      )}

      {notes.length > 0 && <p className="mt-2 pl-12 text-[13px] text-muted">{notes.join(" · ")}</p>}

      {visitUntil > now && (
        <div className="mt-3 flex items-center justify-between gap-3 pl-12 text-[13px]">
          <span className="tabular-nums text-muted">Open for {formatCountdown(visitUntil - now)}</span>
          <button className="font-medium text-link hover:underline" onClick={props.onEndVisit}>Block now</button>
        </div>
      )}

      {readyAt !== undefined && (
        <div className="mt-3 flex items-center justify-between gap-3 pl-12 text-[13px]">
          <span className="tabular-nums text-muted">
            {ready ? "Still want to unblock it?" : `You can unblock in ${formatCountdown(readyAt - now)}`}
          </span>
          <span className="flex shrink-0 gap-3">
            {ready && (
              <button className="text-muted hover:text-ink" onClick={props.onConfirmUnblock}>
                Unblock
              </button>
            )}
            <button className="font-medium text-link hover:underline" onClick={props.onCancelUnblock}>
              Keep blocked
            </button>
          </span>
        </div>
      )}
    </li>
  );
}
