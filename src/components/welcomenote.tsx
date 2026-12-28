import { hasRules } from "../../public/core.js";
import { Guard, Message } from "../lib/client";
import { openTour, primary } from "./controls";

/** For people who were here before the welcome page, or closed it. Shown until answered. */
export default function WelcomeNote({ guard, onSend }: { guard: Guard; onSend: (message: Message) => void }) {
  if (guard.settings.welcomed) return null;
  const done = () => onSend({ type: "updateSettings", changes: { welcomed: true } });
  const isSetUp = hasRules(guard);
  return (
    <section aria-label={isSetUp ? "What's new" : "Get started"} className="mb-4 rounded-2xl bg-card p-4">
      <h2 className="text-sm font-semibold text-ink">
        {isSetUp ? "Blocking is simpler now" : "Which websites eat your time?"}
      </h2>
      <p className="mt-1 text-[13px] leading-snug text-muted">
        {isSetUp
          ? "Each website has one menu: a daily limit, or blocked. Need something? Open it for 2 minutes, 3 times a day."
          : "Pick them once, and they close when you've had enough for the day."}
      </p>
      <div className="mt-3 flex gap-2">
        {isSetUp ? (
          <>
            <button className={primary} onClick={openTour}>Show me</button>
            <button className="px-2 text-[13px] text-muted hover:text-ink" onClick={done}>Got it</button>
          </>
        ) : (
          <>
            <button className={primary} onClick={openTour}>
              Get started
            </button>
            <button className="px-2 text-[13px] text-muted hover:text-ink" onClick={done}>Not now</button>
          </>
        )}
      </div>
    </section>
  );
}
