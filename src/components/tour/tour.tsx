import { ReactNode, useEffect, useState } from "react";
import { settleSettings } from "../../../public/core.js";
import { Guard, Message } from "../../lib/client";
import { primary } from "../controls";
import { applyDemo, demoGuard, PHOTOS, VIDEO } from "./demo";
import FakeBrowser from "./fakebrowser";
import FakePopup, { Hint } from "./fakepopup";

type Task = [text: string, isDone: boolean];

/** The features one by one, each tried out on a fake ScreenTime. */
export default function Tour({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0);
  const steps = [LookStep, RuleStep, VisitStep, LockStep];
  const Step = steps[step];
  return (
    <Step
      key={step}
      nav={(isDone) => (
        <div className="mt-8 flex items-center gap-4">
          <button
            className={isDone ? `${primary} px-6 py-3 text-[15px]` : "rounded-lg bg-card px-6 py-3 text-[15px] font-medium text-ink hover:bg-control-hover"}
            onClick={() => (step === steps.length - 1 ? onDone() : setStep(step + 1))}
          >
            Next
          </button>
          {step > 0 && <button className="py-2 text-[15px] text-muted hover:text-ink" onClick={() => setStep(step - 1)}>Back</button>}
          <span className="ml-auto flex gap-1.5" role="img" aria-label={`Step ${step + 1} of ${steps.length}`}>
            {steps.map((_, i) => <span key={i} className={`h-2 rounded-full ${i === step ? "w-5 bg-accent" : "w-2 bg-track"}`} />)}
          </span>
        </div>
      )}
    />
  );
}

type StepProps = { nav: (isDone: boolean) => ReactNode };

function Layout({ title, text, tasks, note, nav, children }: StepProps & {
  title: string;
  text: string;
  tasks: Task[];
  note?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid w-full items-center gap-10 lg:grid-cols-[380px_540px] lg:gap-16">
      <div>
        <h1 className="text-[32px] font-semibold leading-tight [text-wrap:balance] tracking-tight text-ink">{title}</h1>
        <p className="mt-3 text-base leading-relaxed text-muted">{text}</p>
        <ul className="mt-6 space-y-2.5" aria-label="Try it">
          {tasks.map(([task, isDone]) => (
            <li key={task} className="flex items-center gap-3 rounded-xl bg-card px-4 py-3 text-[15px] font-medium text-ink">
              <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${isDone ? "bg-accent text-white" : "border-2 border-switch"}`}>
                {isDone && (
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5"
                    strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="Done"><path d="M5 13l4 4L19 7" /></svg>
                )}
              </span>
              {task}
            </li>
          ))}
        </ul>
        {note && <p className="mt-4 text-sm leading-relaxed text-muted">{note}</p>}
        {nav(tasks.every(([, isDone]) => isDone))}
      </div>
      <div className="flex justify-center">{children}</div>
    </div>
  );
}

/** A fake ScreenTime that keeps its own rules and clock. */
function useDemo(initial: () => Guard) {
  const [now, setNow] = useState(() => Date.now());
  const [stored, setGuard] = useState(initial);
  const [error, setError] = useState("");
  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(clock);
  }, []);
  const guard = { ...stored, settings: settleSettings(stored.settings, now) as Guard["settings"] };
  const onSend = (message: Message) => {
    const time = Date.now();
    setNow(time);
    try {
      setGuard(applyDemo(guard, message, time));
      setError("");
    } catch (e) {
      setError((e as Error).message); // refused, like while locked in
    }
  };
  return { now, guard, error, onSend };
}

function LookStep({ nav }: StepProps) {
  const demo = useDemo(demoGuard);
  const [hasLooked, setHasLooked] = useState(false);
  return (
    <Layout
      nav={nav}
      title="See where your time goes"
      text="This is ScreenTime with made-up numbers. Click around, nothing here is real."
      tasks={[["Click another day in the chart", hasLooked]]}
    >
      <FakePopup {...demo} hint={hasLooked ? null : "day"} onSelectDay={() => setHasLooked(true)} />
    </Layout>
  );
}

function RuleStep({ nav }: StepProps) {
  const demo = useDemo(demoGuard);
  const { blocked, settings } = demo.guard;
  const hasLimit = !!settings.limits[VIDEO];
  const hasBlock = !!blocked[PHOTOS];
  const hint: Hint = !hasLimit ? VIDEO : !hasBlock ? PHOTOS : null;
  return (
    <Layout
      nav={nav}
      title="Decide how much is okay"
      text="Every website has one menu. Give it a time limit for each day, or block it completely."
      tasks={[[`Give ${VIDEO} 30 min a day`, hasLimit], [`Block ${PHOTOS}`, hasBlock]]}
      note="Stricter counts right away. Going easier takes 5 minutes, so it's a decision and not an urge."
    >
      <FakePopup {...demo} hint={hint} />
    </Layout>
  );
}

function VisitStep({ nav }: StepProps) {
  const [hasOpened, setHasOpened] = useState(false);
  return (
    <Layout
      nav={nav}
      title="Time's up? You can still peek"
      text="The website closes when your time is used up. If you need one thing, like a post or a message, open it for 2 minutes, up to 3 times a day."
      tasks={[["Open it for 2 minutes", hasOpened]]}
      note="There's a short pause first, 10 seconds in real life. The icon at the top counts down."
    >
      <FakeBrowser onOpened={() => setHasOpened(true)} />
    </Layout>
  );
}

function LockStep({ nav }: StepProps) {
  const demo = useDemo(() => demoGuard({ [VIDEO]: 30, [PHOTOS]: "block" }));
  const isLocked = demo.guard.settings.lockUntil > demo.now;
  return (
    <Layout
      nav={nav}
      title="Need to focus? Lock in"
      text="Pick how long. Until the time is up, ScreenTime won't budge: no 2 minute visits, no unblocking, no raising limits, no undo."
      tasks={[["Lock in for 1 hour", isLocked]]}
      note={isLocked ? `Now try to raise the limit for ${VIDEO}.` : "Good for studying, deadlines, or getting to bed."}
    >
      <FakePopup {...demo} hint={isLocked ? null : "lock"} />
    </Layout>
  );
}
