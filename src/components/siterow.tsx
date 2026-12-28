import { ReactNode, useEffect, useState } from "react";
import { closedBy } from "../../public/core.js";
import { findIcon } from "../../public/icon.js";
import { formatClock, formatCountdown, formatDuration, formatLimit, Guard, Message, Rule } from "../lib/client";
import { Menu, RULES } from "./controls";

type Props = {
  host: string;
  seconds: number;
  share: number; // 0..1 of the busiest site
  guard: Guard;
  isToday: boolean;
  isHinted?: boolean; // points at the menu, in the tour
  spentToday: number;
  now: number;
  onSend: (message: Message) => void;
};

const link = "py-0.5 font-medium text-link hover:underline"; // tall enough to hit

/** One website: its time, and one menu that decides how much of it is okay. */
export default function SiteRow({ host, seconds, share, guard, isToday, isHinted, spentToday, now, onSend }: Props) {
  const { settings } = guard;
  const [icon, setIcon] = useState<string | null>(null);
  const blocked = !!guard.blocked[host];
  const limit = settings.limits[host] ?? 0;
  const locked = settings.lockUntil > now;
  const rule: Rule = blocked ? "block" : limit;
  const setRule = (next: Rule) => onSend({ type: "setRule", host, rule: next });

  useEffect(() => {
    let current = true;
    findIcon(host, 32).then((url) => current && setIcon(url), () => {});
    return () => { current = false; };
  }, [host]);

  // With a limit the bar fills up towards it, otherwise it compares websites.
  const isUsedUp = limit > 0 && !blocked && seconds >= limit * 60;
  const filled = limit > 0 && isToday ? Math.min(1, seconds / (limit * 60)) : share;

  return (
    <li className="py-4">
      <div className="flex items-center gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center">
          {icon
            ? <img src={icon} width={24} height={24} alt="" className="h-6 w-6 rounded-md drop-shadow-[0_0_1px_var(--muted)]" />
            : <span aria-hidden="true" className="flex h-7 w-7 items-center justify-center rounded-lg bg-control text-[13px] font-semibold uppercase text-muted">{host[0]}</span>}
        </span>
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink" title={host}>{host}</span>
        {!blocked && (
          <span aria-hidden="true" className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-track">
            <span className={`block h-full rounded-full ${isUsedUp && isToday ? "bg-switch" : "bg-accent"}`} style={{ width: `${filled * 100}%` }} />
          </span>
        )}
        <span className="w-[62px] shrink-0 whitespace-nowrap text-right text-sm tabular-nums text-ink">{formatDuration(seconds)}</span>
        <Menu
          label={`Limit for ${host}`}
          value={rule}
          isSet={rule !== 0}
          className={`w-[124px] ${isHinted ? "hint" : ""}`}
          disabled={blocked && locked}
          title={blocked && locked ? `Locked in until ${formatClock(settings.lockUntil)}` : undefined}
          onChange={(next) => setRule(next === "block" ? "block" : Number(next))}
        >
          {RULES.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          {/* Older versions offered more limits. */}
          {limit > 0 && !RULES.some(([value]) => value === limit) && <option value={limit}>{formatLimit(limit)} a day</option>}
          <option value="block">Blocked</option>
        </Menu>
      </div>
      <Status host={host} guard={guard} spentToday={spentToday} now={now} onSend={onSend} onKeep={() => setRule(rule)} />
    </li>
  );
}

/** At most one line: the thing about this website that matters right now. */
function Status({ host, guard, spentToday, now, onSend, onKeep }: Pick<Props, "host" | "guard" | "spentToday" | "now" | "onSend"> & {
  onKeep: () => void;
}) {
  const { settings } = guard;
  const blocked = !!guard.blocked[host];
  const readyAt = blocked ? settings.pending[host] : undefined;
  const change = blocked ? undefined : settings.pendingLimits[host];
  const visitUntil = settings.visits[host]?.until ?? 0;
  const keep = <button className={link} onClick={onKeep}>{blocked ? "Keep blocked" : "Keep limit"}</button>;

  const line = (text: string, actions?: ReactNode) => (
    <div className="flex items-center gap-3 pl-10 pt-0.5 text-[13px] leading-5">
      <span className="tabular-nums text-muted">{text}</span>
      {actions}
    </div>
  );

  if (readyAt !== undefined && readyAt > now) return line(`You can unblock in ${formatCountdown(readyAt - now)}`, keep);
  if (readyAt !== undefined) {
    return line("Still want to unblock it?", (
      <>
        <button className="py-0.5 text-muted hover:text-ink" onClick={() => onSend({ type: "confirmUnblock", host })}>Unblock</button>
        {keep}
      </>
    ));
  }
  if (change) {
    return line(`${change.value ? `Changes to ${formatLimit(change.value)} a day` : "Limit ends"} in ${formatCountdown(change.at - now)}`, keep);
  }
  if (settings.undo?.host === host) {
    return line(blocked ? "Blocked from now on" : "Limit set", (
      <button className={link} onClick={() => onSend({ type: "undoRule" })}>Undo</button>
    ));
  }
  if (visitUntil > now) {
    return line(`Open for ${formatCountdown(visitUntil - now)}`, (
      <button className={link} onClick={() => onSend({ type: "endVisit", host })}>Close now</button>
    ));
  }
  const isUsedUp = closedBy({ blocked: guard.blocked, settings, spent: { [host]: spentToday } }, host, now) === "limit";
  return isUsedUp ? line("Time's up, opens again tomorrow") : null;
}
