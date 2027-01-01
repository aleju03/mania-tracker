/* The Activity tab's streak: a flame that grows every day, beside the number
   of days. It dims until the day's first play and goes out with the streak. */

import { useEffect, useRef, type RefObject } from "react";
import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { formatNumber } from "../../lib/format";
import { formatDateTime } from "../../lib/intl-formatters";
import { bendFlamePoint, flameOutline, flamePath, flamePoints, flameSeed, flameSize, flameSparks, wander } from "./streak-flame";

export interface StreakStatProps {
  days: number;
  /** First day of the streak (YYYY-MM-DD). */
  startDay?: string | null;
  /** The player's own date, which can be a year ahead of the viewer's at New Year. */
  today: string;
  /** Unset when the server doesn't say. */
  playedToday?: boolean;
  /** The streak the flame last grew to, kept by the caller so switching years
      doesn't play it again. */
  grownTo: RefObject<number | null>;
}

const SIDE_ROOM = 7;
const TOP_ROOM = 8;
const DIM_SIZE = 0.72;
/* The canvas reaches past its slot, for gusts and sparks. */
const BLEED = 24;
/* No more than about 60 frames a second, whatever the screen runs at. */
const FRAME_MS = 15;

const tone = (saturation: number, lightness: number) => `hsl(var(--theme-hue) calc(${saturation}% * var(--theme-sat)) ${lightness}%)`;
/* Back, outer, middle, core. */
const LIT = [tone(58, 33), tone(64, 50), tone(96, 73), tone(100, 92)];
const DIM = [tone(18, 24), tone(26, 34), tone(40, 48), tone(42, 66)];

function fillFlame(context: CanvasRenderingContext2D, color: string, points: number[]) {
  context.fillStyle = color;
  context.beginPath();
  context.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 6) {
    context.bezierCurveTo(points[i], points[i + 1], points[i + 2], points[i + 3], points[i + 4], points[i + 5]);
  }
  context.fill();
}

function fillSpark(context: CanvasRenderingContext2D, color: string, x: number, y: number, size: number) {
  context.fillStyle = color;
  context.beginPath();
  context.moveTo(x, y - size * 1.7);
  context.quadraticCurveTo(x + size * 1.3, y, x, y + size);
  context.quadraticCurveTo(x - size * 1.3, y, x, y - size * 1.7);
  context.fill();
}

export function StreakStat({ days, startDay, today, playedToday, grownTo }: StreakStatProps) {
  const { t } = useLingui();
  const rootRef = useRef<HTMLDivElement>(null);
  const numberRef = useRef<HTMLSpanElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gustRef = useRef(0);
  const offsetRef = useRef<number | null>(null);
  const lit = days > 0 && playedToday !== false;
  const colors = lit ? LIT : DIM;
  const size = days > 0 && !lit ? DIM_SIZE : 1;
  const box = flameSize(days);
  const width = Math.ceil(box.width * size) + SIDE_ROOM * 2;
  const height = Math.ceil(box.height * size) + TOP_ROOM;

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d") ?? null;
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    if (canvas) {
      canvas.width = Math.round((width + BLEED * 2) * ratio);
      canvas.height = Math.round((height + BLEED) * ratio);
    }
    // A canvas can't read the theme's variables, so the page resolves them.
    let inks: string[] = [];
    const readColors = () => {
      if (!canvas) return;
      inks = colors.map((color) => {
        canvas.style.color = color;
        return getComputedStyle(canvas).color;
      });
    };
    const draw = (time: number, day: number, flare: number) => {
      if (!context) return;
      if (inks.length === 0) readColors();
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width + BLEED * 2, height + BLEED);
      // From here on, zero is the middle of the flame's base.
      context.translate(width / 2 + BLEED, height + BLEED - 1);
      const outline = flameOutline(day);
      const middle = flameOutline(Math.max(1, day * 0.45));
      const { height: tall } = flameSize(day);
      const middleTall = flameSize(Math.max(1, day * 0.45)).height;
      const seed = flameOutline(1);
      // The core fills out as the streak gets long.
      const core = (0.38 + 0.1 * Math.min(1, Math.log(day) / Math.log(365))) * tall / flameSize(1).height;
      // A second flame rises behind the first from the third week on.
      const back = Math.max(0, Math.min(1, Math.log(day / 15) / Math.log(200 / 15)));
      if (back > 0) fillFlame(context, inks[0], flamePoints(outline, time * 0.8, { scale: size * (0.84 + 0.2 * back), phase: 2, flare, mirror: true }));
      fillFlame(context, inks[1], flamePoints(outline, time, { scale: size, flare }));
      fillFlame(context, inks[2], flamePoints(middle, time, { scale: size * 0.68 * tall / middleTall, phase: -0.5, flare }));
      fillFlame(context, inks[3], flamePoints(seed, time, { scale: size * core, phase: -1, flare }));
      const sparks = lit ? flameSparks(day) : 0;
      for (let index = 0; index < sparks; index++) {
        // Every life of a spark has its own start, size, height and drift, and
        // some are skipped, so they come at no steady beat.
        const clock = time * (0.3 + flameSeed(index, 1) * 0.34) + flameSeed(index, 2) * 9;
        const life = Math.floor(clock) * 41 + index;
        const age = clock - Math.floor(clock);
        const body = Math.sin(Math.PI * Math.min(1, age * 1.1));
        if (body <= 0.05 || flameSeed(life, 9) > 0.72 + flare * 0.3) continue;
        const side = (flameSeed(life, 3) < 0.5 ? -1 : 1) * (0.14 + flameSeed(life, 4) * 0.36);
        const x = side * box.width + wander(time * 1.3, life) * (2 + age * 4);
        const y = -tall * (0.42 + flameSeed(life, 5) * 0.2 + age * (0.34 + flameSeed(life, 6) * 0.3 + flare * 0.15));
        fillSpark(context, inks[2], x, y, body * (0.9 + flameSeed(life, 7) * 1.5));
      }
      // Now and then the top of the flame tears off and burns away.
      const clock = time * 0.62;
      const life = Math.floor(clock);
      const age = (clock - life) * 1.9;
      const torn = lit && day >= 5 && age < 1 && flameSeed(life, 11) < 0.45 + flare * 0.5;
      if (torn) {
        let tip = 1;
        for (let i = 3; i < outline.length; i += 2) if (outline[i] > outline[tip]) tip = i;
        const [x, y] = bendFlamePoint(outline[tip - 1], outline[tip], tall, time - age * 0.35, { scale: size, flare });
        const scrap = tall * (0.035 + flameSeed(life, 12) * 0.025) * Math.sin(Math.PI * Math.min(1, 0.25 + age * 0.75));
        fillSpark(context, inks[1], x + (flameSeed(life, 13) - 0.5) * age * 9, y + scrap * 0.6 - age * tall * 0.17, scrap);
      }
    };
    const showNumber = (value: number) => {
      if (numberRef.current) numberRef.current.textContent = formatNumber(value);
    };

    if (days <= 0) {
      grownTo.current = 0;
      showNumber(0);
      return;
    }
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const from = grownTo.current;
    grownTo.current = days;
    showNumber(days);
    if (still) {
      draw(1.3, days, 0);
      return;
    }

    // It opens at its full size; a play landing grows it from where it was.
    const start = from == null ? days : Math.min(from, days);
    const growMs = start >= days ? 0 : Math.min(1500, 450 + Math.log(days / Math.max(1, start)) * 260);
    // Each visit joins the fire at another moment, and stays with it.
    offsetRef.current ??= Math.random() * 5000;
    const offset = offsetRef.current;
    let frame = 0;
    let startedAt = 0;
    let last = 0;
    let colorsAt = 0;
    const step = (now: number) => {
      frame = requestAnimationFrame(step);
      if (now - last < FRAME_MS) return;
      startedAt ||= now;
      // Follow a theme being changed on the page.
      if (now - colorsAt > 1000) {
        colorsAt = now;
        readColors();
      }
      const elapsed = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      const u = growMs > 0 ? Math.min(1, (now - startedAt) / growMs) : 1;
      const eased = 1 - (1 - u) ** 3;
      const day = Math.max(1, start) * (days / Math.max(1, start)) ** eased;
      if (u < 1) showNumber(Math.round(day));
      else if (growMs > 0 && now - startedAt < growMs + 200) showNumber(days);
      gustRef.current *= Math.exp(-elapsed * 2.6);
      draw(now / 1000 + offset, day, gustRef.current + (u < 1 ? (1 - u) * 0.5 : 0));
    };
    draw(performance.now() / 1000 + offset, Math.max(1, start), 0);
    if (typeof IntersectionObserver === "undefined") {
      frame = requestAnimationFrame(step);
      return () => cancelAnimationFrame(frame);
    }
    const observer = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame);
      last = 0;
      if (entry.isIntersecting) frame = requestAnimationFrame(step);
    });
    if (rootRef.current) observer.observe(rootRef.current);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [box.width, colors, days, grownTo, height, lit, size, width]);

  const gust = () => {
    gustRef.current = 1;
  };
  const since = startDay
    ? formatDateTime(new Date(`${startDay}T00:00:00`), "en-US", { month: "short", day: "numeric", ...(startDay.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }) })
    : null;
  const detail = playedToday === false ? t`no plays yet today` : since ? t`since ${since}` : null;

  return (
    <div ref={rootRef} className="flex items-end gap-1.5" onPointerEnter={gust} onPointerDown={gust}>
      {days > 0 ? (
        <div aria-hidden className="relative shrink-0" style={{ width, height }}>
          <canvas
            ref={canvasRef}
            className="pointer-events-none absolute max-w-none"
            style={{ left: -BLEED, top: -BLEED, width: width + BLEED * 2, height: height + BLEED }}
          />
        </div>
      ) : (
        <svg width={width} height={height} viewBox={`${-width / 2} ${-height + 1} ${width} ${height}`} aria-hidden className="shrink-0">
          <path d={flamePath(flamePoints(flameOutline(2), 0))} className="fill-osu-b3" />
        </svg>
      )}
      <div>
        <div className="flex items-baseline gap-1.5 whitespace-nowrap">
          {/* The invisible copy holds the final width while the number counts up. */}
          <span className="grid text-[34px] font-black leading-none tabular-nums text-white">
            <span aria-hidden className="invisible col-start-1 row-start-1">{formatNumber(days)}</span>
            <span ref={numberRef} className="col-start-1 row-start-1">{formatNumber(days)}</span>
          </span>
          <span className="text-sm font-extrabold text-osu-l1">{t`${plural(days, { one: "day streak", other: "day streak" })}`}</span>
        </div>
        <div className="mt-1 h-[18px] whitespace-nowrap text-xs leading-[18px] text-osu-f1">{detail}</div>
      </div>
    </div>
  );
}
