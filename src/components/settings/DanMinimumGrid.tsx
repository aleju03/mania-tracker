import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useLingui } from "@lingui/react/macro";

import { setMyDanMinimum, type MyDanMinimum } from "../../lib/skill-privacy";

/* A drag or a held arrow key settles before it is saved: each save recomputes. */
const SAVE_DELAY_MS = 700;
/** Past this a press is a drag, under it a click to type. */
const DRAG_PX = 3;
/** In hundredths of a percent, so dragging and typing never meet a rounding error. */
const units = (accuracy: number) => Math.round(accuracy * 10_000);
const percent = (value: number) => `${(value / 100).toFixed(2)}%`;

/** The player's own minimum accuracy per dan, a keymode a row. Every number is
 *  its own slider: drag it sideways, or click it to type. */
export function DanMinimumGrid({ dans, onFailed }: {
  dans: MyDanMinimum[];
  onFailed: (failed: boolean) => void;
}) {
  const { t } = useLingui();
  const sides = [{ side: "rc" as const, label: t`Regular` }, { side: "ln" as const, label: t`LN` }];
  return (
    <div className="mt-1.5 grid grid-cols-[auto_1fr_1fr] items-center gap-x-2 gap-y-1.5">
      <span />
      {sides.map(({ side, label }) => <span key={side} className="text-center text-[11px] text-osu-f1">{label}</span>)}
      {[...new Set(dans.map((dan) => dan.keyCount))].map((keyCount) => (
        <Fragment key={keyCount}>
          <span className="pr-1 text-[12px] font-semibold text-osu-l1">{keyCount}K</span>
          {sides.map(({ side, label }) => {
            const dan = dans.find((entry) => entry.keyCount === keyCount && entry.side === side);
            return dan ? <DanMinimumCell key={side} dan={dan} name={`${keyCount}K ${label}`} onFailed={onFailed} /> : <span key={side} />;
          })}
        </Fragment>
      ))}
    </div>
  );
}

function DanMinimumCell({ dan, name, onFailed }: { dan: MyDanMinimum; name: string; onFailed: (failed: boolean) => void }) {
  const { t } = useLingui();
  const floor = units(dan.floor);
  const ceiling = units(dan.ceiling);
  const [value, setValue] = useState(() => units(dan.minAccuracy ?? dan.floor));
  /** What is being typed, null while the cell is a slider. */
  const [draft, setDraft] = useState<string | null>(null);
  const savedRef = useRef(value);
  const pendingRef = useRef<{ timer: number; value: number } | null>(null);
  const pressRef = useRef<{ x: number; value: number; dragged: boolean } | null>(null);
  const sliderRef = useRef<HTMLDivElement>(null);
  /** Typing ended from the keyboard, so the keyboard stays on the cell. */
  const refocusRef = useRef(false);

  const save = (next: number) => {
    pendingRef.current = null;
    if (next === savedRef.current) return;
    void setMyDanMinimum({ data: { keyCount: dan.keyCount, side: dan.side, minAccuracy: next <= floor ? null : next / 10_000 } })
      .catch(() => ({ ok: false }))
      .then((result) => {
        if (result.ok) {
          savedRef.current = next;
          return;
        }
        onFailed(true);
        // Back to what is stored, unless the number has moved on since.
        if (!pendingRef.current) setValue(savedRef.current);
      });
  };
  const saveRef = useRef(save);
  saveRef.current = save;
  // Closing settings right after a change still saves it.
  useEffect(() => () => {
    const pending = pendingRef.current;
    if (!pending) return;
    window.clearTimeout(pending.timer);
    saveRef.current(pending.value);
  }, []);
  useEffect(() => {
    if (draft != null || !refocusRef.current) return;
    refocusRef.current = false;
    sliderRef.current?.focus();
  }, [draft]);

  const change = (wanted: number) => {
    const next = Math.round(Math.min(ceiling, Math.max(floor, wanted)));
    if (next === value) return;
    setValue(next);
    onFailed(false);
    if (pendingRef.current) window.clearTimeout(pendingRef.current.timer);
    pendingRef.current = { value: next, timer: window.setTimeout(() => saveRef.current(next), SAVE_DELAY_MS) };
  };

  const own = value > floor;
  const type = () => setDraft(own ? percent(value) : "");
  const enter = () => {
    if (draft == null) return;
    setDraft(null);
    const text = draft.trim().replace("%", "").replace(",", ".");
    const number = Number(text);
    // 0.95 is a share, 95 a percentage.
    const typed = text === "" ? floor : number <= 1 ? number * 10_000 : number * 100;
    if (Number.isFinite(typed)) change(typed);
  };

  const label = t`Minimum accuracy for ${name}`;
  if (draft != null) {
    return (
      <input
        type="text"
        inputMode="decimal"
        maxLength={7}
        autoFocus
        value={draft}
        placeholder={percent(floor)}
        aria-label={label}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={enter}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          refocusRef.current = true;
          if (event.key === "Enter") enter();
          else setDraft(null);
        }}
        className="h-7 w-full min-w-0 rounded-md bg-osu-b4 px-2 text-center text-[12px] font-semibold tabular-nums text-osu-l1 outline-none ring-1 ring-osu-pink placeholder:font-normal placeholder:text-osu-f1"
      />
    );
  }

  const press = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    pressRef.current = { x: event.clientX, value, dragged: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    const from = pressRef.current;
    if (!from) return;
    const moved = event.clientX - from.x;
    if (Math.abs(moved) > DRAG_PX) from.dragged = true;
    if (from.dragged) change(from.value + (moved / event.currentTarget.clientWidth) * (ceiling - floor));
  };
  const release = () => {
    const from = pressRef.current;
    pressRef.current = null;
    if (from && !from.dragged) type();
  };
  const step = (event: KeyboardEvent<HTMLDivElement>) => {
    const to = {
      ArrowRight: value + 1, ArrowUp: value + 1, ArrowLeft: value - 1, ArrowDown: value - 1,
      PageUp: value + 50, PageDown: value - 50, Home: floor, End: ceiling,
    }[event.key];
    if (to != null) change(to);
    else if (event.key === "Enter") type();
    else if (/^\d$/.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) setDraft("");
    else return;
    // A digit goes on to land in the box it opened.
    if (!/^\d$/.test(event.key)) event.preventDefault();
  };

  return (
    <div
      ref={sliderRef}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={floor / 100}
      aria-valuemax={ceiling / 100}
      aria-valuenow={value / 100}
      aria-valuetext={percent(value)}
      onPointerDown={press}
      onPointerMove={drag}
      onPointerUp={release}
      onPointerCancel={() => { pressRef.current = null; }}
      onKeyDown={step}
      className="group relative h-7 min-w-0 cursor-ew-resize touch-pan-y select-none overflow-hidden rounded-md bg-osu-b4 outline-none focus-visible:ring-1 focus-visible:ring-osu-pink"
    >
      {/* The edge to drag shows at the dan's own minimum too, so an unset number still reads as a slider. */}
      <span
        className={`absolute inset-y-0 left-0 border-r-2 ${own ? "border-osu-pink bg-osu-h2" : "border-osu-b1 group-hover:border-osu-pink"}`}
        style={{ width: `max(2px, ${((value - floor) / (ceiling - floor)) * 100}%)` }}
      />
      <span className={`absolute inset-0 grid place-items-center text-[12px] tabular-nums ${own ? "font-semibold text-white" : "text-osu-f1"}`}>
        {percent(value)}
      </span>
    </div>
  );
}
