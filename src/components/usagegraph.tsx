import { formatDate, formatDuration } from "../lib/client";

type Props = {
  dates: string[];
  totals: number[];
  today: string;
  selected: string | null; // null while the whole week or month is shown
  onSelect: (date: string) => void;
};

const HEIGHT = 104;

/** A round top value so the axis reads 30m, 2h, 6h rather than 5.6h. */
function niceMax(seconds: number) {
  const steps = [10, 20, 30, 60, 120, 240, 360, 480, 720, 960, 1440].map((m) => m * 60);
  return steps.find((step) => step >= seconds) ?? Math.ceil(seconds / 7200) * 7200;
}

export default function UsageGraph({ dates, totals, today, selected, onSelect }: Props) {
  const max = niceMax(Math.max(...totals));
  const isMonth = dates.length > 7;
  const axis = (seconds: number) =>
    seconds % 3600 === 0 ? `${seconds / 3600}h` : `${seconds / 60}m`;

  return (
    <div className="relative pr-9">
      {[1, 0.5, 0].map((part) => (
        <div
          key={part}
          className="absolute left-0 right-0 flex items-center"
          style={{ top: HEIGHT * (1 - part), transform: "translateY(-50%)" }}
        >
          <div className="h-px flex-1 bg-line" />
          <span className="w-9 pl-2 text-[11px] leading-none text-muted">
            {part === 0 ? "0" : axis(max * part)}
          </span>
        </div>
      ))}
      <div className={`relative flex px-1 ${isMonth ? "gap-0.5" : "gap-2"}`}>
        {dates.map((date, i) => {
          const future = date > today;
          const active = selected === null || selected === date;
          return (
            <button
              key={date}
              disabled={future}
              onClick={() => onSelect(date)}
              aria-pressed={selected === date}
              aria-label={`${formatDate(date, { weekday: "long", month: "long", day: "numeric" })}: ${formatDuration(totals[i])}`}
              title={future ? undefined : formatDuration(totals[i])}
              className="group min-w-0 flex-1 rounded-md disabled:cursor-default"
            >
              <div className="flex items-end justify-center" style={{ height: HEIGHT }}>
                <div
                  className={`w-full max-w-[34px] rounded-t-md transition-colors ${
                    active ? "bg-accent" : "bg-bar group-hover:bg-bar-hover"
                  }`}
                  style={{ height: totals[i] > 0 ? Math.max(2, (totals[i] / max) * HEIGHT) : 0 }}
                />
              </div>
              <div
                className={`h-[22px] whitespace-nowrap pt-1.5 text-[11px] ${isMonth ? "flex justify-center" : ""} ${
                  selected === date ? "font-semibold text-ink" : "text-muted"
                } ${future ? "opacity-40" : ""}`}
              >
                {!isMonth ? formatDate(date, { weekday: "short" }) : i % 7 === 0 && <span>{i + 1}</span>}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
