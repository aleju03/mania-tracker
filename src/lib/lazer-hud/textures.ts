import type { OskArchive } from "../replay-skin-import";
import { css, type Box, type Rgba } from "./box";

// The images HUD pieces draw: the skin's own, lazer's classic skin where the
// skin has none, and the few textures lazer's own pieces are made of.

export interface HudTexture {
  image: HTMLImageElement;
  // In HUD units: an @2x file is half its pixel size.
  w: number;
  h: number;
}

const loaded = new Map<string, Promise<HTMLImageElement | null>>();

function decode(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

export async function builtinTexture(name: string, scale = 1): Promise<HudTexture | null> {
  const src = `/images/lazer-hud/${name}.png`;
  let pending = loaded.get(src);
  if (!pending) {
    pending = decode(src);
    loaded.set(src, pending);
  }
  const image = await pending;
  return image && { image, w: image.naturalWidth / scale, h: image.naturalHeight / scale };
}

// What of lazer's classic skin ships with the site, for skins that leave it out.
const CLASSIC = new Set([
  ..."0123456789".split("").flatMap((digit) => [`score-${digit}`, `scoreentry-${digit}`]),
  "score-comma", "score-dot", "score-percent", "score-pp", "score-x",
  "scorebar-bg", "scorebar-colour", "scorebar-marker",
  "inputoverlay-background", "inputoverlay-key", "ranking-S-small",
]);

export interface HudSkin {
  scorePrefix: string;
  scoreOverlap: number;
  comboPrefix: string;
  comboOverlap: number;
  comboPosition: number | null;
  inputOverlayText: Rgba | null;
  // The skin's own file, or null.
  own: (name: string) => Promise<HudTexture | null>;
  // The skin's own file, or the classic skin's.
  texture: (name: string) => Promise<HudTexture | null>;
  dispose: () => void;
}

export function readHudSkin(archive: OskArchive, ini: string, keyCount: number): HudSkin {
  const root = skinRoot(archive);
  const cache = new Map<string, Promise<HudTexture | null>>();
  const urls: string[] = [];
  const read = async (path: string, scale: number): Promise<HudTexture | null> => {
    const file = archive.lookup.get(root + path) ?? archive.lookup.get(path);
    if (!file) return null;
    const url = URL.createObjectURL(new Blob([await file.async("arraybuffer")]));
    urls.push(url);
    const image = await decode(url);
    return image && { image, w: image.naturalWidth / scale, h: image.naturalHeight / scale };
  };
  // The order lazer looks in: the name with any @2x taken off it, first as an
  // @2x file, then plain. A name can carry its extension or leave it out.
  const lookUp = async (name: string): Promise<HudTexture | null> => {
    const clean = name.replace(/\\/g, "/").replace(/@2x/gi, "").toLowerCase();
    const extension = /\.(png|jpe?g)$/.exec(clean)?.[0];
    const stem = extension ? clean.slice(0, -extension.length) : clean;
    for (const [suffix, scale] of [["@2x", 2], ["", 1]] as const) {
      for (const ext of extension ? [extension] : [".png", ".jpg", ".jpeg"]) {
        const found = await read(`${stem}${suffix}${ext}`, scale);
        if (found) return found;
      }
    }
    return null;
  };
  const own = (name: string) => {
    let pending = cache.get(name);
    if (!pending) {
      pending = lookUp(name);
      cache.set(name, pending);
    }
    return pending;
  };
  const settings = readIni(ini, keyCount);
  return {
    ...settings,
    own,
    texture: async (name) => {
      const mine = await own(name);
      if (mine || !CLASSIC.has(name)) return mine;
      const src = `/images/default-skin/${name}@2x.png`;
      const pending = loaded.get(src) ?? decode(src);
      loaded.set(src, pending);
      const image = await pending;
      return image && { image, w: image.naturalWidth / 2, h: image.naturalHeight / 2 };
    },
    dispose: () => urls.forEach((url) => URL.revokeObjectURL(url)),
  };
}

// The folder skin.ini sits in, when the archive wraps the skin in one.
function skinRoot(archive: OskArchive): string {
  const path = [...archive.lookup.keys()].filter((name) => /(^|\/)skin\.ini$/.test(name)).sort((a, b) => a.length - b.length)[0] ?? "";
  return path.slice(0, path.length - "skin.ini".length);
}

function readIni(ini: string, keyCount: number) {
  const values = new Map<string, string>();
  let section = "";
  let mania = new Map<string, string>();
  let comboPosition: number | null = null;
  const closeBlock = () => {
    if (section === "mania" && Number(mania.get("keys")) === keyCount && comboPosition == null) {
      const position = Number.parseFloat(mania.get("comboposition") ?? "");
      if (Number.isFinite(position)) comboPosition = position * 1.6;
    }
    mania = new Map();
  };
  for (const raw of ini.split(/\r?\n/)) {
    const line = raw.replace(/\/\/.*$/, "").trim();
    const header = /^\[(.+)\]$/.exec(line);
    if (header) {
      closeBlock();
      section = header[1].trim().toLowerCase();
      continue;
    }
    const split = line.indexOf(":");
    if (split < 0) continue;
    const key = line.slice(0, split).trim().toLowerCase();
    const value = line.slice(split + 1).trim();
    if (section === "mania") mania.set(key, value);
    else values.set(`${section}.${key}`, value);
  }
  closeBlock();
  const number = (key: string) => Number.parseFloat(values.get(key) ?? "") || 0;
  const overlay = values.get("colours.inputoverlaytext")?.split(",").map(Number);
  return {
    scorePrefix: values.get("fonts.scoreprefix") || "score",
    scoreOverlap: number("fonts.scoreoverlap"),
    comboPrefix: values.get("fonts.comboprefix") || "score",
    comboOverlap: number("fonts.combooverlap"),
    comboPosition,
    inputOverlayText: overlay && overlay.length >= 3 && overlay.every(Number.isFinite)
      ? [overlay[0], overlay[1], overlay[2], 1] as Rgba
      : null,
  };
}

const GLYPH_FILES: Record<string, string> = { ",": "comma", ".": "dot", "%": "percent", p: "pp" };
const NEVER_FIXED = new Set([",", ".", "%", "x", "p"]);

// Text in a skin's number font. "p" stands for the pp suffix, one image. Fixed
// width gives every digit the 5's width, which is how score counters sit still.
export async function skinText(
  skin: HudSkin,
  font: "score" | "combo" | "scoreentry",
  value: string,
  options: { fixed?: boolean; colour?: Rgba } = {},
): Promise<Box> {
  const prefix = font === "score" ? skin.scorePrefix : font === "combo" ? skin.comboPrefix : "scoreentry";
  const overlap = font === "score" ? skin.scoreOverlap : font === "combo" ? skin.comboOverlap : 1;
  // Glyph by glyph, so a skin without a pp image gets the classic one beside its
  // own digits, as in game.
  const glyph = (char: string) => skin.texture(`${prefix}-${GLYPH_FILES[char] ?? char}`);
  const cell = options.fixed ? (await glyph("5"))?.w ?? null : null;
  const placed: Array<{ texture: HudTexture; x: number }> = [];
  let x = 0;
  let h = 0;
  for (const char of value) {
    const texture = await glyph(char);
    if (!texture) continue;
    if (placed.length > 0) x -= overlap;
    const width = cell != null && !NEVER_FIXED.has(char) ? cell : texture.w;
    placed.push({ texture, x: x + (width - texture.w) / 2 });
    x += width;
    h = Math.max(h, texture.h);
  }
  return {
    w: Math.max(0, x),
    h,
    draw: (ctx) => {
      for (const { texture, x: left } of placed) drawTexture(ctx, texture, left, 0, texture.w, texture.h, options.colour);
    },
  };
}

export function drawTexture(
  ctx: CanvasRenderingContext2D,
  texture: HudTexture,
  x: number,
  y: number,
  w: number,
  h: number,
  colour?: Rgba,
): void {
  if (w <= 0 || h <= 0) return;
  ctx.drawImage(colour ? tinted(texture.image, colour) : texture.image, x, y, w, h);
}

const tints = new WeakMap<HTMLImageElement, Map<string, HTMLCanvasElement>>();

// The image multiplied by a colour, as a drawable's Colour does.
function tinted(image: HTMLImageElement, colour: Rgba): CanvasImageSource {
  if (colour.every((channel, index) => channel === (index === 3 ? 1 : 255))) return image;
  const key = css(colour);
  let byColour = tints.get(image);
  if (!byColour) tints.set(image, byColour = new Map());
  const known = byColour.get(key);
  if (known) return known;
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth || 1;
  canvas.height = image.naturalHeight || 1;
  const ctx = canvas.getContext("2d");
  if (!ctx) return image;
  ctx.drawImage(image, 0, 0);
  ctx.globalCompositeOperation = "multiply";
  ctx.fillStyle = css([colour[0], colour[1], colour[2], 1]);
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = "destination-in";
  ctx.globalAlpha = colour[3];
  ctx.drawImage(image, 0, 0);
  byColour.set(key, canvas);
  return canvas;
}

export function textureBox(texture: HudTexture | null, colour?: Rgba): Box {
  if (!texture) return { w: 0, h: 0, draw: () => {} };
  return { w: texture.w, h: texture.h, draw: (ctx) => drawTexture(ctx, texture, 0, 0, texture.w, texture.h, colour) };
}
