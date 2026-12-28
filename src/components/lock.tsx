import { useState } from "react";
import { formatClock, formatCountdown } from "../lib/client";
import { button } from "./controls";

const MINUTE = 60_000;

export function LockButton({ isOpen, isHinted, onClick }: { isOpen: boolean; isHinted?: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      aria-expanded={isOpen}
      className={`flex items-center gap-1.5 rounded-lg p-2 text-[13px] text-muted hover:bg-control-hover hover:text-ink ${isHinted ? "hint" : ""}`}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M7 11V8a5 5 0 0110 0v3M6 11h12a1 1 0 011 1v7a1 1 0 01-1 1H6a1 1 0 01-1-1v-7a1 1 0 011-1z" />
      </svg>
      Lock in
    </button>
  );
}

/** Picks how long to lock in for, then asks once more because it can't be undone. */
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
    ["Rest of today", new Date(now).setHours(24, 0, 0, 0)],
  ];
  return (
    <section aria-label="Lock in" className="mb-4 rounded-2xl bg-card p-4">
      <h2 className="text-sm font-semibold text-ink">
        {until === null ? "Lock in for how long?" : `Lock in until ${formatClock(until)}?`}
      </h2>
      <p className="mt-1 text-[13px] leading-snug text-muted">
        {until === null
          ? "What's closed stays closed: no 2 minute visits, no unblocking, no raising limits."
          : "You can't undo this."}
      </p>
      <div className="mt-3 flex gap-2">
        {until === null ? choices.map(([label, time]) => (
          <button key={label} className={`${button} flex-1 whitespace-nowrap px-0`} onClick={() => setUntil(time)}>{label}</button>
        )) : (
          <>
            <button className={button} onClick={onClose}>Cancel</button>
            <button
              className="rounded-lg bg-accent px-4 py-1.5 text-[13px] font-medium text-white"
              onClick={() => onLock(until)}
            >
              Yes, lock in
            </button>
          </>
        )}
      </div>
    </section>
  );
}

export function LockCountdown({ until, now }: { until: number; now: number }) {
  return (
    <section aria-label="Locked in" className="mb-4 rounded-2xl bg-accent py-5 text-center text-white">
      <p role="timer" className="text-[44px] font-semibold leading-none tracking-tight tabular-nums">
        {formatCountdown(until - now)}
      </p>
      <p className="mt-2 text-[13px]">Locked in until {formatClock(until)}</p>
    </section>
  );
}
