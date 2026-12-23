import { buildHistory, HEARTBEAT_MS } from "../../public/core.js";

export { formatCountdown, formatDuration, formatLimit } from "../../public/core.js";

export type Day = Record<string, number>;
export type History = Record<string, Day>;

export type VisitRule = "difficulty" | "visitMin" | "visitsPerDay";

export type Settings = {
  trackMode: "all" | "only";
  ignored: string[];
  only: string[];
  reminderMin: number;
  unblockDelayMin: number;
  pendingDelay: { value: number; at: number } | null;
  lockUntil: number;
  pending: Record<string, number>;
  difficulty: number;
  visitMin: number;
  visitsPerDay: number;
  pendingVisitRules: Partial<Record<VisitRule, { value: number; at: number }>>;
  limits: Record<string, number>;
  pendingLimits: Record<string, { value: number; at: number }>;
  pausedUntil: number;
  visits: Record<string, { date: string; used: number; until: number }>;
};

export type Guard = { blocked: Record<string, boolean>; settings: Settings };

export type Message =
  | { type: "getState" }
  | { type: "block" | "requestUnblock" | "cancelUnblock" | "confirmUnblock" | "endVisit"; host: string }
  | { type: "setDelay"; minutes: number }
  | { type: "setLimit"; host: string; minutes: number }
  | { type: "setVisitRule"; rule: VisitRule; value: number }
  | { type: "lock"; until: number }
  | { type: "updateSettings"; changes: Partial<Settings> };

async function request(message: object) {
  const response = await chrome.runtime.sendMessage(message);
  if (!response?.ok) throw new Error(response?.error || "Something went wrong.");
  return response.data;
}

export const send = (message: Message): Promise<Guard> => request(message);

export const importBackup = (backup: unknown): Promise<{ days: number }> =>
  request({ type: "import", backup });

export async function loadHistory(): Promise<History> {
  return buildHistory(await chrome.storage.local.get(null));
}

// The last date JavaScript can represent.
export const FOREVER = 8.64e15;

export const refreshMs = HEARTBEAT_MS;

export function formatClock(timestamp: number) {
  return new Date(timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function formatDate(key: string, options: Intl.DateTimeFormatOptions) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString([], options);
}

export function download(name: string, type: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
