import { formatCountdown } from "../lib/client";

export type Options = readonly (readonly [number, string])[];

export const LIMITS: Options = [
  [0, "No limit"], [10, "10 minutes"], [15, "15 minutes"], [30, "30 minutes"], [45, "45 minutes"],
  [60, "1 hour"], [120, "2 hours"], [180, "3 hours"], [240, "4 hours"],
];

export function Select({ label, value, options, onChange }: {
  label: string;
  value: number;
  options: Options;
  onChange: (value: number) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-3 text-[13px] text-ink">
      <span className="truncate">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="shrink-0 rounded-lg border-r-8 border-transparent bg-control py-1.5 pl-3 pr-1.5 text-[13px] text-ink"
      >
        {options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}
      </select>
    </label>
  );
}

export function PendingChange({ change, options, now }: {
  change: { value: number; at: number } | null | undefined;
  options: Options;
  now: number;
}) {
  if (!change) return null;
  return (
    <p className="mt-2 text-[13px] tabular-nums text-muted">
      Changes to {options.find(([value]) => value === change.value)?.[1].toLowerCase()} in{" "}
      {formatCountdown(change.at - now)}
    </p>
  );
}
