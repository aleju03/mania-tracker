import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useLingui } from "@lingui/react/macro";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { formatNumber, intlLocaleTag } from "../../lib/format";
import { formatDateTime } from "../../lib/intl-formatters";
import type { AppLocale } from "../../lib/locale";
import { useLocale } from "../../lib/locale-context";
import { sessionDayKey } from "../../lib/play-sessions";
import type { RecentSessionsView } from "./use-recent-sessions";

const CALENDAR_WIDTH_PX = 292;
const CALENDAR_HEIGHT_PX = 312;

/** A day key as the date it names, in UTC so no timezone can move it. */
function dayDate(day: string): Date {
  return new Date(`${day}T00:00:00Z`);
}

function formatDay(day: string, locale: AppLocale, options: Intl.DateTimeFormatOptions): string {
  return formatDateTime(dayDate(day), intlLocaleTag(locale), { ...options, timeZone: "UTC" });
}

function shiftMonth(month: string, by: number): string {
  const [year, index] = month.split("-").map(Number);
  return new Date(Date.UTC(year, index - 1 + by, 1)).toISOString().slice(0, 7);
}

function CalendarGlyph() {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      <rect x="1.5" y="2.5" width="11" height="10" rx="2" />
      <path d="M1.5 5.8h11M4.5 1v2.6M9.5 1v2.6" />
    </svg>
  );
}

/** Picks the day the Recent tab lists. Days with plays are tinted by how many. */
export function RecentDateButton({ view }: { view: RecentSessionsView }) {
  const { t } = useLingui();
  const locale = useLocale();
  const { day, dayCounts, loadYear, timeZone, years } = view;
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState("");
  const [place, setPlace] = useState<CSSProperties | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const openingMonth = () => (day ?? sessionDayKey(Date.now(), timeZone)).slice(0, 7);
  const toggle = () => {
    if (open) return setOpen(false);
    setMonth(openingMonth());
    setOpen(true);
  };
  // Read ahead of the click, so the days are usually there when it opens.
  const readAhead = () => { if (!open) loadYear(Number(openingMonth().slice(0, 4))); };

  const year = Number(month.slice(0, 4));
  const state = view.yearState(year);
  useEffect(() => {
    if (open && year > 0) loadYear(year);
  }, [loadYear, open, year]);

  useLayoutEffect(() => {
    if (!open) return;
    const measure = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      // The calendar hangs off the body, outside the profile's theme colours.
      const theme = getComputedStyle(triggerRef.current!);
      const colors = Object.fromEntries(["--theme-hue", "--theme-sat", "--theme-surface"].map((name) => [name, theme.getPropertyValue(name)]));
      const up = window.innerHeight - rect.bottom < CALENDAR_HEIGHT_PX + 16 && rect.top > CALENDAR_HEIGHT_PX + 16;
      setPlace({
        ...colors,
        position: "fixed",
        width: CALENDAR_WIDTH_PX,
        left: Math.max(8, Math.min(rect.right - CALENDAR_WIDTH_PX, window.innerWidth - CALENDAR_WIDTH_PX - 8)),
        ...(up ? { bottom: window.innerHeight - rect.top + 8 } : { top: rect.bottom + 8 }),
      });
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!panelRef.current?.contains(target) && !triggerRef.current?.contains(target)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const thisMonth = open ? sessionDayKey(Date.now(), timeZone).slice(0, 7) : "";
  const firstMonth = `${years[0] ?? year}-01`;
  const lead = month ? dayDate(`${month}-01`).getUTCDay() : 0;
  const dayTotal = month ? new Date(Date.UTC(year, Number(month.slice(5, 7)), 0)).getUTCDate() : 0;
  // 2023-01-01 was a Sunday, the day Activity's weeks start on too.
  const weekdays = Array.from({ length: 7 }, (_, index) => formatDay(`2023-01-0${index + 1}`, locale, { weekday: "short" }));
  const arrowClass = "flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-osu-l2 transition-colors hover:bg-white/[0.08] disabled:cursor-default disabled:opacity-30";

  return (
    <>
      <span className={`inline-flex h-9 shrink-0 items-center overflow-hidden rounded-lg border text-[10px] font-semibold transition-colors ${
        day ? "border-osu-pink/30 bg-osu-pink/12 text-osu-pink-light" : "border-osu-b3/25 bg-osu-b4/55 text-osu-f1 hover:border-osu-pink/30 hover:text-osu-pink-light"
      }`}>
        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          onPointerEnter={readAhead}
          onFocus={readAhead}
          onClick={toggle}
          className="inline-flex h-full cursor-pointer items-center gap-1.5 px-2.5 sm:px-3"
        >
          <CalendarGlyph />
          {day ? formatDay(day, locale, { month: "short", day: "numeric", ...(day.slice(0, 4) === String(new Date().getUTCFullYear()) ? {} : { year: "numeric" }) }) : t`Any date`}
        </button>
        {day ? (
          <button
            type="button"
            aria-label={t`Any date`}
            title={t`Any date`}
            onClick={() => { view.pickDay(null); setOpen(false); }}
            className="inline-flex h-full cursor-pointer items-center border-l border-osu-pink/25 px-2 hover:bg-osu-pink/18"
          >
            <X size={12} />
          </button>
        ) : null}
      </span>
      {open && place ? createPortal(
        <div ref={panelRef} role="dialog" aria-label={t`Pick a day`} style={place} className="z-50 rounded-xl bg-osu-b4 p-4 shadow-[0_18px_60px_rgba(0,0,0,0.55)]">
          <div className="mb-2 flex items-center justify-between">
            <button type="button" aria-label={t`Previous month`} disabled={month <= firstMonth} onClick={() => setMonth(shiftMonth(month, -1))} className={arrowClass}><ChevronLeft size={16} /></button>
            <span className="text-sm font-bold text-white first-letter:uppercase">{formatDay(`${month}-01`, locale, { month: "long", year: "numeric" })}</span>
            <button type="button" aria-label={t`Next month`} disabled={month >= thisMonth} onClick={() => setMonth(shiftMonth(month, 1))} className={arrowClass}><ChevronRight size={16} /></button>
          </div>
          <div aria-busy={state === "loading"} className="grid grid-cols-7 gap-1">
            {weekdays.map((name) => <span key={name} className="pb-1 text-center text-[11px] text-osu-f1">{name}</span>)}
            {Array.from({ length: lead }, (_, index) => <span key={`lead-${index}`} />)}
            {Array.from({ length: dayTotal }, (_, index) => {
              const key = `${month}-${String(index + 1).padStart(2, "0")}`;
              if (state !== "ready") {
                return (
                  <span key={key} className={`flex h-8 items-center justify-center rounded-lg text-[13px] tabular-nums text-white/30 ${state === "loading" ? "animate-pulse bg-white/[0.06]" : ""}`}>
                    {index + 1}
                  </span>
                );
              }
              const plays = dayCounts.get(key) ?? 0;
              const picked = key === day;
              return (
                <button
                  key={key}
                  type="button"
                  disabled={plays === 0}
                  aria-pressed={picked}
                  title={plays === 1 ? t`${formatNumber(plays, locale)} play` : plays > 1 ? t`${formatNumber(plays, locale)} plays` : undefined}
                  onClick={() => { view.pickDay(key); setOpen(false); }}
                  className={`flex h-8 items-center justify-center rounded-lg text-[13px] tabular-nums ${
                    plays > 0 ? "cursor-pointer font-bold text-white hover:brightness-125" : "cursor-default text-white/30"
                  } ${picked ? "ring-2 ring-white" : ""}`}
                  style={plays > 0 ? { backgroundColor: `color-mix(in srgb, hsl(var(--theme-hue), calc(100% * var(--theme-sat)), 70%) ${Math.min(70, 16 + plays)}%, transparent)` } : undefined}
                >
                  {index + 1}
                </button>
              );
            })}
          </div>
          {state === "failed" ? (
            <div role="alert" className="mt-3 flex items-center justify-between gap-3 text-xs text-osu-f1">
              {t`Couldn't load these plays right now.`}
              <button type="button" onClick={() => loadYear(year)} className="cursor-pointer font-semibold text-osu-pink-light hover:brightness-110">{t`Retry`}</button>
            </div>
          ) : null}
        </div>,
        document.body,
      ) : null}
    </>
  );
}
