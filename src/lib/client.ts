import { buildHistory, HEARTBEAT_MS } from "../../public/core.js";

export { formatCountdown, formatDuration } from "../../public/core.js";

export type Day = Record<string, number>;
export type History = Record<string, Day>;

export type Settings = {
  trackMode: "all" | "only";
  ignored: string[];
  only: string[];
  reminderMin: number;
  unblockDelayMin: number;
  pendingDelay: { value: number; at: number } | null;
  lockUntil: number;
  pending: Record<string, number>;
};

export type Guard = { blocked: Record<string, boolean>; settings: Settings };

export type Message =
  | { type: "getState" }
  | { type: "block" | "requestUnblock" | "cancelUnblock" | "confirmUnblock"; host: string }
  | { type: "setDelay"; minutes: number }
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
