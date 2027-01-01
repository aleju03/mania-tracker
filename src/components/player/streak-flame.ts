/* The streak flame's shape. Five hand-drawn flames sit at set days and the
   outline is blended between them, so every day of a streak is a little bigger
   than the one before. */

/** Each drawing: how wide and tall it is, then its outline from the middle of
    the base round the left side, over the tips and back down the right. */
const DRAWINGS: { baseX: number; baseY: number; left: string[]; right: string[]; foot: [string, string] }[] = [
  { baseX: 18, baseY: 41, foot: ["18 41 9 41 4 35 4 28", "32 28 32 36 27 41 18 41"],
    left: ["4 28 4 19 13 15 16 2"], right: ["16 2 25 10 32 18 32 28"] },
  { baseX: 21, baseY: 51, foot: ["21 51 10 51 4 44 4 35", "38 35 38 44 32 51 21 51"],
    left: ["4 35 4 24 14 18 17 2"], right: ["17 2 23 8 27 14 28 20", "28 20 30 18 31 16 31 13", "31 13 36 20 38 28 38 35"] },
  { baseX: 24, baseY: 59, foot: ["24 59 11 59 4 51 4 40", "44 41 44 52 37 59 24 59"],
    left: ["4 40 4 32 8 27 10 19", "10 19 14 22 15 25 16 29", "16 29 20 22 21 12 18 2"],
    right: ["18 2 29 8 33 17 34 27", "34 27 36 25 37 22 37 18", "37 18 42 25 44 33 44 41"] },
  { baseX: 27, baseY: 67, foot: ["27 67 12 67 4 58 4 46", "50 47 50 59 42 67 27 67"],
    left: ["4 46 4 38 9 32 9 23", "9 23 14 26 16 30 17 35", "17 35 22 27 23 14 18 2"],
    right: ["18 2 31 8 37 19 38 31", "38 31 41 28 42 24 41 18", "41 18 48 26 50 36 50 47"] },
  { baseX: 32, baseY: 75, foot: ["32 75 14 75 4 65 4 51", "60 52 60 66 50 75 32 75"],
    left: ["4 51 4 42 10 36 9 25", "9 25 15 29 18 33 19 39", "19 39 25 30 26 15 21 2"],
    right: ["21 2 35 8 42 20 43 33", "43 33 47 29 48 23 46 15", "46 15 53 22 55 31 54 39", "54 39 56 37 58 35 58 31", "58 31 61 38 60 46 60 52"] },
];

const LEFT_CURVES = 3;
const RIGHT_CURVES = 5;

type Curve = number[];

/** Cut a curve into `parts` pieces that trace the same line, so a side with
    fewer licks has the same points as one with all of them. */
function splitCurve(curve: Curve, parts: number): Curve[] {
  if (parts <= 1) return [curve];
  const t = 1 / parts;
  const [x0, y0, x1, y1, x2, y2, x3, y3] = curve;
  const mix = (a: number, b: number) => a + (b - a) * t;
  const ax = mix(x0, x1), ay = mix(y0, y1), bx = mix(x1, x2), by = mix(y1, y2), cx = mix(x2, x3), cy = mix(y2, y3);
  const dx = mix(ax, bx), dy = mix(ay, by), ex = mix(bx, cx), ey = mix(by, cy);
  const px = mix(dx, ex), py = mix(dy, ey);
  return [[x0, y0, ax, ay, dx, dy, px, py], ...splitCurve([px, py, ex, ey, cx, cy, x3, y3], parts - 1)];
}

/* Every outline as one flat list: the start point, then three points per
   curve, measured from the middle of the base with y going up. */
const OUTLINES: number[][] = DRAWINGS.map(({ baseX, baseY, left, right, foot }) => {
  const parse = (text: string) => text.split(" ").map(Number);
  const fill = (side: string[], count: number) => {
    const curves = side.map(parse);
    return [...curves.slice(0, -1), ...splitCurve(curves[curves.length - 1], count - curves.length + 1)];
  };
  const curves = [parse(foot[0]), ...fill(left, LEFT_CURVES), ...fill(right, RIGHT_CURVES), parse(foot[1])];
  return [...curves[0].slice(0, 2), ...curves.flatMap((curve) => curve.slice(2))]
    .map((value, index) => (index % 2 === 0 ? value - baseX : baseY - value));
});

/* [day, drawing, size]. The first two weeks move fastest. */
const GROWTH: [number, number, number][] = [
  [1, 0, 0.58], [3, 0, 0.86], [6, 1, 0.84], [12, 2, 0.84], [25, 3, 0.86], [50, 4, 0.88], [100, 4, 0.98], [365, 4, 1.1], [1000, 4, 1.16],
];

/** The flame's outline on a day of the streak (days in between blend too). */
export function flameOutline(day: number): number[] {
  const last = GROWTH[GROWTH.length - 1];
  const at = Math.max(1, Math.min(last[0], day));
  let index = 0;
  while (index < GROWTH.length - 2 && at > GROWTH[index + 1][0]) index++;
  const [fromDay, fromShape, fromSize] = GROWTH[index];
  const [toDay, toShape, toSize] = GROWTH[index + 1];
  const u = Math.log(at / fromDay) / Math.log(toDay / fromDay);
  return OUTLINES[fromShape].map((value, point) => {
    const from = value * fromSize;
    return from + (OUTLINES[toShape][point] * toSize - from) * u;
  });
}

export function flameSize(day: number): { width: number; height: number } {
  const outline = flameOutline(day);
  let side = 0;
  let height = 0;
  for (let i = 0; i < outline.length; i += 2) {
    side = Math.max(side, Math.abs(outline[i]));
    height = Math.max(height, outline[i + 1]);
  }
  return { width: side * 2, height };
}

const SPARK_DAYS = [4, 8, 12, 17, 23, 30, 40, 50, 65, 80, 100, 150, 200, 365];
export const MAX_SPARKS = SPARK_DAYS.length;

/** One more spark every few days. */
export function flameSparks(day: number): number {
  return SPARK_DAYS.filter((from) => day >= from).length;
}

/** A number from 0 to 1 that is always the same for the same inputs. */
export function flameSeed(index: number, salt: number): number {
  const value = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
  return value - Math.floor(value);
}

/** Smooth wandering between -1 and 1. Unlike a sine it never comes round again,
    so the flame has no loop to notice. */
export function wander(at: number, salt: number): number {
  const step = Math.floor(at);
  const u = at - step;
  const from = flameSeed(step, salt);
  return (from + (flameSeed(step + 1, salt) - from) * u * u * (3 - 2 * u)) * 2 - 1;
}

/** The air around the flame: how hard it blows (0 to about 1.6) and which way. */
export function flameAir(time: number): { force: number; lean: number } {
  const gust = Math.max(0, wander(time * 0.42, 5) - 0.25) * 1.1;
  return { force: 0.62 + 0.3 * wander(time * 0.3, 6) + gust, lean: wander(time * 0.36, 7) * (0.35 + gust) };
}

interface FlameBend {
  scale?: number;
  /** Sets layers of one flame apart. */
  phase?: number;
  /** 0 to 1: taller, and swinging harder. */
  flare?: number;
  mirror?: boolean;
}

/** Where a point of the outline is at a moment in time, in SVG axes. */
export function bendFlamePoint(x: number, y: number, height: number, time: number, { scale = 1, phase = 0, flare = 0 }: FlameBend = {}): [number, number] {
  const u = Math.max(0, y / height);
  const { force, lean } = flameAir(time - u * 0.25);
  const reach = height * (0.11 * force + flare * 0.1);
  // Swings travel up the flame; the small one differs from lick to lick.
  const swing = wander(time * 1.25 - u * 1.15 + phase, 1) + 0.5 * wander(time * 2.7 - u * 1.9 + phase, 2);
  const lick = wander(time * 2.1 + x * 0.045 + phase, 3);
  const sway = reach * (u ** 1.6 * (swing + lean * 1.5) + u * 0.4 * lick);
  const stretch = height * u * (0.075 * force * wander(time * 1.9 + x * 0.06 + phase, 4) + 0.03 * wander(time * 0.55, 8));
  return [(x + sway) * scale, -(y * (1 + flare * 0.16 * u) + stretch) * scale];
}

/** The outline at a moment in time: the start point, then three per curve. */
export function flamePoints(outline: number[], time: number, options: FlameBend = {}): number[] {
  let height = 1;
  for (let i = 1; i < outline.length; i += 2) height = Math.max(height, outline[i]);
  const points: number[] = [];
  for (let i = 0; i < outline.length; i += 2) {
    points.push(...bendFlamePoint(options.mirror ? -outline[i] : outline[i], outline[i + 1], height, time, options));
  }
  return points;
}

export function flamePath(points: number[]): string {
  let path = "";
  for (let i = 0; i < points.length; i += 2) {
    if (i === 0) path += "M";
    else if (i % 6 === 2) path += "C";
    path += `${points[i].toFixed(2)} ${points[i + 1].toFixed(2)} `;
  }
  return `${path}Z`;
}
