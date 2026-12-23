import { useState } from "react";
import { hostFromInput } from "../../public/core.js";
import { formatCountdown } from "../lib/client";

export const button = "rounded-lg bg-control px-3 py-1.5 text-[13px] text-ink hover:bg-control-hover disabled:opacity-50";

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

/** A list of websites with a field to add one. */
export function SiteList({ label, hosts, onChange }: {
  label: string;
  hosts: string[];
  onChange: (hosts: string[]) => void;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");

  const add = () => {
    if (!text.trim()) return;
    const host = hostFromInput(text);
    if (!host) return setError("Enter a website, like reddit.com.");
    setError("");
    setText("");
    if (!hosts.includes(host)) onChange([...hosts, host]);
  };

  return (
    <div>
      <form onSubmit={(e) => { e.preventDefault(); add(); }} className="flex gap-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={add}
          placeholder="reddit.com"
          aria-label={label}
          className="min-w-0 flex-1 rounded-lg bg-control px-3 py-1.5 text-[13px] text-ink placeholder:text-muted"
        />
        <button className={button}>Add</button>
      </form>
      {error && <p className="mt-2 text-[13px] text-danger-text">{error}</p>}
      {hosts.length > 0 && (
        <ul className="mt-2">
          {hosts.map((host) => (
            <li key={host} className="flex items-center justify-between py-1 text-[13px] text-ink">
              <span className="truncate">{host}</span>
              <button
                type="button"
                aria-label={`Remove ${host}`}
                className="text-muted hover:text-ink"
                onClick={() => onChange(hosts.filter((item) => item !== host))}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
