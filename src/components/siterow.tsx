import { useEffect, useState } from "react";
import { findIcon } from "../../public/icon.js";
import { formatClock, formatCountdown, formatDuration, Settings } from "../lib/client";

type Props = {
  host: string;
  seconds: number;
  share: number; // 0..1 of the busiest site
  blocked: boolean;
  settings: Settings;
  now: number;
  onBlock: () => void;
  onRequestUnblock: () => void;
  onCancelUnblock: () => void;
  onConfirmUnblock: () => void;
};

export default function SiteRow(props: Props) {
  const { host, seconds, share, blocked, settings, now } = props;
  const [icon, setIcon] = useState<string>();
  const locked = blocked && settings.lockUntil > now;
  const readyAt = blocked ? settings.pending[host] : undefined;
  const ready = readyAt !== undefined && now >= readyAt;

  useEffect(() => {
    let current = true;
    findIcon(host, 32).then((url) => current && setIcon(url), () => {});
    return () => { current = false; };
  }, [host]);

  return (
    <li className="py-2.5">
      <div className="flex items-center gap-3">
        <img src={icon} width={20} height={20} alt="" className="h-5 w-5 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <span className="truncate text-sm text-ink" title={host}>{host}</span>
            <span className="shrink-0 text-sm tabular-nums text-muted">{formatDuration(seconds)}</span>
          </div>
          <div className="mt-1.5 h-1 rounded-full bg-track">
            <div className="h-1 rounded-full bg-accent" style={{ width: `${share * 100}%` }} />
          </div>
        </div>
        <button
          role="switch"
          aria-checked={blocked}
          aria-label={`Block ${host}`}
          title={locked ? `Locked until ${formatClock(settings.lockUntil)}` : undefined}
          disabled={locked || readyAt !== undefined}
          onClick={blocked ? props.onRequestUnblock : props.onBlock}
          className={`relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors disabled:opacity-50 ${
            blocked ? "bg-danger" : "bg-switch"
          }`}
        >
          <span
            className={`absolute left-0.5 top-0.5 h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-transform ${
              blocked ? "translate-x-4" : ""
            }`}
          />
        </button>
      </div>

      {readyAt !== undefined && (
        <div className="mt-2 flex items-center justify-between gap-3 pl-8 text-[13px]">
          <span className="tabular-nums text-muted">
            {ready ? "Still want to unblock it?" : `You can unblock in ${formatCountdown(readyAt - now)}`}
          </span>
          <span className="flex gap-3">
            {ready && (
              <button className="text-muted hover:text-ink" onClick={props.onConfirmUnblock}>
                Unblock
              </button>
            )}
            <button className="font-medium text-link hover:underline" onClick={props.onCancelUnblock}>
              Keep blocked
            </button>
          </span>
        </div>
      )}
    </li>
  );
}
