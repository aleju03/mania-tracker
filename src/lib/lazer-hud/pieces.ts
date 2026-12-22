import { argonHealthBar } from "./argon-bar";
import {
  at, column, css, darken, drawUpright, EMPTY_BOX, faded, mix, multiply, pad, parseColour, roundedPath, row, scaled,
  type Box, type Margin, type Rgba,
} from "./box";
import { text, type TextStyle, type Typeface } from "./text";
import { builtinTexture, drawTexture, skinText, textureBox, type HudSkin } from "./textures";

// Every piece lazer's skin editor can put on the gameplay HUD, drawn as it
// stands while a replay is being watched: that is when lazer itself shows the
// key counters and the song progress handle, and hides the spectator list.
// Sizes, colours and spacing are lazer's own.

export interface HudPieceInfo {
  type: string;
  position: { x: number; y: number };
  rotation: number;
  scale: { x: number; y: number };
  width: number | null;
  height: number | null;
  anchor: number;
  origin: number;
  settings: Record<string, unknown>;
}

export interface HudPieceContext {
  skin: HudSkin;
  keyCount: number;
  // The layer the piece sits on: the whole screen, or the stage.
  layer: { w: number; h: number };
  // Screen pixels per HUD unit on a 1080p screen.
  screenScale: number;
}

// What a piece draws, plus the margin lazer builds into some of them.
export interface HudPiece {
  box: Box;
  margin?: Margin;
  shear?: number;
  // Set when the piece picks its own place over the stored one.
  move?: Partial<Pick<HudPieceInfo, "anchor" | "position">>;
}

const WHITE: Rgba = [255, 255, 255, 1];
const BLACK: Rgba = [0, 0, 0, 1];
const colour = (hex: string) => parseColour(hex);
const BLUE_LIGHTER = colour("ddffff");
const BLUE_LIGHT = colour("99eeff");
const BLUE = colour("66ccff");
const BLUE_DARKER = colour("2299bb");
const BLUE_0 = colour("99ddff");
const YELLOW_LIGHTER = colour("ffffdd");
const YELLOW = colour("ffcc22");
const GREEN_LIGHT = colour("b3d944");
const GREEN = colour("88b300");
const RED = colour("ed1121");

// A play in progress, for every counter to agree on.
export const SAMPLE_PLAY = {
  score: 684_213,
  accuracy: 0.9874,
  minimumAccuracy: 0.6912,
  maximumAccuracy: 0.9921,
  combo: 727,
  longestCombo: 812,
  pp: 412,
  unstableRate: 94,
  clicksPerSecond: 21,
  health: 0.94,
  progress: 0.63,
  lengthMs: 154_000,
  counts: [846, 187, 12, 3, 1, 2],
  title: "Song title",
  artist: "Artist",
  creator: "Mapper",
  difficulty: "Difficulty",
  source: "Source",
  player: "Player",
} as const;

const JUDGEMENTS: ReadonlyArray<{ name: string; colour: Rgba; window: number }> = [
  // Hit windows in ms at OD 8.
  { name: "Perfect", colour: BLUE_LIGHT, window: 16.5 },
  { name: "Great", colour: BLUE, window: 40.5 },
  { name: "Good", colour: GREEN_LIGHT, window: 73.5 },
  { name: "Ok", colour: GREEN, window: 103.5 },
  { name: "Meh", colour: YELLOW, window: 127.5 },
  { name: "Miss", colour: RED, window: 164.5 },
];
const HIT_JUDGEMENTS = JUDGEMENTS.slice(0, 5);
const WIDEST_WINDOW = HIT_JUDGEMENTS[4].window;
// The last hits before the frame, newest first, in ms off.
const RECENT_HITS = [6, -13, 19, 2, -4, 27, -21, 11, -34, 8, 15, -9, 38, 4, -17, 23, -2, 13, -27, 31];
const AVERAGE_OFFSET = 4;

const judgementOf = (offset: number) => HIT_JUDGEMENTS.find((judgement) => Math.abs(offset) <= judgement.window) ?? HIT_JUDGEMENTS[4];

// ---- Settings ----

const flag = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);
const amount = (value: unknown, fallback: number) => (typeof value === "number" && Number.isFinite(value) ? value : fallback);
const settingColour = (value: unknown, fallback: Rgba) => (typeof value === "string" ? parseColour(value, fallback) : fallback);
// Enums are stored by number, or by name in some lazer versions.
const choice = (value: unknown, names: readonly string[], fallback: number) => {
  if (typeof value === "number") return value;
  const index = typeof value === "string" ? names.indexOf(value) : -1;
  return index >= 0 ? index : fallback;
};

const TYPEFACES: readonly Typeface[] = ["venera", "torus", "torus", "inter"];
const TYPEFACE_NAMES = ["Venera", "Torus", "TorusAlternate", "Inter"];
const WEIGHTS: Record<string, number> = { Light: 300, Regular: 400, Medium: 400, SemiBold: 600, Bold: 700, Black: 900 };

export function usesInter(info: HudPieceInfo): boolean {
  return choice(info.settings.font, TYPEFACE_NAMES, 1) === 3;
}

function fontSettings(settings: Record<string, unknown>): Pick<TextStyle, "face" | "weight" | "colour"> {
  const weight = settings.text_weight;
  return {
    face: TYPEFACES[choice(settings.font, TYPEFACE_NAMES, 1)] ?? "torus",
    weight: typeof weight === "number" ? weight : WEIGHTS[String(weight)] ?? 400,
    colour: settingColour(settings.text_colour, WHITE),
  };
}

// ---- Shared drawing ----

const numeric = (value: string, size: number, tint: Rgba, fixed = false) => text(value, { face: "venera", size, colour: tint, fixed });

// A number with its unit in small letters beside it, standing on one line.
const withUnit = (value: string, unit: string, tint: Rgba, lift: number) => (
  row([numeric(value, 16, tint, true), pad(numeric(unit, 8, tint), { bottom: lift })], 2, "bottom")
);

const accuracyText = (value: number) => `${(Math.floor(value * 10_000) / 100).toFixed(2)}%`;
const accuracyShown = (settings: Record<string, unknown>) => {
  const mode = choice(settings.accuracy_display, ["Standard", "MaximumAchievable", "MinimumAchievable"], 0);
  return mode === 1 ? SAMPLE_PLAY.maximumAccuracy : mode === 2 ? SAMPLE_PLAY.minimumAccuracy : SAMPLE_PLAY.accuracy;
};

const clock = (ms: number) => {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};
const TIME_NOW = clock(SAMPLE_PLAY.lengthMs * SAMPLE_PLAY.progress);
const TIME_LEFT = clock(SAMPLE_PLAY.lengthMs * (1 - SAMPLE_PLAY.progress));

// How busy the map is along its length, for the progress graphs.
function density(share: number): number {
  const wave = 0.55 + 0.25 * Math.sin(share * 19) + 0.2 * Math.sin(share * 47 + 1.3);
  const lull = share > 0.47 && share < 0.53 ? 0.25 : 1;
  return Math.max(0.1, Math.min(1, wave * lull * Math.min(1, 0.3 + share * 6)));
}

function solid(w: number, h: number, fill: Rgba, radius = 0): Box {
  return {
    w,
    h,
    draw: (ctx) => {
      ctx.fillStyle = css(fill);
      roundedPath(ctx, 0, 0, w, h, radius);
      ctx.fill();
    },
  };
}

function verticalGradient(ctx: CanvasRenderingContext2D, h: number, top: Rgba, bottom: Rgba): CanvasGradient {
  const gradient = ctx.createLinearGradient(0, 0, 0, h);
  gradient.addColorStop(0, css(top));
  gradient.addColorStop(1, css(bottom));
  return gradient;
}

const vertical = (settings: Record<string, unknown>) => choice(settings.flow_direction, ["Horizontal", "Vertical"], 0) === 1;

// Which judgements a counter lists: all six, or only misses.
function countedJudgements(settings: Record<string, unknown>) {
  const mode = choice(settings.mode, ["Simple", "Normal", "All", "MissesOnly"], 0);
  return JUDGEMENTS
    .map((judgement, index) => ({ ...judgement, count: SAMPLE_PLAY.counts[index], index }))
    .filter(({ index }) => (index > 0 || flag(settings.show_max_judgement, true)) && (mode !== 3 || index === 5));
}

// ---- Argon counters ----

const ARGON_DIGIT = 30;
const ARGON_LABEL_HEIGHT = 12;

async function argonDigits(value: string, tint: Rgba, wireframe: boolean): Promise<Box> {
  const glyphs = await Promise.all([...value].map((char) => (
    builtinTexture(`argon-counter-${char === "." ? "dot" : wireframe ? "wireframes" : char === "%" ? "percentage" : char}`, 8)
  )));
  let x = 0;
  const placed = glyphs.flatMap((texture) => {
    if (!texture) return [];
    const left = x;
    x += texture.w - 2;
    return [{ texture, left }];
  });
  return {
    w: Math.max(0, x + 2),
    h: ARGON_DIGIT,
    draw: (ctx) => placed.forEach(({ texture, left }) => drawTexture(ctx, texture, left, 0, texture.w, texture.h, tint)),
  };
}

// Digits over their dim "all segments" outline, under an optional label.
async function argonCounter(value: string, options: {
  template: string;
  label?: string | null;
  align: "left" | "right";
  opacity: number;
  labelColour?: Rgba;
  textColour?: Rgba;
}): Promise<Box> {
  const tint = options.textColour ?? WHITE;
  const [wires, digits] = await Promise.all([
    argonDigits(options.template, tint, true),
    argonDigits(value, tint, false),
  ]);
  const label = options.label
    ? text(options.label, { size: 12, weight: 700, colour: options.labelColour ?? BLUE_0 })
    : null;
  const numbers = Math.max(wires.w, digits.w);
  const w = Math.max(numbers, label ? label.w + 2.5 : 0);
  const top = label ? ARGON_LABEL_HEIGHT : 0;
  return {
    w,
    h: top + ARGON_DIGIT,
    draw: (ctx) => {
      if (label) at(ctx, 2.5, 0, label);
      const right = options.align === "right" ? w : numbers;
      at(ctx, right - wires.w, top, faded(wires, options.opacity));
      at(ctx, right - digits.w, top, digits);
    },
  };
}

const argonSettings = (settings: Record<string, unknown>) => ({
  opacity: amount(settings.wireframe_opacity, 0.25),
  labelled: flag(settings.show_label, true),
});

async function argonNumber(settings: Record<string, unknown>, value: string, label: string, digits: number, align: "left" | "right" = "right") {
  const { opacity, labelled } = argonSettings(settings);
  return argonCounter(value, { template: "#".repeat(Math.max(digits, value.length)), label: labelled ? label : null, align, opacity });
}

// ---- Song progress ----

// The three times along a progress display. They keep upright and only half
// follow the display's size.
function progressTimes(options: { w: number; style: TextStyle; percent: boolean; scaleY: number }): Box {
  const follow = (1 + (options.scaleY - 1) * 0.5) / options.scaleY;
  const now = text(TIME_NOW, options.style);
  const left = text(TIME_LEFT, options.style);
  // Each time sits in the middle of the room its widest digits would take, so
  // it does not jump about as the seconds pass.
  const room = text("0:00", options.style).w * follow;
  const percent = text(`${Math.round(SAMPLE_PLAY.progress * 100)}%`, options.style);
  const h = options.style.size * follow;
  return {
    w: options.w,
    h,
    draw: (ctx) => {
      drawUpright(ctx, room / 2, h / 2, now, 0.5);
      if (options.percent) drawUpright(ctx, options.w / 2, h / 2, percent, 0.5);
      drawUpright(ctx, options.w - room / 2, h / 2, left, 0.5);
    },
  };
}

const HANDLE = { w: 10, h: 18 };
const PROGRESS_BAR = 5;
const GRAPH_HEIGHT = 36;
const GRAPH_CELL = 6;

function squareGraph(w: number, tint: Rgba): Box {
  const rows = GRAPH_HEIGHT / GRAPH_CELL;
  const columns = Math.ceil(w / GRAPH_CELL);
  const lit = Math.floor(columns * SAMPLE_PLAY.progress);
  return {
    w,
    h: GRAPH_HEIGHT,
    draw: (ctx) => {
      for (let index = 0; index < columns; index += 1) {
        const filled = Math.floor(density(index / columns) * rows);
        for (let cell = 0; cell < rows; cell += 1) {
          const fill = cell >= filled ? [255, 255, 255, 20 / 255] as Rgba : index <= lit ? BLUE_LIGHTER : [255, 255, 255, 140 / 255] as Rgba;
          ctx.fillStyle = css(multiply(fill, tint));
          ctx.fillRect(index * GRAPH_CELL, GRAPH_HEIGHT - (cell + 1) * GRAPH_CELL + 2, 4, 4);
        }
      }
    },
  };
}

function progressWidth(info: HudPieceInfo, layer: { w: number }, relativeByDefault = 1): number {
  const width = info.width || relativeByDefault;
  return flag(info.settings.use_relative_size, true) ? width * layer.w : width;
}

function defaultSongProgress(info: HudPieceInfo, context: HudPieceContext): Box {
  const w = progressWidth(info, context.layer);
  const tint = settingColour(info.settings.accent_colour, WHITE);
  const graph = flag(info.settings.show_graph, true) ? GRAPH_HEIGHT : 0;
  const times = progressTimes({
    w,
    style: { face: "venera", size: 16, colour: multiply(BLUE_LIGHTER, tint) },
    percent: true,
    scaleY: Math.abs(info.scale.y) * context.screenScale,
  });
  const h = PROGRESS_BAR + GRAPH_HEIGHT + HANDLE.h + times.h;
  const x = SAMPLE_PLAY.progress * w;
  return {
    w,
    h,
    draw: (ctx) => {
      if (graph) at(ctx, 0, h - PROGRESS_BAR - GRAPH_HEIGHT, squareGraph(w, tint));
      if (flag(info.settings.show_time, true)) at(ctx, 0, h - PROGRESS_BAR - HANDLE.h - graph - times.h, times);
      at(ctx, 0, h - PROGRESS_BAR, solid(w, PROGRESS_BAR, multiply([0, 0, 0, 0.5], tint)));
      at(ctx, 0, h - PROGRESS_BAR, solid(x, PROGRESS_BAR, multiply(BLUE_LIGHTER, tint)));
      const stem = PROGRESS_BAR + graph;
      at(ctx, x, h - stem, solid(2, stem, tint));
      at(ctx, x + 1 - HANDLE.w / 2, h - stem - HANDLE.h, solid(HANDLE.w, HANDLE.h, tint, 5));
    },
  };
}

function argonSongProgress(info: HudPieceInfo, context: HudPieceContext): Box {
  const w = progressWidth(info, context.layer);
  const tint = settingColour(info.settings.accent_colour, WHITE);
  const bar = 10;
  const times = progressTimes({
    w,
    style: { size: 18, weight: 700, colour: tint },
    percent: false,
    scaleY: Math.abs(info.scale.y) * context.screenScale,
  });
  const h = bar * 2 + times.h;
  return {
    w,
    h,
    draw: (ctx) => {
      if (flag(info.settings.show_time, true)) times.draw(ctx);
      ctx.save();
      ctx.translate(0, h - bar);
      roundedPath(ctx, 0, 0, w, bar, 5);
      ctx.clip();
      at(ctx, 0, 0, solid(w, bar, multiply([51, 51, 51, 0.3], tint)));
      at(ctx, 0, 0, solid(w * SAMPLE_PLAY.progress, bar, multiply([230, 230, 230, 1], tint), 5));
      if (flag(info.settings.show_graph, true)) {
        // Five tiers of the faintest grey, added up where the map is busy.
        ctx.globalCompositeOperation = "lighter";
        const steps = 200;
        for (let index = 0; index < steps; index += 1) {
          const tiers = Math.floor(density(index / steps) * 5) + 1;
          ctx.fillStyle = css(multiply([51, 51, 51, 0.1 * Math.min(5, tiers)], tint));
          ctx.fillRect((index / steps) * w, 0, w / steps + 0.3, bar);
        }
      }
      ctx.restore();
    },
  };
}

function legacySongProgress(): Box {
  const size = 33;
  return {
    w: size,
    h: size,
    draw: (ctx) => {
      const middle = size / 2;
      ctx.fillStyle = "rgba(255, 255, 255, 0.6)";
      ctx.beginPath();
      ctx.moveTo(middle, middle);
      ctx.arc(middle, middle, (size * 0.92) / 2, -Math.PI / 2, -Math.PI / 2 + SAMPLE_PLAY.progress * Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(middle, middle, middle - 0.75, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(middle, middle, 2, 0, Math.PI * 2);
      ctx.fill();
    },
  };
}

// ---- Hit error meters ----

async function barHitErrorMeter(info: HudPieceInfo): Promise<Box> {
  const { settings } = info;
  const barHeight = 200;
  const lineWidth = 14;
  const chevron = 8;
  const margin = 2;
  const thickness = amount(settings.judgement_line_thickness, 4);
  const marker = choice(settings.centre_marker_style, ["None", "Circle", "Line"], 1);
  const labels = choice(settings.label_style, ["None", "Icons", "Text"], 1);
  const small = (value: string): Box => ({ ...text(value, { size: 10 }), h: 12 });
  const icon = async (name: string): Promise<Box> => {
    const texture = await builtinTexture(name);
    return texture ? { w: 14, h: 14, draw: (ctx) => drawTexture(ctx, texture, 0, 0, 14, 14) } : EMPTY_BOX;
  };
  const early = labels === 1 ? await icon("hare") : labels === 2 ? small("Early") : null;
  const late = labels === 1 ? await icon("tortoise") : labels === 2 ? small("Late") : null;
  const centreX = chevron + lineWidth / 2;
  const positionOf = (offset: number) => Math.max(0, Math.min(1, (offset / WIDEST_WINDOW + 1) / 2)) * barHeight;
  const centreColour = HIT_JUDGEMENTS[0].colour;
  return {
    w: chevron + lineWidth + margin * 2,
    h: barHeight + margin * 2,
    draw: (ctx) => {
      ctx.save();
      ctx.translate(margin, margin);
      const middle = barHeight / 2;
      const centreMark = (behind: boolean) => {
        const fill = behind ? centreColour : darken(centreColour, 0.3);
        if (marker === 1) {
          const size = behind ? 8 : 4;
          at(ctx, centreX - size / 2, middle - size / 2, solid(size, size, fill, size / 2));
        } else if (marker === 2) {
          const [w, h] = behind ? [lineWidth, 8 / 3] : [lineWidth - 1.5, 8 / 3 - 1.5];
          at(ctx, centreX - w / 2, middle - h / 2, solid(w, h, fill));
        }
      };
      centreMark(true);
      if (flag(settings.colour_bar_visibility, true)) {
        for (const direction of [-1, 1]) {
          ctx.save();
          ctx.translate(centreX - 1, middle);
          ctx.scale(1, direction);
          [...HIT_JUDGEMENTS].reverse().forEach((judgement, index) => {
            const length = (judgement.window / WIDEST_WINDOW) * middle;
            if (index > 0) {
              at(ctx, 0, 0, solid(2, length, judgement.colour));
              return;
            }
            // The widest window fades out towards its end.
            const gradient = ctx.createLinearGradient(0, length * 0.8, 0, length);
            gradient.addColorStop(0, css(judgement.colour));
            gradient.addColorStop(1, css(judgement.colour, 0));
            ctx.fillStyle = gradient;
            ctx.fillRect(0, 0, 2, length);
          });
          ctx.restore();
        }
      }
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      RECENT_HITS.forEach((offset, index) => {
        // Hits fade and narrow over five seconds.
        const age = index / RECENT_HITS.length;
        const w = lineWidth * (1 - age ** 5);
        at(ctx, centreX - w / 2, positionOf(offset) - thickness / 2, faded(solid(w, thickness, judgementOf(offset).colour, thickness / 2), 0.6 * (1 - age)));
      });
      ctx.restore();
      centreMark(false);
      if (early) drawUpright(ctx, centreX, -10, early);
      if (late) drawUpright(ctx, centreX, barHeight + 10, late);
      if (flag(settings.show_moving_average, true)) {
        const y = positionOf(AVERAGE_OFFSET);
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.3;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(chevron / 2 - 1.5, y - 2.9);
        ctx.lineTo(chevron / 2 + 1.5, y);
        ctx.lineTo(chevron / 2 - 1.5, y + 2.9);
        ctx.stroke();
      }
      ctx.restore();
    },
  };
}

function legacyBarHitErrorMeter(info: HudPieceInfo): Box {
  const unit = 1.6;
  const h = 12 * unit;
  const w = WIDEST_WINDOW * unit;
  return {
    w,
    h,
    draw: (ctx) => {
      at(ctx, 0, 0, solid(w, h, [0, 0, 0, 0.6]));
      for (const judgement of [...HIT_JUDGEMENTS].reverse()) {
        const width = judgement.window * unit;
        at(ctx, (w - width) / 2, (h - 3 * unit) / 2, solid(width, 3 * unit, judgement.colour));
      }
      at(ctx, w / 2 - 0.75 * unit, 0, solid(1.5 * unit, h, WHITE));
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const lineWidth = 3 / Math.max(0.01, Math.abs(info.scale.x));
      RECENT_HITS.forEach((offset, index) => {
        const x = w / 2 + (offset / WIDEST_WINDOW / 2) * w;
        at(ctx, x - lineWidth / 2, 0, faded(solid(lineWidth, h, judgementOf(offset).colour), 0.4 * (1 - index / RECENT_HITS.length)));
      });
      ctx.restore();
      const arrow = w / 2 + (AVERAGE_OFFSET / WIDEST_WINDOW / 2) * w;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.moveTo(arrow - 5.1, 0);
      ctx.lineTo(arrow + 5.1, 0);
      ctx.lineTo(arrow, 4.8);
      ctx.fill();
    },
  };
}

function colourHitErrorMeter(settings: Record<string, unknown>): Box {
  const count = Math.max(1, Math.round(amount(settings.judgement_count, 20)));
  const spacing = amount(settings.judgement_spacing, 2);
  const square = choice(settings.judgement_shape, ["Circle", "Square"], 0) === 1;
  return column(
    Array.from({ length: count }, (_, index) => solid(8, 8, judgementOf(RECENT_HITS[index % RECENT_HITS.length]).colour, square ? 0 : 4)),
    spacing,
  );
}

// ---- Health ----

async function legacyHealth(skin: HudSkin): Promise<Box> {
  // The bar comes whole from whichever skin has its background.
  const get = (await skin.own("scorebar-bg")) ? skin.own : skin.texture;
  const [bg, marker, plainFill, firstFrame, face] = await Promise.all([
    get("scorebar-bg"), get("scorebar-marker"), get("scorebar-colour"), get("scorebar-colour-0"), get("scorebar-ki"),
  ]);
  const fill = firstFrame ?? plainFill;
  const [x, y] = marker ? [7.5 * 1.6, 7.8 * 1.6] : [3 * 1.6, 10 * 1.6];
  const end = marker ?? face;
  return {
    w: Math.max(bg?.w ?? 0, x + (fill?.w ?? 0)),
    h: Math.max(bg?.h ?? 0, y + (fill?.h ?? 0)),
    draw: (ctx) => {
      textureBox(bg).draw(ctx);
      if (!fill) return;
      const width = fill.w * SAMPLE_PLAY.health;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, width, fill.h);
      ctx.clip();
      at(ctx, x, y, textureBox(fill));
      ctx.restore();
      if (!end) return;
      ctx.save();
      if (marker) ctx.globalCompositeOperation = "lighter";
      at(ctx, x + width - end.w / 2, y + (marker ? fill.h / 2 : 0) - end.h / 2, textureBox(end));
      ctx.restore();
    },
  };
}

function defaultHealth(info: HudPieceInfo, context: HudPieceContext): Box {
  const w = (info.width || 1) * context.layer.w;
  const h = info.height || 45;
  const bar = Math.max(0, h - 40);
  return {
    w,
    h,
    draw: (ctx) => {
      at(ctx, 0, 20, solid(w, bar, BLACK));
      ctx.save();
      ctx.shadowColor = css(BLUE_DARKER, 0.6);
      // The canvas measures a shadow in screen pixels, not in the piece's units.
      const m = ctx.getTransform();
      ctx.shadowBlur = 8 * Math.hypot(m.c, m.d);
      for (let pass = 0; pass < 2; pass += 1) at(ctx, 0, 20, solid(w * SAMPLE_PLAY.health, bar, BLUE_LIGHTER));
      ctx.restore();
    },
  };
}

// ---- Rank, keys, mods ----

function defaultRank(info: HudPieceInfo): Box {
  const w = info.width || 70;
  const h = info.height || 35;
  const fit = Math.min(w / 2, h);
  const rank = colour("02b5c3");
  const letter = text("S", {
    face: "venera",
    size: 25,
    spacing: -3,
    gradient: [colour("ffe7a8"), colour("ffb800")],
    shadow: { alpha: 0.3, offset: 0.08 },
  });
  const triangles = [[6, 30, 22, 0.1], [24, 26, 18, -0.1], [40, 34, 26, 0.1], [54, 24, 16, -0.1], [15, 14, 14, -0.1], [48, 12, 12, 0.1], [33, 16, 15, 0.1]];
  return {
    w,
    h,
    draw: (ctx) => {
      ctx.save();
      ctx.translate((w - fit * 2) / 2, (h - fit) / 2);
      ctx.scale(fit / 32, fit / 32);
      roundedPath(ctx, 0, 0, 64, 32, 16);
      ctx.clip();
      at(ctx, 0, 0, solid(64, 32, rank));
      for (const [x, y, size, shade] of triangles) {
        ctx.fillStyle = css(shade > 0 ? mix(rank, WHITE, 0.06) : darken(rank, 0.08));
        ctx.beginPath();
        ctx.moveTo(x, y - size * 0.866);
        ctx.lineTo(x + size / 2, y);
        ctx.lineTo(x - size / 2, y);
        ctx.fill();
      }
      at(ctx, (64 - letter.w) / 2, (32 - 30) / 2 + 5, letter);
      ctx.restore();
    },
  };
}

const keyPresses = (index: number) => 318 + ((index * 53) % 97);
const isHeld = (index: number, keyCount: number) => index === Math.min(1, keyCount - 1);

// How a piece's own turn leaves text that lazer keeps upright.
function onItsSide(rotation: number): boolean {
  const turned = Math.abs(rotation) % 180;
  return turned > 6 && turned < 174;
}

function argonKeys(info: HudPieceInfo, keyCount: number): Box {
  const [w, h] = [52.5, 45];
  const centred = onItsSide(info.rotation);
  return row(Array.from({ length: keyCount }, (_, index) => {
    const held = isHeld(index, keyCount);
    const name = text(`B${index + 1}`, { size: 15, weight: 700, colour: held ? WHITE : BLUE_0 });
    const count = text(String(keyPresses(index)), { size: 21, weight: 700 });
    const content: Box = {
      w: centred ? 35 : w,
      h: centred ? w : 35,
      draw: (ctx) => {
        const x = (box: Box) => (centred ? (35 - box.w) / 2 : 0);
        at(ctx, x(name), 0, name);
        at(ctx, x(count), (centred ? w : 35) - 21, count);
      },
    };
    return {
      w,
      h,
      draw: (ctx) => {
        at(ctx, 0, held ? 4 : 0, faded(solid(w, 6, WHITE, 3), held ? 1 : 0.5));
        drawUpright(ctx, w / 2, 10 + 17.5, content);
      },
    };
  }), 2);
}

async function defaultKeys(keyCount: number): Promise<Box> {
  const button = await builtinTexture("key-up", 2);
  if (!button) return EMPTY_BOX;
  return row(Array.from({ length: keyCount }, (_, index) => {
    const tint: Rgba = isHeld(index, keyCount) ? [169, 169, 169, 1] : WHITE;
    const name = numeric(`B${index + 1}`, 12, tint);
    const count = text(String(keyPresses(index)), { size: 16, colour: tint });
    return {
      w: button.w,
      h: button.h,
      draw: (ctx) => {
        textureBox(button).draw(ctx);
        at(ctx, (button.w - name.w) / 2, button.h * 0.25 - name.h / 2, name);
        at(ctx, (button.w - count.w) / 2, button.h * 0.75 - count.h / 2, count);
      },
    };
  }));
}

async function legacyKeys(skin: HudSkin, keyCount: number): Promise<Box> {
  const [background, key] = await Promise.all([skin.texture("inputoverlay-background"), skin.texture("inputoverlay-key")]);
  const tint = skin.inputOverlayText ?? BLACK;
  const size = 46;
  const counts = await Promise.all(Array.from({ length: keyCount }, (_, index) => skinText(skin, "scoreentry", String(keyPresses(index)), { colour: tint })));
  const keys = column(counts.map((count, index) => {
    const held = isHeld(index, keyCount);
    return {
      w: size,
      h: size,
      draw: (ctx) => {
        ctx.save();
        ctx.translate(size / 2, size / 2);
        if (held) ctx.scale(0.8, 0.8);
        if (key) drawTexture(ctx, key, -key.w / 2, -key.h / 2, key.w, key.h, held ? colour(index < 2 ? "ffde00" : "f8009e") : undefined);
        drawUpright(ctx, 0, 0, count);
        ctx.restore();
      },
    };
  }), 1.2);
  return {
    w: size,
    h: keys.h + 7.35,
    draw: (ctx) => {
      if (background) {
        ctx.save();
        ctx.translate(size + 1, 0);
        ctx.rotate(Math.PI / 2);
        ctx.scale(1.05, 1);
        textureBox(background).draw(ctx);
        ctx.restore();
      }
      at(ctx, 0, 7.35, keys);
    },
  };
}

function flowKeys(info: HudPieceInfo, keyCount: number): Box {
  const h = info.height || 200;
  const named = flag(info.settings.show_trigger_name, true);
  const tint = settingColour(info.settings.accent_colour, WHITE);
  const flow = h - (named ? 14 : 0);
  return row(Array.from({ length: keyCount }, (_, index) => {
    const held = isHeld(index, keyCount);
    const name = text(`B${index + 1}`, { size: 15, weight: 700, colour: held ? WHITE : BLUE_0 });
    const bars = held ? [[0, 0.2], [0.55, 0.1]] : [[0.16 + (index % 3) * 0.13, 0.1], [0.62 + (index % 2) * 0.1, 0.12]];
    return {
      w: 52.5,
      h,
      draw: (ctx) => {
        for (const [from, length] of bars) {
          const top = Math.max(0, (1 - from - length) * flow);
          const fade = Math.min(1, top / 60 + 0.2);
          at(ctx, 0, top, faded(solid(52.5, Math.max(6, length * flow), tint, 3), fade));
        }
        if (named) drawUpright(ctx, 52.5 / 2, h - 7.5, name);
      },
    };
  }), 2);
}

async function modDisplay(): Promise<Box> {
  const [plate, icon] = await Promise.all([modPlate(), builtinTexture("mod-mirror")]);
  const purple = colour("8c66ff");
  const size = 80;
  const mark = mix(BLACK, purple, 0.1);
  const badge: Box = {
    w: size,
    h: size,
    draw: (ctx) => {
      if (plate) {
        const h = (plate.h / plate.w) * size;
        drawTexture(ctx, plate, 0, (size - h) / 2, size, h, purple);
      }
      if (icon) {
        const fit = Math.min(((131 / 135) * size) / icon.w, ((92 / 135) * size) / icon.h);
        drawTexture(ctx, icon, (size - icon.w * fit) / 2, (size - icon.h * fit) / 2, icon.w * fit, icon.h * fit, mark);
      }
    },
  };
  return scaled(badge, 0.6);
}

function modPlate() {
  return builtinTexture("../lazer-results/mod-icon");
}

// ---- Player ----

async function playerAvatar(info: HudPieceInfo): Promise<Box> {
  const texture = await builtinTexture("avatar-guest");
  const w = info.width || 80;
  const h = info.height || 80;
  const side = Math.max(w, h);
  return {
    w,
    h,
    draw: (ctx) => {
      roundedPath(ctx, 0, 0, w, h, amount(info.settings.corner_radius, 0.25) * 80);
      ctx.clip();
      if (texture) drawTexture(ctx, texture, (w - side) / 2, (h - side) / 2, side, side);
    },
  };
}

const LEADERBOARD_ROWS = [
  { name: "Player 1", score: 912_406, accuracy: 0.9961, combo: 1480, tracked: false },
  { name: "Player 2", score: 803_177, accuracy: 0.9893, combo: 1122, tracked: false },
  { name: SAMPLE_PLAY.player, score: SAMPLE_PLAY.score, accuracy: SAMPLE_PLAY.accuracy, combo: SAMPLE_PLAY.longestCombo, tracked: true },
  { name: "Player 3", score: 541_980, accuracy: 0.9702, combo: 603, tracked: false },
];

async function leaderboard(info: HudPieceInfo): Promise<Box> {
  const avatar = await builtinTexture("avatar-guest");
  const [panel, shear] = [38, 0.2];
  const offset = panel * shear + 10;
  const w = Math.max(info.width || 260 + offset, offset + 101);
  const h = Math.max(info.height || 300, panel);
  const right = Math.max(0, w - 77 - panel / 2);
  const line = (entry: typeof LEADERBOARD_ROWS[number], position: number): Box => {
    const wide = position === 1 || entry.tracked;
    const base = colour(position === 1 ? "99eb47" : entry.tracked ? "ebc247" : "2e576b");
    const left = wide ? 77 : 57;
    const total = left + right;
    const rank = text(`#${position}`, { size: 14, weight: 600 });
    const name = text(entry.name, { size: 14, weight: 600 });
    const accuracy = text(accuracyText(entry.accuracy), { size: 12, weight: 600 });
    const score = text(entry.score.toLocaleString("en-US"), { size: 16 });
    const combo = text(`${entry.combo}x`, { size: 12, weight: 600 });
    return {
      w,
      h: panel,
      draw: (ctx) => {
        ctx.translate(offset + (wide ? 0 : 20), 0);
        ctx.transform(1, 0, -shear, 1, 0, 0);
        const upright = (x: number, y: number, box: Box) => at(ctx, x + shear * y, y, {
          ...box,
          draw: (inner) => {
            inner.transform(1, 0, shear, 1, 0, 0);
            box.draw(inner);
          },
        });
        ctx.save();
        roundedPath(ctx, 0, 0, total, panel, 10);
        ctx.clip();
        ctx.fillStyle = verticalGradient(ctx, panel, [...base.slice(0, 3), 0.2] as Rgba, [...base.slice(0, 3), 0.5] as Rgba);
        ctx.fillRect(0, 0, left, panel);
        ctx.fillStyle = verticalGradient(ctx, panel, [...base.slice(0, 3), 0.1] as Rgba, [...base.slice(0, 3), 0.3] as Rgba);
        ctx.fillRect(left, 0, right, panel);
        ctx.restore();
        ctx.strokeStyle = verticalGradient(ctx, panel, [...base.slice(0, 3), 0.2] as Rgba, base);
        ctx.lineWidth = 2;
        roundedPath(ctx, 1, 1, total - 2, panel - 2, 9);
        ctx.stroke();
        upright(left - 57 + (57 - 15.2 - rank.w) / 2, (panel - 14) / 2, rank);
        ctx.save();
        const side = panel - 2.6;
        roundedPath(ctx, left - panel / 2 + 1.3, 1.3, side, side, 10);
        ctx.clip();
        ctx.fillStyle = "#1a1a1a";
        ctx.fillRect(left - panel / 2, 0, panel, panel);
        if (avatar) {
          ctx.translate(left, panel / 2);
          ctx.transform(1, 0, shear, 1, 0, 0);
          drawTexture(ctx, avatar, -side * 0.55, -side * 0.55, side * 1.1, side * 1.1);
        }
        ctx.restore();
        if (right < 50) return;
        const [textLeft, textRight] = [left + panel / 2 + 4, total - 20];
        upright(textLeft, 5, name);
        upright(textLeft, panel - 5 - 16, score);
        if (right < 150) return;
        upright(textRight - accuracy.w, 5 + 2, accuracy);
        upright(textRight - combo.w, panel - 5 - 12, combo);
      },
    };
  };
  const rows = column(LEADERBOARD_ROWS.map((entry, index) => line(entry, index + 1)), 2.5);
  return {
    w,
    h,
    draw: (ctx) => {
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.clip();
      rows.draw(ctx);
    },
  };
}

// ---- Beatmap text ----

const ATTRIBUTES: ReadonlyArray<{ name: string; label: string; value: (keyCount: number) => string }> = [
  { name: "CircleSize", label: "Circle Size", value: (keyCount) => String(keyCount) },
  { name: "HPDrain", label: "HP Drain", value: () => "7.5" },
  { name: "Accuracy", label: "Accuracy", value: () => "8" },
  { name: "ApproachRate", label: "Approach Rate", value: () => "5" },
  { name: "StarRating", label: "Star Rating", value: () => "5.43" },
  { name: "Title", label: "Title", value: () => SAMPLE_PLAY.title },
  { name: "Artist", label: "Artist", value: () => SAMPLE_PLAY.artist },
  { name: "DifficultyName", label: "Difficulty", value: () => SAMPLE_PLAY.difficulty },
  { name: "Creator", label: "Creator", value: () => SAMPLE_PLAY.creator },
  { name: "Length", label: "Length", value: () => clock(SAMPLE_PLAY.lengthMs).padStart(5, "0") },
  { name: "RankedStatus", label: "Beatmap Status", value: () => "Ranked" },
  { name: "BPM", label: "BPM", value: () => "180" },
  { name: "Source", label: "Source", value: () => SAMPLE_PLAY.source },
  { name: "MaxPP", label: "Max PP", value: () => "448" },
];

export function beatmapAttributeText(settings: Record<string, unknown>, keyCount: number): string {
  const own = ATTRIBUTES[choice(settings.attribute, ATTRIBUTES.map((attribute) => attribute.name), 4)] ?? ATTRIBUTES[4];
  const template = typeof settings.template === "string" ? settings.template : "{Label}: {Value}";
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => {
    if (name === "Label") return own.label;
    if (name === "Value") return own.value(keyCount);
    return ATTRIBUTES.find((attribute) => attribute.name === name)?.value(keyCount) ?? whole;
  });
}

// ---- The pieces ----

type Builder = (info: HudPieceInfo, context: HudPieceContext) => HudPiece | Promise<HudPiece>;

const plain = (build: (info: HudPieceInfo, context: HudPieceContext) => Box | Promise<Box>): Builder => (
  async (info, context) => ({ box: await build(info, context) })
);

const paddedScore = String(SAMPLE_PLAY.score).padStart(6, "0");

// A mania combo counter not anchored to the middle always sits at the top of a
// downscrolling stage, whichever edge it was stored against.
const comboPlace = (info: HudPieceInfo): HudPiece["move"] => (
  info.anchor & 2 ? undefined : { anchor: (info.anchor & ~4) | 1, position: { x: info.position.x, y: Math.abs(info.position.y) } }
);

export const HUD_PIECES: Record<string, Builder> = {
  // Skins' own number fonts.
  LegacyScoreCounter: async (_, { skin }) => ({ box: await skinText(skin, "score", paddedScore, { fixed: true }), margin: { left: 10, right: 10 } }),
  LegacyAccuracyCounter: async ({ settings }, { skin }) => ({
    box: await skinText(skin, "score", accuracyText(accuracyShown(settings)), { fixed: true }),
    margin: { left: 17, right: 17, top: 9, bottom: 9 },
  }),
  LegacyPerformancePointsCounter: plain((_, { skin }) => skinText(skin, "score", `${SAMPLE_PLAY.pp}p`)),
  LegacyManiaComboCounter: async (info, { skin }) => ({ box: await skinText(skin, "combo", String(SAMPLE_PLAY.combo)), move: comboPlace(info) }),
  LegacyDefaultComboCounter: async (_, { skin }) => ({
    box: await skinText(skin, "combo", `${SAMPLE_PLAY.combo}x`),
    margin: { left: 10, right: 10, top: 10, bottom: 10 },
  }),
  LegacyHealthDisplay: plain((_, { skin }) => legacyHealth(skin)),
  LegacySongProgress: plain(legacySongProgress),
  LegacyRankDisplay: plain(async (_, { skin }) => textureBox(await skin.texture("ranking-S-small"))),
  LegacyKeyCounterDisplay: plain((_, { skin, keyCount }) => legacyKeys(skin, keyCount)),
  LegacyBarHitErrorMeter: plain(legacyBarHitErrorMeter),

  // lazer's first set.
  DefaultScoreCounter: plain(() => numeric(paddedScore, 40, BLUE_LIGHTER, true)),
  DefaultAccuracyCounter: plain(({ settings }) => numeric(accuracyText(accuracyShown(settings)), 20, BLUE_LIGHTER, true)),
  DefaultComboCounter: plain(() => numeric(`${SAMPLE_PLAY.combo}x`, 20, BLUE_LIGHTER)),
  LongestComboCounter: plain(() => row([
    numeric(`${SAMPLE_PLAY.longestCombo}x`, 20, YELLOW_LIGHTER),
    column([numeric("longest", 8, YELLOW_LIGHTER), pad(numeric("combo", 8, YELLOW_LIGHTER), { bottom: 3 })]),
  ], 2, "bottom")),
  PerformancePointsCounter: plain(() => numeric(String(SAMPLE_PLAY.pp), 40, WHITE)),
  TrianglesPerformancePointsCounter: plain(() => withUnit(String(SAMPLE_PLAY.pp), "pp", BLUE_LIGHTER, 1.5)),
  TrianglesUnstableRateCounter: plain(() => row([
    numeric(String(SAMPLE_PLAY.unstableRate), 16, BLUE_LIGHTER, true),
    pad(numeric("UR", 8, BLUE_LIGHTER, true), { bottom: 1.5 }),
  ], 2, "bottom")),
  BPMCounter: plain(() => withUnit("180", "BPM", BLUE_LIGHTER, 2)),
  ClicksPerSecondCounter: plain(() => row([
    numeric(String(SAMPLE_PLAY.clicksPerSecond), 16, BLUE_LIGHTER, true),
    column([numeric("clicks", 6, BLUE_LIGHTER), pad(numeric("/sec", 6, BLUE_LIGHTER), { bottom: 3 })]),
  ], 2, "bottom")),
  DefaultHealthDisplay: plain(defaultHealth),
  DefaultSongProgress: plain(defaultSongProgress),
  DefaultRankDisplay: plain(defaultRank),
  DefaultKeyCounterDisplay: plain((_, { keyCount }) => defaultKeys(keyCount)),
  JudgementCounterDisplay: plain(({ settings }) => {
    const down = vertical(settings);
    const named = flag(settings.show_judgement_names, true);
    const counters = countedJudgements(settings).map((judgement) => {
      const count = numeric(String(judgement.count), 16, judgement.colour, true);
      const name = numeric(judgement.name, 8, judgement.colour);
      if (!named) return count;
      return down ? column([count, name]) : row([count, name], 0, "bottom");
    });
    return down ? column(counters, 10) : row(counters, 10);
  }),

  // Argon.
  ArgonScoreCounter: plain(({ settings }) => argonNumber(settings, String(SAMPLE_PLAY.score), "SCORE", 6)),
  ArgonComboCounter: plain(({ settings }) => argonNumber(settings, `${SAMPLE_PLAY.combo}x`, "COMBO", 0, "left")),
  ArgonManiaComboCounter: async (info) => ({
    box: await argonNumber(info.settings, String(SAMPLE_PLAY.combo), "COMBO", 0, "left"),
    move: comboPlace(info),
  }),
  ArgonPerformancePointsCounter: plain(({ settings }) => argonNumber(settings, String(SAMPLE_PLAY.pp), "PP", 3)),
  ArgonUnstableRateCounter: plain(({ settings }) => argonNumber(settings, String(SAMPLE_PLAY.unstableRate), "UR", 3)),
  ArgonAccuracyCounter: plain(async ({ settings }) => {
    const { opacity, labelled } = argonSettings(settings);
    const [whole, fraction] = accuracyText(accuracyShown(settings)).replace("%", "").split(".");
    const label = labelled ? ARGON_LABEL_HEIGHT : 0;
    const [large, small, percent] = await Promise.all([
      argonCounter(whole, { template: "###", label: labelled ? "ACCURACY" : null, align: "right", opacity }),
      argonCounter(`.${fraction}`, { template: ".##", align: "left", opacity }),
      argonCounter("%", { template: "#", align: "left", opacity }),
    ]);
    return row([large, scaled(pad(small, { top: label * 2 + 4 }), 0.5), pad(percent, { top: label })]);
  }),
  ArgonJudgementCounterDisplay: plain(async ({ settings }) => {
    const { opacity, labelled } = argonSettings(settings);
    const down = vertical(settings);
    const judgements = countedJudgements(settings);
    const longest = Math.max(2, ...judgements.map((judgement) => String(judgement.count).length));
    const counters = await Promise.all(judgements.map((judgement) => {
      const count = String(judgement.count);
      return argonCounter(count, {
        template: "#".repeat(down ? longest : Math.max(2, count.length)),
        label: labelled ? judgement.name.toUpperCase() : null,
        align: "left",
        opacity,
        labelColour: judgement.colour,
        textColour: labelled ? WHITE : judgement.colour,
      });
    }));
    return down ? column(counters, 16) : row(counters, 16);
  }),
  ArgonSongProgress: plain(argonSongProgress),
  ArgonHealthDisplay: plain((info, { layer }) => {
    const width = info.width || 0.98;
    return argonHealthBar(
      flag(info.settings.use_relative_size, true) ? width * layer.w : width,
      amount(info.settings.bar_height, 20),
      SAMPLE_PLAY.health,
    );
  }),
  ArgonKeyCounterDisplay: plain((info, { keyCount }) => argonKeys(info, keyCount)),
  FlowKeyCounterDisplay: plain((info, { keyCount }) => flowKeys(info, keyCount)),
  ArgonWedgePiece: (info) => {
    const w = info.width || 400;
    const h = info.height || 100;
    const tint = settingColour(info.settings.accent_colour, BLUE);
    return {
      shear: flag(info.settings.invert_shear, false) ? -0.8 : 0.8,
      box: {
        w,
        h,
        draw: (ctx) => {
          ctx.fillStyle = verticalGradient(ctx, h, multiply(tint, [255, 255, 255, 0]), multiply(tint, [255, 255, 255, 0.25]));
          roundedPath(ctx, 0, 0, w, h, 10);
          ctx.fill();
        },
      },
    };
  },

  // Hit error.
  BarHitErrorMeter: plain(barHitErrorMeter),
  ColourHitErrorMeter: plain(({ settings }) => colourHitErrorMeter(settings)),

  // Player, map and decoration.
  PlayerAvatar: plain(playerAvatar),
  PlayerName: plain(({ settings }) => text(SAMPLE_PLAY.player, { size: 40, ...fontSettings(settings) })),
  PlayerFlag: plain(async (info) => {
    const texture = await builtinTexture("flag-unknown");
    const [w, h] = [info.width || 40, info.height || 40 / 1.4];
    return { w, h, draw: (ctx) => { if (texture) drawTexture(ctx, texture, 0, 0, w, h); } };
  }),
  PlayerTeamFlag: plain((info) => {
    // Nobody's team in particular.
    const [w, h] = [info.width || 40, info.height || 20];
    return {
      w,
      h,
      draw: (ctx) => {
        ctx.fillStyle = verticalGradient(ctx, h, colour("7a8394"), colour("565e6e"));
        roundedPath(ctx, 0, 0, w, h, h / 8);
        ctx.fill();
      },
    };
  }),
  DrawableGameplayLeaderboard: plain(leaderboard),
  // lazer keeps it hidden while a replay is watched, and while nobody spectates.
  SpectatorList: () => ({ box: EMPTY_BOX }),
  SkinnableModDisplay: plain(modDisplay),
  BeatmapAttributeText: plain(({ settings }, { keyCount }) => text(beatmapAttributeText(settings, keyCount), { size: 40, ...fontSettings(settings) })),
  TextElement: plain(({ settings }) => (
    text(typeof settings.text === "string" ? settings.text : "Circles!", { size: 40, ...fontSettings(settings) })
  )),
  BoxElement: plain((info) => {
    const [w, h] = [info.width || 400, info.height || 80];
    return faded(
      solid(w, h, settingColour(info.settings.accent_colour, WHITE), amount(info.settings.corner_radius, 0.25) * Math.min(w, h)),
      amount(info.settings.opacity, 1),
    );
  }),
  BigBlackBox: plain((info) => {
    const [w, h] = [info.width || 250, info.height || 250];
    const words = text("Big Black Box", { size: 40 });
    return {
      w,
      h,
      draw: (ctx) => {
        roundedPath(ctx, 0, 0, w, h, 20);
        ctx.clip();
        at(ctx, 0, 0, solid(w, h, [0, 0, 0, amount(info.settings.opacity ?? info.settings.box_alpha, 1)]));
        at(ctx, (w - words.w) / 2, (h - words.h) / 2, words);
      },
    };
  }),
  SkinnableSprite: plain(async ({ settings }, { skin }) => {
    const name = typeof settings.sprite_name === "string" ? settings.sprite_name : "";
    return faded(textureBox(name ? await skin.texture(name) : null), amount(settings.opacity, 1));
  }),
};
