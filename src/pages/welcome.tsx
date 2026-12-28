import Head from "next/head";
import { useEffect, useState } from "react";
import { hostFromInput, sumDays } from "../../public/core.js";
import { findIcon } from "../../public/icon.js";
import { button, primary } from "../components/controls";
import Tour from "../components/tour/tour";
import { loadHistory, Rule, send } from "../lib/client";

const SUGGESTIONS = [
  "youtube.com", "instagram.com", "reddit.com", "x.com", "tiktok.com", "facebook.com", "netflix.com", "twitch.tv", "linkedin.com",
];
const CHOICES: [Rule, string][] = [[15, "15 min"], [30, "30 min"], [60, "1 hour"], ["block", "None, block it"]];

const chip = (isOn: boolean) => `rounded-xl px-4 py-2.5 text-[15px] ${
  isOn ? "bg-accent font-medium text-white" : "bg-control text-ink hover:bg-control-hover"
}`;

function SiteChip({ host, isOn, onClick }: { host: string; isOn: boolean; onClick: () => void }) {
  const [icon, setIcon] = useState<string | null>(null);
  useEffect(() => { findIcon(host, 32).then(setIcon, () => {}); }, [host]);
  return (
    <button aria-pressed={isOn} onClick={onClick} className={`flex items-center gap-2 ${chip(isOn)}`}>
      {icon && <img src={icon} width={18} height={18} alt="" />}{host}
    </button>
  );
}

type View = "tour" | "setup" | "done";

/** Opens once after installing: try the features, set up your own websites, done. */
export default function Welcome() {
  const [view, setView] = useState<View>("tour");
  return (
    <div className="flex min-h-screen flex-col">
      <Head><title>Welcome to ScreenTime</title></Head>
      <header className="flex items-center justify-between px-8 py-5">
        <span className="flex items-center gap-2.5 text-[15px] font-semibold text-ink">
          <img src="/icons/icon48.png" width={28} height={28} alt="" />ScreenTime
        </span>
        {view === "tour" && (
          <button className="py-2 text-[15px] text-muted hover:text-ink" onClick={() => setView("setup")}>Skip the tour</button>
        )}
      </header>
      <main className={`mx-auto flex w-full flex-1 items-center px-6 pb-14 ${view === "tour" ? "max-w-[1032px]" : "max-w-[640px]"}`}>
        {view === "tour" && <Tour onDone={() => setView("setup")} />}
        {view === "setup" && <Setup onDone={() => setView("done")} />}
        {view === "done" && <AllSet />}
      </main>
    </div>
  );
}

/** The real thing: these websites get a rule. */
function Setup({ onDone }: { onDone: () => void }) {
  const [sites, setSites] = useState(SUGGESTIONS);
  const [picked, setPicked] = useState<string[]>([]);
  const [rule, setRule] = useState<Rule>(30);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [isBusy, setIsBusy] = useState(false);

  // Whoever was here before sees the ones they use most first.
  useEffect(() => {
    loadHistory().then((history) => {
      const usage = sumDays(Object.values(history)) as Record<string, number>;
      setSites((all) => [...all].sort((a, b) => (usage[b] ?? 0) - (usage[a] ?? 0)));
    }, () => {});
  }, []);

  const toggle = (host: string) =>
    setPicked((all) => (all.includes(host) ? all.filter((item) => item !== host) : [...all, host]));

  /** Adds what was typed. Returns the picked websites, or null if it isn't one. */
  const add = () => {
    if (!text.trim()) return picked;
    const host = hostFromInput(text);
    if (!host) {
      setError("Enter a website, like reddit.com.");
      return null;
    }
    const next = picked.includes(host) ? picked : [...picked, host];
    if (!sites.includes(host)) setSites([...sites, host]);
    setPicked(next);
    setText("");
    setError("");
    return next;
  };

  const finish = async (hosts: string[]) => {
    setIsBusy(true);
    setError("");
    try {
      // Asking for a looser rule than a website already has would start a wait to unblock it.
      const { blocked, settings } = await send({ type: "getState" });
      const isFree = (host: string) => !blocked[host] && !settings.limits[host];
      for (const host of hosts.filter(isFree)) await send({ type: "setRule", host, rule });
      await send({ type: "updateSettings", changes: { welcomed: true } });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    }
    setIsBusy(false);
  };

  return (
    <div className="w-full rounded-3xl bg-card p-8 sm:p-10">
      <h1 className="text-[28px] font-semibold tracking-tight text-ink">Your turn. Which websites eat your time?</h1>
      <div className="mt-6 flex flex-wrap gap-2">
        {sites.map((host) => <SiteChip key={host} host={host} isOn={picked.includes(host)} onClick={() => toggle(host)} />)}
      </div>
      <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Another website"
          aria-label="Another website"
          className="min-w-0 flex-1 rounded-xl bg-control px-4 py-2.5 text-[15px] text-ink placeholder:text-muted"
        />
        <button className={`${button} rounded-xl px-4 text-[15px]`}>Add</button>
      </form>

      {picked.length > 0 && (
        <>
          <h2 className="mt-8 text-lg font-semibold text-ink">How much a day is okay?</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {CHOICES.map(([value, label]) => (
              <button key={value} aria-pressed={rule === value} onClick={() => setRule(value)} className={chip(rule === value)}>
                {label}
              </button>
            ))}
          </div>
          <p className="mt-3 text-sm text-muted">For each website. You can change them one by one later.</p>
        </>
      )}

      {error && <p role="alert" className="mt-4 text-sm text-danger-text">{error}</p>}
      <div className="mt-8 flex items-center gap-4">
        <button
          className={`${primary} px-6 py-3 text-[15px]`}
          disabled={isBusy || (picked.length === 0 && !text.trim())}
          onClick={() => { const hosts = add(); if (hosts) finish(hosts); }}
        >
          Done
        </button>
        <button className="py-2 text-[15px] text-muted hover:text-ink" disabled={isBusy} onClick={() => { setPicked([]); finish([]); }}>
          Just track my time
        </button>
      </div>
    </div>
  );
}

const EXTRAS = [
  ["Week and month", "Look back as far as you've used it."],
  ["Reminders to rest", "Get a nudge after browsing for a while."],
  ["Pause or leave out websites", "For anything you don't want counted."],
  ["Your data", "Save a backup, or export it as a spreadsheet."],
];

function AllSet() {
  return (
    <div className="w-full rounded-3xl bg-card p-8 sm:p-10">
      <h1 className="text-[28px] font-semibold tracking-tight text-ink">You&apos;re all set</h1>
      <p className="mt-4 flex items-center gap-4 rounded-2xl bg-control p-4 text-[15px] leading-relaxed text-ink">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"
          aria-hidden="true" className="shrink-0 text-accent">
          <path d="M9 5a2 2 0 114 0v1h4a1 1 0 011 1v4h1a2 2 0 110 4h-1v4a1 1 0 01-1 1h-4v-1a2 2 0 10-4 0v1H5a1 1 0 01-1-1v-4h1a2 2 0 100-4H4V7a1 1 0 011-1h4V5z" />
        </svg>
        <span>Click the puzzle piece at the top right of Chrome and pin ScreenTime. That&apos;s where you see your time, change limits and lock in.</span>
      </p>
      <h2 className="mt-8 text-base font-semibold text-ink">Also in there</h2>
      <dl className="mt-3 grid gap-x-8 gap-y-4 sm:grid-cols-2">
        {EXTRAS.map(([title, note]) => (
          <div key={title}>
            <dt className="text-[15px] font-medium text-ink">{title}</dt>
            <dd className="mt-0.5 text-sm text-muted">{note}</dd>
          </div>
        ))}
      </dl>
      <button className={`${primary} mt-8 px-6 py-3 text-[15px]`} onClick={() => window.close()}>Start browsing</button>
    </div>
  );
}
