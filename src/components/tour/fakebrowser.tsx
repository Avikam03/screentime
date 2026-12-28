import { useEffect, useState } from "react";
import { PAUSE_SECONDS, VISIT_MIN, VISITS_PER_DAY } from "../../../public/core.js";
import { formatCountdown } from "../../lib/client";
import { VIDEO } from "./demo";

type Stage = "closed" | "pause" | "ready" | "open" | "over";

const VISIT_SECONDS = VISIT_MIN * 60;
const wide = "w-full rounded-[10px] px-5 py-3 text-[15px] font-medium";
const quiet = `${wide} mt-2.5 bg-control text-ink hover:bg-control-hover disabled:text-muted`;

/** A browser window with the page people see once their time is up. Time runs faster in here. */
export default function FakeBrowser({ onOpened }: { onOpened: () => void }) {
  const [stage, setStage] = useState<Stage>("closed");
  const [left, setLeft] = useState(0);
  const [wantsToClose, setWantsToClose] = useState(false);

  useEffect(() => {
    if (stage !== "pause" && stage !== "open") return;
    // The pause runs 3 times as fast, the 2 minutes 20 times.
    const [ms, step] = stage === "pause" ? [330, 1] : [200, 4];
    const timer = setInterval(() => setLeft((value) => Math.max(0, value - step)), ms);
    return () => clearInterval(timer);
  }, [stage]);

  useEffect(() => {
    if (left > 0) return;
    if (stage === "pause") setStage("ready");
    if (stage === "open") setStage("over");
  }, [stage, left]);

  const start = () => { setWantsToClose(false); setLeft(PAUSE_SECONDS); setStage("pause"); };
  const open = () => { setLeft(VISIT_SECONDS); setStage("open"); onOpened(); };
  const isOpen = stage === "open";
  const isPausing = stage === "pause" || stage === "ready";
  const close = <button className={`${wide} mt-5 bg-accent text-white`} onClick={() => setWantsToClose(true)}>Close tab</button>;

  return (
    <section aria-label="A browser window, not a real one" className="w-full max-w-[540px] overflow-hidden rounded-[20px] border border-line bg-page shadow-2xl shadow-black/10">
      <div className="flex items-center gap-3 border-b border-line bg-card px-4 py-2.5">
        <span className="flex gap-1.5" aria-hidden="true">
          {[0, 1, 2].map((i) => <span key={i} className="h-2.5 w-2.5 rounded-full bg-track" />)}
        </span>
        <span className="flex-1 rounded-full bg-control px-4 py-1 text-[13px] text-muted">{VIDEO}</span>
        <span className="relative">
          <img src="/icons/icon48.png" width={22} height={22} alt="" />
          {isOpen && (
            <span className="absolute -bottom-1.5 -right-2 rounded bg-danger px-1 text-[10px] font-semibold leading-[14px] text-white">
              {Math.ceil(left / 60)}m
            </span>
          )}
        </span>
      </div>
      <div className="flex h-[420px] items-center justify-center p-6">
        {isOpen ? (
          <div className="w-full">
            <div className="flex h-52 items-center justify-center rounded-2xl bg-control-hover text-muted">
              <svg width="48" height="48" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
            </div>
            <div className="mt-4 h-3 w-3/4 rounded-full bg-track" />
            <div className="mt-2.5 h-3 w-1/2 rounded-full bg-track" />
            <p role="timer" className="mt-6 text-center text-sm font-medium tabular-nums text-ink">
              Closes by itself in {formatCountdown(left * 1000)}
            </p>
          </div>
        ) : (
          <div className="flex w-full max-w-[380px] flex-col items-center rounded-3xl bg-card px-8 py-8 text-center">
            <h3 className="text-xl font-semibold tracking-tight text-ink">That&apos;s it for {VIDEO} today</h3>
            <p className="mt-2 text-sm text-muted">
              {isPausing ? "What do you need there? You'll have 2 minutes, then it closes again."
                : stage === "over" ? "Your 2 minutes are up." : "30m used, opens again tomorrow."}
            </p>
            {close}
            {isPausing ? (
              <button className={`${quiet} ${stage === "ready" ? "hint" : ""}`} disabled={stage === "pause"} onClick={open}>
                {stage === "pause" ? `Open in ${left}` : "Open for 2 minutes"}
              </button>
            ) : (
              <button className={`${quiet} ${stage === "closed" ? "hint" : ""}`} onClick={start}>
                Open for 2 minutes
                <span className="ml-1.5 font-normal text-muted">{stage === "over" ? VISITS_PER_DAY - 1 : VISITS_PER_DAY} left today</span>
              </button>
            )}
            {wantsToClose && <p role="status" className="mt-3 text-[13px] text-muted">The best choice most of the time. This tab stays for the tour.</p>}
          </div>
        )}
      </div>
    </section>
  );
}
