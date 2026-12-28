import { confirmUnblock, dateKey, endVisit, lockBlocks, settleSettings, setRule, undoRule } from "../../../public/core.js";
import { Guard, History, Message, Rule } from "../../lib/client";

// The tour runs the real rules on made-up data. Nothing in here is saved or sent anywhere.

export const VIDEO = "youtube.com";
export const PHOTOS = "instagram.com";
const MINUTES: Record<string, number[]> = { // the last 7 days, today last
  [PHOTOS]: [48, 71, 35, 62, 90, 55, 52],
  [VIDEO]: [95, 40, 120, 66, 85, 150, 24],
  "wikipedia.org": [12, 25, 8, 30, 16, 5, 18],
};

export function demoHistory(now: number): History {
  const today = new Date(now);
  return Object.fromEntries(Array.from({ length: 7 }, (_, i) => [
    dateKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6 + i)),
    Object.fromEntries(Object.entries(MINUTES).map(([host, minutes]) => [host, minutes[i] * 60])),
  ]));
}

export function demoGuard(rules: Record<string, Rule> = {}): Guard {
  const blocked: Guard["blocked"] = {};
  const limits: Record<string, number> = {};
  for (const [host, rule] of Object.entries(rules)) {
    if (rule === "block") blocked[host] = true;
    else limits[host] = rule;
  }
  return { blocked, attempts: {}, settings: settleSettings({ limits }, 0) as Guard["settings"] };
}

/** What the worker would do with a message from the popup. Throws if it would refuse. */
export function applyDemo(guard: Guard, message: Message, now: number): Guard {
  const apply = () => {
    switch (message.type) {
      case "setRule": return setRule(guard, message.host, message.rule, now);
      case "undoRule": return undoRule(guard, now);
      case "confirmUnblock": return confirmUnblock(guard, message.host, now);
      case "endVisit": return endVisit(guard, message.host);
      case "lock": return lockBlocks(guard, message.until, now);
      default: return guard;
    }
  };
  return apply() as Guard;
}
