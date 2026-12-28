import { ReactNode, useState } from "react";
import { hostFromInput } from "../../public/core.js";
import { formatCountdown } from "../lib/client";

export const button = "rounded-lg bg-control px-3 py-1.5 text-[13px] text-ink hover:bg-control-hover disabled:opacity-50";
export const primary = "rounded-lg bg-accent px-4 py-1.5 text-[13px] font-medium text-white disabled:opacity-50";

export const openTour = () => chrome.tabs.create({ url: chrome.runtime.getURL("welcome.html") });

export type Options = readonly (readonly [number, string])[];

/** What a website's menu offers, loosest first. */
export const RULES: Options = [
  [0, "No limit"], [120, "2 hours a day"], [60, "1 hour a day"], [30, "30 min a day"], [15, "15 min a day"], [10, "10 min a day"],
];

/** The one menu style: quiet until it's hovered, or filled when something is set. */
export function Menu({ label, value, isSet = true, className = "", disabled, title, onChange, children }: {
  label: string;
  value: number | string;
  isSet?: boolean;
  className?: string;
  disabled?: boolean;
  title?: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <span className={`relative shrink-0 rounded-lg text-[13px] ${className} ${
      isSet ? "bg-control font-medium text-ink hover:bg-control-hover" : "text-muted hover:bg-control hover:text-ink"
    }`}>
      <select
        aria-label={label}
        value={value}
        disabled={disabled}
        title={title}
        onChange={(e) => onChange(e.target.value)}
        className="w-full cursor-pointer appearance-none rounded-lg bg-transparent py-1.5 pl-3 pr-7 disabled:cursor-default disabled:opacity-60 [&>option]:bg-card [&>option]:text-ink"
      >
        {children}
      </select>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"
        strokeLinejoin="round" aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 opacity-70">
        <path d="M6 9l6 6 6-6" />
      </svg>
    </span>
  );
}

export function Select({ label, value, options, onChange }: {
  label: string;
  value: number;
  options: Options;
  onChange: (value: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 text-[13px] text-ink">
      <span>{label}</span>
      <Menu label={label} value={value} className="w-[150px]" onChange={(next) => onChange(Number(next))}>
        {options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}
      </Menu>
    </div>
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
      {formatCountdown(change.at - now)}.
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
