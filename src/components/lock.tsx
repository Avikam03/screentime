import { useState } from "react";
import { formatClock, formatCountdown } from "../lib/client";
import { button } from "./controls";

const MINUTE = 60_000;

/** Picks how long to lock for, then asks once more because it can't be undone. */
export function LockPicker({ now, onLock, onClose }: {
  now: number;
  onLock: (until: number) => void;
  onClose: () => void;
}) {
  const [until, setUntil] = useState<number | null>(null);
  const choices: [string, number][] = [
    ["30 min", now + 30 * MINUTE],
    ["1 hour", now + 60 * MINUTE],
    ["4 hours", now + 240 * MINUTE],
    ["Today", new Date(now).setHours(24, 0, 0, 0)],
  ];
  return (
    <section aria-label="Lock blocks" className="mb-5 rounded-xl border border-line p-4">
      <h2 className="text-sm font-semibold text-ink">
        {until === null ? "Lock your blocks" : `Lock until ${formatClock(until)}?`}
      </h2>
      <p className="mt-1 text-[13px] leading-snug text-muted">
        {until === null ? "Nothing can be unblocked or visited until the time is up." : "You can't undo this."}
      </p>
      <div className="mt-3 flex gap-2">
        {until === null ? choices.map(([label, time]) => (
          <button key={label} className={`${button} flex-1 whitespace-nowrap px-0`} onClick={() => setUntil(time)}>{label}</button>
        )) : (
          <>
            <button className={button} onClick={onClose}>Cancel</button>
            <button
              className="rounded-lg bg-danger px-4 py-1.5 text-[13px] font-medium text-white"
              onClick={() => onLock(until)}
            >
              Lock
            </button>
          </>
        )}
      </div>
    </section>
  );
}

export function LockCountdown({ until, now }: { until: number; now: number }) {
  return (
    <section aria-label="Blocks are locked" className="mb-6 rounded-xl bg-control py-5 text-center">
      <p role="timer" className="text-[44px] font-semibold leading-none tracking-tight tabular-nums text-ink">
        {formatCountdown(until - now)}
      </p>
      <p className="mt-2 text-[13px] text-muted">Blocks are locked until {formatClock(until)}</p>
    </section>
  );
}
