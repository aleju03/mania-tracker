import { memo, useEffect, useLayoutEffect, useRef } from "react";
import { useLingui } from "@lingui/react/macro";

import type { ChangelogUpdate } from "#/data/changelog";
import { changelogKind, type ChangelogKind } from "#/lib/changelog";

/** New things first, fixes last. */
export const KINDS: ChangelogKind[] = ["new", "change", "fix"];

export const KIND_FILL: Record<ChangelogKind, string> = {
  new: "bg-osu-pink",
  change: "bg-osu-blue",
  fix: "bg-osu-green-light",
};

export const KIND_TEXT: Record<ChangelogKind, string> = {
  new: "text-osu-pink",
  change: "text-osu-blue",
  fix: "text-osu-green-light",
};

/** How many lines of each kind, an update's extra lines included, so one big release reads as big as it is. */
export function kindCounts(updates: ChangelogUpdate[]): number[] {
  return KINDS.map((kind) => updates.reduce((sum, update) => sum + (changelogKind(update) === kind ? 1 + (update.more?.length ?? 0) : 0), 0));
}

export const total = (counts: number[]) => counts.reduce((sum, count) => sum + count, 0);

export interface GraphBar {
  id: string;
  counts: number[];
  /** Said by screen readers, and over the bar on hover. */
  label: string;
  /** The month or version printed under the first bar of its group. */
  group?: string;
}

const TALLEST = 48;

/** One bar per release, oldest on the left: its height is how much shipped, its colors are the kinds. */
export const ChangelogGraph = memo(function ChangelogGraph({ bars, current, reachable, onPick, className = "" }: {
  bars: GraphBar[];
  current: string | undefined;
  /** The releases the search leaves, or null when nothing is searched. */
  reachable: ReadonlySet<string> | null;
  onPick: (id: string) => void;
  className?: string;
}) {
  const { t } = useLingui();
  const strip = useRef<HTMLDivElement>(null);
  const biggest = Math.max(1, ...bars.map((bar) => total(bar.counts)));

  // The newest bar is at the right edge, which a narrow strip has scrolled out of view.
  useLayoutEffect(() => {
    if (strip.current) strip.current.scrollLeft = strip.current.scrollWidth;
  }, [bars]);

  useEffect(() => {
    const list = strip.current;
    const bar = current === undefined ? null : list?.querySelector<HTMLElement>(`[data-bar="${current}"]`);
    if (!list || !bar) return;
    const box = list.getBoundingClientRect();
    const at = bar.getBoundingClientRect();
    if (at.left < box.left + 24) list.scrollLeft += at.left - box.left - 24;
    else if (at.right > box.right - 24) list.scrollLeft += at.right - box.right + 24;
  }, [current, bars]);

  return (
    <div ref={strip} className={`overflow-x-auto overflow-y-hidden scrollbar-hide ${className}`}>
      {/* The height is held with no bars too, so nothing below moves once Hashi's load. */}
      <div className="flex h-[94px] w-max min-w-full" role="group" aria-label={t`Releases`}>
        {bars.map((bar, index) => {
          const active = bar.id === current;
          const available = !reachable || reachable.has(bar.id);
          const count = total(bar.counts);
          const nearEnd = index > bars.length - 4;
          return (
            <button
              key={bar.id}
              type="button"
              data-bar={bar.id}
              aria-current={active ? "true" : undefined}
              aria-label={`${bar.label}, ${count}`}
              disabled={!available}
              onClick={() => onPick(bar.id)}
              // The gap between bars belongs to the buttons, so there is no dead space to miss into.
              className="group relative flex h-full min-w-[10px] max-w-[26px] flex-1 cursor-pointer flex-col justify-end px-[1.5px] pb-[22px] disabled:cursor-default"
            >
              <span
                className={`flex w-full flex-col-reverse overflow-hidden rounded-[2px] transition-opacity ${active ? "opacity-100" : available ? "opacity-70 group-hover:opacity-100" : "opacity-10"}`}
                // Not linear: one huge release would flatten the rest.
                style={{ height: Math.round(6 + Math.pow(count / biggest, 0.6) * (TALLEST - 6)) }}
              >
                {KINDS.map((kind, kindIndex) => (bar.counts[kindIndex] > 0 ? <span key={kind} className={KIND_FILL[kind]} style={{ flexGrow: bar.counts[kindIndex] }} /> : null))}
              </span>
              <span aria-hidden="true" className={`mt-1 h-0.5 w-full shrink-0 rounded-full ${active ? "bg-white" : "bg-transparent"}`} />
              {bar.group ? (
                <span aria-hidden="true" className={`absolute bottom-1 whitespace-nowrap text-[11px] leading-none text-osu-f1 ${nearEnd ? "right-[1.5px]" : "left-[1.5px]"}`}>{bar.group}</span>
              ) : null}
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute top-0 z-10 hidden whitespace-nowrap rounded bg-osu-b6 px-1.5 py-0.5 text-[11px] font-semibold text-white group-hover:block ${index < 3 ? "left-0" : nearEnd ? "right-0" : "left-1/2 -translate-x-1/2"}`}
              >
                {bar.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
});
