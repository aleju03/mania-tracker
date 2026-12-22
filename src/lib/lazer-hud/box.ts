// The small part of osu!framework's layout the HUD pieces need: a box knows its
// own size and draws itself from its top left corner, and helpers put boxes in
// rows, columns and corners. Units are lazer's: the screen is 768 tall.

export interface Box {
  w: number;
  h: number;
  draw: (ctx: CanvasRenderingContext2D) => void;
}

export interface Margin {
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
}

// osu!framework's Anchor flags.
const X_CENTRE = 1 << 4;
const X_RIGHT = 1 << 5;
const Y_CENTRE = 1 << 1;
const Y_BOTTOM = 1 << 2;

export function anchorFraction(anchor: number): { x: number; y: number } {
  return {
    x: anchor & X_RIGHT ? 1 : anchor & X_CENTRE ? 0.5 : 0,
    y: anchor & Y_BOTTOM ? 1 : anchor & Y_CENTRE ? 0.5 : 0,
  };
}

export const EMPTY_BOX: Box = { w: 0, h: 0, draw: () => {} };

export function at(ctx: CanvasRenderingContext2D, x: number, y: number, box: Box): void {
  ctx.save();
  ctx.translate(x, y);
  box.draw(ctx);
  ctx.restore();
}

export function row(items: Box[], spacing = 0, align: "top" | "centre" | "bottom" = "top"): Box {
  const h = Math.max(0, ...items.map((item) => item.h));
  const w = items.reduce((sum, item) => sum + item.w, 0) + Math.max(0, items.length - 1) * spacing;
  return {
    w,
    h,
    draw: (ctx) => {
      let x = 0;
      for (const item of items) {
        at(ctx, x, align === "bottom" ? h - item.h : align === "centre" ? (h - item.h) / 2 : 0, item);
        x += item.w + spacing;
      }
    },
  };
}

export function column(items: Box[], spacing = 0): Box {
  return {
    w: Math.max(0, ...items.map((item) => item.w)),
    h: items.reduce((sum, item) => sum + item.h, 0) + Math.max(0, items.length - 1) * spacing,
    draw: (ctx) => {
      let y = 0;
      for (const item of items) {
        at(ctx, 0, y, item);
        y += item.h + spacing;
      }
    },
  };
}

export function pad(box: Box, margin: Margin): Box {
  const { left = 0, right = 0, top = 0, bottom = 0 } = margin;
  return { w: box.w + left + right, h: box.h + top + bottom, draw: (ctx) => at(ctx, left, top, box) };
}

export function scaled(box: Box, scale: number): Box {
  return {
    w: box.w * scale,
    h: box.h * scale,
    draw: (ctx) => {
      ctx.save();
      ctx.scale(scale, scale);
      box.draw(ctx);
      ctx.restore();
    },
  };
}

export function faded(box: Box, alpha: number): Box {
  return {
    ...box,
    draw: (ctx) => {
      if (alpha <= 0) return;
      ctx.save();
      ctx.globalAlpha *= alpha;
      box.draw(ctx);
      ctx.restore();
    },
  };
}

// lazer's UprightAspectMaintainingContainer: whatever way the piece around it
// was turned, flipped or stretched, the box stays upright and unstretched. It
// follows the piece's vertical scale, only partly when factor is under 1.
export function drawUpright(ctx: CanvasRenderingContext2D, centreX: number, centreY: number, box: Box, factor = 1): void {
  const m = ctx.getTransform();
  const parentScale = Math.hypot(m.c, m.d);
  const scale = 1 + (parentScale - 1) * factor;
  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, m.a * centreX + m.c * centreY + m.e, m.b * centreX + m.d * centreY + m.f);
  ctx.translate(-box.w / 2, -box.h / 2);
  box.draw(ctx);
  ctx.restore();
}

export function roundedPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.max(0, Math.min(radius, w / 2, h / 2)));
}

// ---- Colours ----

export type Rgba = [r: number, g: number, b: number, a: number];

export function parseColour(value: string, fallback: Rgba = [255, 255, 255, 1]): Rgba {
  let hex = value.trim().replace(/^#/, "");
  if (hex.length === 3 || hex.length === 4) hex = [...hex].map((digit) => digit + digit).join("");
  if (!/^([0-9a-f]{6}|[0-9a-f]{8})$/i.test(hex)) return fallback;
  const channel = (index: number) => parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  return [channel(0), channel(1), channel(2), hex.length === 8 ? channel(3) / 255 : 1];
}

export function css([r, g, b, a]: Rgba, alpha = 1): string {
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${a * alpha})`;
}

// A drawable's Colour multiplies everything inside it.
export function multiply(a: Rgba, b: Rgba): Rgba {
  return [(a[0] * b[0]) / 255, (a[1] * b[1]) / 255, (a[2] * b[2]) / 255, a[3] * b[3]];
}

export function darken([r, g, b, a]: Rgba, amount: number): Rgba {
  const scale = 1 / (1 + amount);
  return [r * scale, g * scale, b * scale, a];
}

export function mix(a: Rgba, b: Rgba, t: number): Rgba {
  return [0, 1, 2, 3].map((index) => a[index] + (b[index] - a[index]) * t) as Rgba;
}
