import { ReactNode, useEffect, useRef, useState } from "react";
import { buildBackup, buildCsv, dateKey, EASY, HARD, hostFromInput, MEDIUM, STRICT } from "../../public/core.js";
import {
  download, FOREVER, formatClock, formatCountdown, Guard, History, importBackup, Message,
} from "../lib/client";
import { LIMITS, PendingChange, Select } from "./controls";

type Props = {
  guard: Guard;
  history: History;
  now: number;
  onSend: (message: Message) => Promise<boolean>;
  onImported: () => void;
};

const DELAYS = [
  [0, "No wait"], [1, "1 minute"], [5, "5 minutes"], [15, "15 minutes"], [60, "1 hour"], [1440, "24 hours"],
] as const;
const DIFFICULTIES = [
  [EASY, "Easy", "Wait 10 seconds."],
  [MEDIUM, "Medium", "Say what you need, then wait 30 seconds. Each visit that day waits longer."],
  [HARD, "Hard", "Also type out 30 random letters, and wait twice as long."],
  [STRICT, "Strict", "No visits. The only way in is to remove the block."],
] as const;
const DIFFICULTY_NAMES = DIFFICULTIES.map(([level, name]) => [level, name] as const);
const VISIT_LENGTHS = [
  [2, "2 minutes"], [5, "5 minutes"], [10, "10 minutes"],
] as const;
const VISIT_LIMITS = [[1, "1"], [2, "2"], [3, "3"], [5, "5"], [10, "10"]] as const;
const REMINDERS = [
  [0, "Off"], [30, "30 minutes"], [60, "1 hour"], [120, "2 hours"], [180, "3 hours"],
] as const;

const button = "rounded-lg bg-control px-3 py-1.5 text-[13px] text-ink hover:bg-control-hover disabled:opacity-50";

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="border-t border-line py-6 first:border-0 first:pt-1">
      <h2 className="text-sm font-semibold text-ink">{title}</h2>
      {note && <p className="mt-1 text-[13px] leading-snug text-muted">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Lock({ until, now, onLock }: { until: number; now: number; onLock: (until: number) => void }) {
  const [choice, setChoice] = useState<number | null>(null);
  if (until > now) {
    return (
      <p className="text-[13px] text-ink">
        Locked until {formatClock(until)} <span className="tabular-nums text-muted">({formatCountdown(until - now)} left)</span>
      </p>
    );
  }
  if (choice !== null) {
    return (
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13px] text-ink">Lock until {formatClock(choice)}? You can&apos;t undo this.</p>
        <span className="flex shrink-0 gap-2">
          <button className={button} onClick={() => setChoice(null)}>Cancel</button>
          <button
            className="rounded-lg bg-danger px-3 py-1.5 text-[13px] font-medium text-white"
            onClick={() => { onLock(choice); setChoice(null); }}
          >
            Lock
          </button>
        </span>
      </div>
    );
  }
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  return (
    <div className="flex gap-2">
      <button className={button} onClick={() => setChoice(now + 3600_000)}>1 hour</button>
      <button className={button} onClick={() => setChoice(now + 4 * 3600_000)}>4 hours</button>
      <button className={button} onClick={() => setChoice(midnight.getTime())}>Rest of today</button>
    </div>
  );
}

export default function SettingsView({ guard, history, now, onSend, onImported }: Props) {
  const { settings } = guard;
  const [site, setSite] = useState("");
  const [siteError, setSiteError] = useState("");
  const [dataStatus, setDataStatus] = useState("");
  const [canNotify, setCanNotify] = useState(true);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    chrome.permissions.contains({ permissions: ["notifications"] }).then(setCanNotify);
  }, []);

  const listKey = settings.trackMode === "only" ? "only" : "ignored";
  const list = settings[listKey];

  const addSite = (event: React.FormEvent) => {
    event.preventDefault();
    const host = hostFromInput(site);
    if (!host) return setSiteError("Enter a website, like reddit.com.");
    setSiteError("");
    setSite("");
    if (!list.includes(host)) onSend({ type: "updateSettings", changes: { [listKey]: [...list, host] } });
  };

  const askToNotify = () => {
    chrome.permissions.request({ permissions: ["notifications"] }).then(setCanNotify);
  };

  const setReminder = (reminderMin: number) => {
    // Chrome's permission prompt can close the popup, so save the choice first.
    onSend({ type: "updateSettings", changes: { reminderMin } });
    if (reminderMin > 0 && !canNotify) askToNotify();
  };

  const pauseUntil = (pausedUntil: number) => onSend({ type: "updateSettings", changes: { pausedUntil } });

  const today = dateKey(now);

  const exportBackup = async () => {
    const local = await chrome.storage.local.get(null);
    const backup = buildBackup(local, local.screentime_machine_id);
    download(`screentime-backup-${today}.json`, "application/json", JSON.stringify(backup));
  };

  const chooseImport = async () => {
    // A file picker closes the popup, so importing happens in a full tab.
    if (await chrome.tabs.getCurrent()) fileInput.current?.click();
    else chrome.tabs.create({ url: chrome.runtime.getURL("index.html#settings") });
  };

  const importFile = async (file: File) => {
    try {
      const { days } = await importBackup(JSON.parse(await file.text()));
      setDataStatus(`Imported ${days} ${days === 1 ? "day" : "days"} of history.`);
      onImported();
    } catch (error) {
      setDataStatus(error instanceof SyntaxError
        ? "This isn't a ScreenTime backup file."
        : (error as Error).message);
    }
  };

  return (
    <div className="px-6 pb-6">
      <Section title="Difficulty" note="How hard it is to open a blocked website for a few minutes.">
        <div role="radiogroup" aria-label="Difficulty" className="space-y-1.5">
          {DIFFICULTIES.map(([level, name, note]) => (
            <button
              key={level}
              role="radio"
              aria-checked={settings.difficulty === level}
              onClick={() => onSend({ type: "setVisitRule", rule: "difficulty", value: level })}
              className={`block w-full rounded-lg px-3 py-2 text-left text-[13px] ${settings.difficulty === level
                ? "bg-control ring-1 ring-inset ring-accent"
                : "hover:bg-control"}`}
            >
              <span className="font-medium text-ink">{name}</span>
              <span className="mt-0.5 block leading-snug text-muted">{note}</span>
            </button>
          ))}
        </div>
        <PendingChange change={settings.pendingVisitRules.difficulty} options={DIFFICULTY_NAMES} now={now} />
        <div className="mt-4 space-y-2">
          {settings.difficulty !== STRICT && (
            <>
              <Select
                label="Open it for"
                value={settings.visitMin}
                options={VISIT_LENGTHS}
                onChange={(value) => onSend({ type: "setVisitRule", rule: "visitMin", value })}
              />
              <PendingChange change={settings.pendingVisitRules.visitMin} options={VISIT_LENGTHS} now={now} />
              <Select
                label="Visits a day for each website"
                value={settings.visitsPerDay}
                options={VISIT_LIMITS}
                onChange={(value) => onSend({ type: "setVisitRule", rule: "visitsPerDay", value })}
              />
              <PendingChange change={settings.pendingVisitRules.visitsPerDay} options={VISIT_LIMITS} now={now} />
            </>
          )}
          <Select
            label="Wait before removing a block"
            value={settings.unblockDelayMin}
            options={DELAYS}
            onChange={(minutes) => onSend({ type: "setDelay", minutes })}
          />
          <PendingChange change={settings.pendingDelay} options={DELAYS} now={now} />
        </div>
        {settings.unblockDelayMin > 0 && (
          <p className="mt-3 text-[13px] leading-snug text-muted">Making any of this easier takes the same wait.</p>
        )}
      </Section>

      <Section
        title="Daily limits"
        note="A website is blocked for the rest of the day once you reach its limit. Set one from the arrow next to a website."
      >
        <div className="space-y-2">
          {Object.entries(settings.limits).map(([host, minutes]) => (
            <div key={host}>
              <Select
                label={host}
                value={minutes}
                options={LIMITS}
                onChange={(value) => onSend({ type: "setLimit", host, minutes: value })}
              />
              <PendingChange change={settings.pendingLimits[host]} options={LIMITS} now={now} />
            </div>
          ))}
          {Object.keys(settings.limits).length === 0 && <p className="text-[13px] text-muted">No limits yet.</p>}
        </div>
      </Section>

      <Section title="Lock blocks" note="No unblocking and no quick visits until the time is up.">
        <Lock until={settings.lockUntil} now={now} onLock={(until) => onSend({ type: "lock", until })} />
      </Section>

      <Section title="Break reminders">
        <Select
          label="Remind me after browsing for"
          value={settings.reminderMin}
          options={REMINDERS}
          onChange={setReminder}
        />
        {settings.reminderMin > 0 && !canNotify && (
          <p className="mt-2 text-[13px] text-muted">
            Chrome needs your permission to show reminders.{" "}
            <button className="font-medium text-link hover:underline" onClick={askToNotify}>Allow</button>
          </p>
        )}
      </Section>

      <Section title="Pause tracking" note="Blocks stay on, and websites with a daily limit still count.">
        {settings.pausedUntil > now ? (
          <div className="flex items-center justify-between text-[13px] text-ink">
            {settings.pausedUntil === FOREVER ? "Paused" : `Paused until ${formatClock(settings.pausedUntil)}`}
            <button className={button} onClick={() => pauseUntil(0)}>Resume</button>
          </div>
        ) : (
          <div className="flex gap-2">
            <button className={button} onClick={() => pauseUntil(now + 3600_000)}>1 hour</button>
            <button className={button} onClick={() => pauseUntil(new Date(now).setHours(24, 0, 0, 0))}>Rest of today</button>
            <button className={button} onClick={() => pauseUntil(FOREVER)}>Until I resume</button>
          </div>
        )}
      </Section>

      <Section title="Tracked websites">
        <div className="flex rounded-lg bg-control p-0.5 text-[13px]">
          {([["all", "All except"], ["only", "Only these"]] as const).map(([mode, text]) => (
            <button
              key={mode}
              aria-pressed={settings.trackMode === mode}
              onClick={() => onSend({ type: "updateSettings", changes: { trackMode: mode } })}
              className={`flex-1 rounded-md py-1 ${
                settings.trackMode === mode ? "bg-raised font-medium text-ink shadow-sm" : "text-muted hover:text-ink"
              }`}
            >
              {text}
            </button>
          ))}
        </div>
        <form onSubmit={addSite} className="mt-2 flex gap-2">
          <input
            value={site}
            onChange={(e) => setSite(e.target.value)}
            placeholder="reddit.com"
            aria-label={settings.trackMode === "only" ? "Website to track" : "Website to leave out"}
            className="min-w-0 flex-1 rounded-lg bg-control px-3 py-1.5 text-[13px] text-ink placeholder:text-muted"
          />
          <button className={button}>Add</button>
        </form>
        {siteError && <p className="mt-2 text-[13px] text-danger-text">{siteError}</p>}
        {settings.trackMode === "only" && list.length === 0 && (
          <p className="mt-2 text-[13px] text-muted">Nothing is tracked until you add a website.</p>
        )}
        <ul className="mt-2">
          {list.map((host) => (
            <li key={host} className="flex items-center justify-between py-1 text-[13px] text-ink">
              <span className="truncate">{host}</span>
              <button
                aria-label={`Remove ${host}`}
                className="text-muted hover:text-ink"
                onClick={() => onSend({
                  type: "updateSettings", changes: { [listKey]: list.filter((item) => item !== host) },
                })}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Your data">
        <div className="flex gap-2">
          <button className={button} onClick={() => download(`screentime-${today}.csv`, "text/csv", buildCsv(history))}>
            Export CSV
          </button>
          <button className={button} onClick={exportBackup}>Save backup</button>
          <button className={button} onClick={chooseImport}>Restore backup</button>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) importFile(file);
          }}
        />
        {dataStatus && <p role="status" className="mt-2 text-[13px] text-muted">{dataStatus}</p>}
      </Section>
    </div>
  );
}
