import { useMemo } from "react";

const MONTH = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric" });

/* Every play of the player on that keymode, with the flagged ones in red above
   the rest. Drawn in percentages, so dots and text keep their size at any width. */
export function HistoryChart({
  history,
  flagged,
  level,
  format,
}: {
  history: Array<[number, number]>;
  flagged: Array<{ key: string; at: number; value: number }>;
  level: number;
  format: (value: number) => number;
}) {
  const { points, marks, ticks, from, to, bottom, span } = useMemo(() => {
    const times = [...history.map(([at]) => at), ...flagged.map((play) => play.at)];
    const start = Math.min(...times);
    const end = Math.max(...times);
    const top = Math.max(level, ...flagged.map((play) => play.value), ...history.map(([, value]) => value));
    const values = history.map(([, value]) => value).sort((a, b) => a - b);
    // The few lowest plays would flatten everything else.
    const low = Math.min(level, values[Math.floor(values.length * 0.05)] ?? level);
    const pad = Math.max(0.4, (top - low) * 0.08);
    const floor = low - pad;
    const height = top + pad - floor;
    const x = (at: number) => (end > start ? ((at - start) / (end - start)) * 100 : 50);
    const y = (value: number) => (1 - (value - floor) / height) * 100;
    const step = [1, 2, 5, 10, 20].find((size) => height / size <= 5) ?? 50;
    const lines: Array<{ label: number; y: number }> = [];
    for (let shown = Math.ceil(format(floor) / step) * step; shown <= format(floor + height); shown += step) {
      lines.push({ label: shown, y: y(shown - (format(0) - 0)) });
    }
    return {
      points: history.filter(([, value]) => value >= floor).map(([at, value]) => [x(at), y(value)] as const),
      marks: flagged.map((play) => ({ key: play.key, x: x(play.at), y: y(play.value) })),
      ticks: lines, from: start, to: end, bottom: y(level), span: end - start,
    };
  }, [history, flagged, level, format]);

  if (points.length + marks.length === 0) return null;
  return (
    <div className="pl-8 pr-2">
      <div className="relative h-[180px] sm:h-[230px]">
        {ticks.map((tick) => (
          <div key={tick.label} className="absolute -left-8 right-0 flex -translate-y-1/2 items-center" style={{ top: `${tick.y}%` }}>
            <span className="w-8 text-[12px] leading-none tabular-nums text-osu-f1">{tick.label}</span>
            <span className="flex-1 border-t border-white/[0.07]" />
          </div>
        ))}
        <span className="absolute inset-x-0 border-t border-dashed border-osu-l2/60" style={{ top: `${bottom}%` }} />
        <svg className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
          {points.map(([x, y], index) => <circle key={index} cx={`${x}%`} cy={`${y}%`} r={2.6} className="fill-osu-l1/50" />)}
          {marks.map((mark) => <circle key={mark.key} cx={`${mark.x}%`} cy={`${mark.y}%`} r={5.5} fill="#ff4553" />)}
        </svg>
      </div>
      {span > 0 ? (
        <div className="mt-2 flex justify-between text-[12px] text-osu-f1">
          <span>{MONTH.format(from)}</span>
          <span>{MONTH.format(to)}</span>
        </div>
      ) : null}
    </div>
  );
}
