import type { Box, Rgba } from "./box";

// lazer draws its Argon health bar in a shader: every pixel is coloured by its
// distance to a path that runs along the top, slants down near the right end
// and finishes along the bottom. This works the same distances out on the CPU,
// for a still.

const CURVE_START = 70;
const CURVE_END = 40;
const CURVE_SMOOTHNESS = 10;

type Point = [x: number, y: number];

// The bar's path as short straight steps, with the share of its length covered
// at each, from which any stretch of it can be measured against.
function barPath(w: number, h: number, radius: number): Point[] {
  const p1: Point = [Math.min(radius, w / 2), Math.min(radius, h / 2)];
  const p4: Point = [Math.max(w - radius, w / 2), Math.max(h - radius, h / 2)];
  if (p4[1] - p1[1] < 0.01) return [p1, p4];
  let top = Math.max(w - radius - CURVE_START, p1[0]) - p1[0];
  let bottom = p4[0] - Math.max(w - radius - CURVE_END, p1[0]);
  if (top < bottom) top = bottom = (top + bottom) / 2;
  const p2: Point = [p1[0] + top, p1[1]];
  const p3: Point = [p4[0] - bottom, p4[1]];
  const slash = Math.hypot(p3[0] - p2[0], p3[1] - p2[1]);
  const round = Math.min(top, slash / 2, CURVE_SMOOTHNESS);
  const along = (from: Point, to: Point, t: number): Point => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
  // Each corner is an arc touching both of its sides; a quadratic through the
  // corner is within a fraction of a unit of it at this size.
  const corner = (from: Point, tip: Point, to: Point): Point[] => (
    Array.from({ length: 9 }, (_, index) => along(along(from, tip, index / 8), along(tip, to, index / 8), index / 8))
  );
  return [
    p1,
    ...corner([p2[0] - round, p2[1]], p2, along(p2, p3, round / slash)),
    ...corner(along(p2, p3, 1 - round / slash), p3, [p3[0] + round, p3[1]]),
    p4,
  ];
}

function partOfPath(path: Point[], share: number): Point[] {
  const lengths = path.slice(1).map((point, index) => Math.hypot(point[0] - path[index][0], point[1] - path[index][1]));
  let left = lengths.reduce((sum, length) => sum + length, 0) * share;
  const out: Point[] = [path[0]];
  for (let index = 0; index < lengths.length; index += 1) {
    const [from, to] = [path[index], path[index + 1]];
    if (lengths[index] >= left) {
      const t = lengths[index] > 0 ? left / lengths[index] : 0;
      out.push([from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]);
      return out;
    }
    left -= lengths[index];
    out.push(to);
  }
  return out;
}

function distanceTo(path: Point[], x: number, y: number): number {
  let best = Number.POSITIVE_INFINITY;
  for (let index = 1; index < path.length; index += 1) {
    const [ax, ay] = path[index - 1];
    const dx = path[index][0] - ax;
    const dy = path[index][1] - ay;
    const length = dx * dx + dy * dy;
    const t = length > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
  }
  return best;
}

const WHITE: Rgba = [255, 255, 255, 1];
const GLOW: Rgba = [0x7e, 0xd7, 0xfd, 0.5];
const PATH_RADIUS = 10;
const GLOW_PORTION = 0.6;
// Drawn at twice the unit so the still stays sharp at 1080p.
const DETAIL = 2;

const blend = (a: Rgba, b: Rgba, t: number): Rgba => [0, 1, 2, 3].map((index) => a[index] + (b[index] - a[index]) * t) as Rgba;

function trackColour(distance: number): Rgba {
  const base = blend([0, 0, 0, 0.2], [255, 255, 255, 0.8], Math.min(1.5, distance / PATH_RADIUS) / 1.5);
  if (distance > PATH_RADIUS) return [255, 255, 255, 0];
  if (distance > PATH_RADIUS - 1) return blend(WHITE, [255, 255, 255, 0], distance - (PATH_RADIUS - 1));
  if (distance > PATH_RADIUS - 2) return blend(base, WHITE, distance - (PATH_RADIUS - 2));
  return base;
}

function fillColour(distance: number): Rgba {
  const glow = PATH_RADIUS * GLOW_PORTION;
  if (distance < PATH_RADIUS - glow - 1) return WHITE;
  if (distance < PATH_RADIUS - glow) return blend(GLOW, WHITE, PATH_RADIUS - glow - distance);
  const fade = Math.max(0, 1 - (Math.min(distance, PATH_RADIUS) - PATH_RADIUS + glow) / glow);
  return [GLOW[0], GLOW[1], GLOW[2], GLOW[3] * fade ** 8];
}

export function argonHealthBar(width: number, barHeight: number, health: number): Box {
  const w = Math.max(PATH_RADIUS * 2, width);
  const h = barHeight + PATH_RADIUS * 2;
  const path = barPath(w, h, PATH_RADIUS);
  const filled = partOfPath(path, health);
  const layer = (line: Point[], colourAt: (distance: number) => Rgba) => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.ceil(w * DETAIL));
    canvas.height = Math.max(1, Math.ceil(h * DETAIL));
    const ctx = canvas.getContext("2d");
    if (!ctx) return canvas;
    const pixels = ctx.createImageData(canvas.width, canvas.height);
    for (let y = 0; y < canvas.height; y += 1) {
      for (let x = 0; x < canvas.width; x += 1) {
        const [r, g, b, a] = colourAt(distanceTo(line, (x + 0.5) / DETAIL, (y + 0.5) / DETAIL));
        pixels.data.set([r, g, b, a * 255], (y * canvas.width + x) * 4);
      }
    }
    ctx.putImageData(pixels, 0, 0);
    return canvas;
  };
  const track = layer(path, trackColour);
  const fill = layer(filled, fillColour);
  return {
    w,
    h,
    draw: (ctx) => {
      ctx.drawImage(track, 0, 0, w, h);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.drawImage(fill, 0, 0, w, h);
      ctx.restore();
    },
  };
}

