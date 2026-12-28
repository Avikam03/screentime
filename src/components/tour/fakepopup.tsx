import { useMemo, useState } from "react";
import { dateKey, dayTotal, hasRules } from "../../../public/core.js";
import { formatDate, formatDuration, Guard, Message } from "../../lib/client";
import { LockButton, LockCountdown, LockPicker } from "../lock";
import SiteRow from "../siterow";
import UsageGraph from "../usagegraph";
import { demoHistory } from "./demo";

export type Hint = "day" | "lock" | string | null; // or the website whose menu to use

/** The popup, built from its real parts, with made-up numbers. */
export default function FakePopup({ guard, now, error, hint, onSend, onSelectDay }: {
  guard: Guard;
  now: number;
  error: string;
  hint: Hint;
  onSend: (message: Message) => void;
  onSelectDay?: () => void;
}) {
  const today = dateKey(now);
  const history = useMemo(() => demoHistory(now), [today]); // eslint-disable-line react-hooks/exhaustive-deps
  const [selected, setSelected] = useState(today);
  const [isLocking, setIsLocking] = useState(false);
  const dates = Object.keys(history);
  const usage = history[selected];
  const busiest = Math.max(...Object.values(usage));
  const { lockUntil } = guard.settings;
  const hosts = Object.keys(usage).sort((a, b) => usage[b] - usage[a]);

  return (
    <section aria-label="ScreenTime, with made-up numbers" className="w-full max-w-[540px] rounded-[20px] border border-line bg-page p-4 shadow-2xl shadow-black/10">
      <div className="mb-3 flex h-9 items-center justify-between">
        <span className="flex items-center gap-2 text-sm font-semibold text-ink">
          <img src="/icons/icon48.png" width={22} height={22} alt="" />ScreenTime
        </span>
        {hasRules(guard) && lockUntil <= now && (
          <LockButton isOpen={isLocking} isHinted={hint === "lock" && !isLocking} onClick={() => setIsLocking(!isLocking)} />
        )}
      </div>
      {error && <p role="alert" className="mb-3 text-[13px] text-danger-text">{error}</p>}
      {lockUntil > now && <LockCountdown until={lockUntil} now={now} />}
      {isLocking && lockUntil <= now && (
        <LockPicker
          now={now}
          onLock={(until) => { onSend({ type: "lock", until }); setIsLocking(false); }}
          onClose={() => setIsLocking(false)}
        />
      )}
      {lockUntil <= now && !isLocking && (
        <div className={`mb-4 rounded-2xl bg-card px-4 pb-2 pt-3 ${hint === "day" ? "hint" : ""}`}>
          <p className="text-[13px] text-muted">{selected === today ? "Today" : formatDate(selected, { weekday: "long" })}</p>
          <p className="mb-4 text-[28px] font-semibold leading-tight tracking-tight text-ink">{formatDuration(dayTotal(usage))}</p>
          <UsageGraph
            dates={dates}
            totals={dates.map((date) => dayTotal(history[date]))}
            today={today}
            selected={selected}
            onSelect={(date) => { setSelected(date); if (date !== today) onSelectDay?.(); }}
          />
        </div>
      )}
      <ul className="divide-y divide-line rounded-2xl bg-card px-4">
        {hosts.map((host) => (
          <SiteRow
            key={host}
            host={host}
            seconds={usage[host]}
            share={usage[host] / busiest}
            guard={guard}
            isToday={selected === today}
            isHinted={hint === host}
            spentToday={history[today][host]}
            now={now}
            onSend={onSend}
          />
        ))}
      </ul>
    </section>
  );
}
