import { useState } from "react";
import { formatClock, formatCountdown, Message, Schedule, Settings } from "../lib/client";
import { button, SiteList } from "./controls";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const NEW: Schedule = { hosts: [], days: [1, 2, 3, 4, 5], start: 9 * 60, end: 17 * 60 };

function describeDays(days: number[]) {
  const key = [...days].sort().join("");
  if (key === "0123456") return "Every day";
  if (key === "12345") return "Weekdays";
  if (key === "06") return "Weekends";
  return DAYS.filter((_, day) => days.includes(day)).map((day) => day.slice(0, 3)).join(", ");
}

const formatTime = (minutes: number) => formatClock(new Date(2000, 0, 1, 0, minutes).getTime());
const describeTimes = ({ start, end }: Schedule) =>
  start === end ? "24 hours" : `${formatTime(start)} – ${formatTime(end)}`;

const toField = (minutes: number) =>
  [Math.floor(minutes / 60), minutes % 60].map((part) => String(part).padStart(2, "0")).join(":");

function TimeField({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <label className="flex flex-1 items-center gap-2 text-[13px] text-ink">
      {label}
      <input
        type="time"
        required
        value={toField(value)}
        onChange={(e) => {
          const [hours, minutes] = e.target.value.split(":").map(Number);
          if (minutes !== undefined) onChange(hours * 60 + minutes);
        }}
        className="min-w-0 flex-1 rounded-lg bg-control px-2 py-1.5 text-[13px] text-ink"
      />
    </label>
  );
}

function Editor({ initial, isNew, onSave, onRemove, onClose }: {
  initial: Schedule;
  isNew: boolean;
  onSave: (schedule: Schedule) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState("");
  const change = (changes: Partial<Schedule>) => {
    setDraft((old) => ({ ...old, ...changes }));
    setError("");
  };

  const save = () => {
    if (draft.hosts.length === 0) return setError("Add at least one website.");
    if (draft.days.length === 0) return setError("Pick at least one day.");
    onSave(draft);
  };

  return (
    <div className="rounded-xl border border-line p-3">
      <SiteList label="Website to block" hosts={draft.hosts} onChange={(hosts) => change({ hosts })} />
      <div className="mt-3 flex justify-between">
        {DAYS.map((name, day) => {
          const on = draft.days.includes(day);
          return (
            <button
              key={name}
              aria-label={name}
              aria-pressed={on}
              onClick={() => change({ days: on ? draft.days.filter((d) => d !== day) : [...draft.days, day] })}
              className={`h-8 w-8 rounded-full text-[13px] ${on ? "bg-accent font-medium text-white" : "bg-control text-muted hover:text-ink"}`}
            >
              {name[0]}
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex gap-3">
        <TimeField label="From" value={draft.start} onChange={(start) => change({ start })} />
        <TimeField label="To" value={draft.end} onChange={(end) => change({ end })} />
      </div>
      {draft.end <= draft.start && (
        <p className="mt-2 text-[13px] text-muted">Ends at {formatTime(draft.end)} the next day.</p>
      )}
      {error && <p role="alert" className="mt-2 text-[13px] text-danger-text">{error}</p>}
      <div className="mt-4 flex gap-2">
        <button className="rounded-lg bg-accent px-4 py-1.5 text-[13px] font-medium text-white" onClick={save}>Save</button>
        <button className={button} onClick={onClose}>Cancel</button>
        {!isNew && <button className="ml-auto text-[13px] text-danger-text hover:underline" onClick={onRemove}>Remove</button>}
      </div>
    </div>
  );
}

export default function Schedules({ settings, now, onSend }: {
  settings: Settings;
  now: number;
  onSend: (message: Message) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState<string | null>(null); // a schedule's id
  const entries = Object.entries(settings.schedules);

  const send = async (id: string, schedule: Schedule | null) => {
    if (await onSend({ type: "setSchedule", id, schedule })) setEditing(null);
  };
  const editor = (id: string, initial: Schedule, isNew: boolean) => (
    <Editor
      key={id}
      initial={initial}
      isNew={isNew}
      onSave={(schedule) => send(id, schedule)}
      onRemove={() => send(id, null)}
      onClose={() => setEditing(null)}
    />
  );

  return (
    <div className="space-y-3">
      {entries.map(([id, schedule]) => {
        if (editing === id) return editor(id, schedule, false);
        const pending = settings.pendingSchedules[id];
        return (
          <div key={id}>
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 text-[13px]">
                <p className="truncate text-ink" title={schedule.hosts.join(", ")}>{schedule.hosts.join(", ")}</p>
                <p className="mt-0.5 text-muted">{describeDays(schedule.days)}, {describeTimes(schedule)}</p>
              </div>
              <button className={`${button} shrink-0`} aria-label={`Edit schedule for ${schedule.hosts.join(", ")}`} onClick={() => setEditing(id)}>
                Edit
              </button>
            </div>
            {pending && (
              <p className="mt-1.5 flex justify-between text-[13px] tabular-nums text-muted">
                {pending.value ? "Changes" : "Removed"} in {formatCountdown(pending.at - now)}
                <button className="font-medium text-link hover:underline" onClick={() => send(id, schedule)}>Keep as is</button>
              </p>
            )}
          </div>
        );
      })}
      {editing !== null && !settings.schedules[editing]
        ? editor(editing, NEW, true)
        : <button className={button} onClick={() => setEditing(crypto.randomUUID().slice(0, 8))}>Add a schedule</button>}
    </div>
  );
}
