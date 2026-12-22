import { css, type Box, type Rgba } from "./box";

// Text the way lazer sets it. Its fonts are pre-rendered at 100 units, where a
// "size 20" font is a 20 unit tall line; EM is what that comes to for the same
// typefaces as web fonts, and BASELINE where the letters stand in the line.
// Both measured against lazer's font files.

export type Typeface = "venera" | "torus" | "inter";

const FACES: Record<Typeface, { family: string; em: number; baseline: number }> = {
  venera: { family: "Venera", em: 1, baseline: 0.75 },
  torus: { family: "Torus", em: 0.825, baseline: 0.84 },
  inter: { family: "\"Inter HUD\"", em: 0.82, baseline: 0.8 },
};

// Per 100 units: ink width, left bearing, advance. lazer's counters space their
// digits by these, so they are not left to the web font's own rounding.
const VENERA: Record<string, [ink: number, left: number, advance: number]> = {
  " ": [93, -31, 31],
  "!": [13, 8, 29],
  "\"": [33, 8, 48],
  "#": [70, 5, 79],
  "$": [86, 5, 94],
  "%": [99, 3, 106],
  "&": [88, 6, 97],
  "'": [11, 8, 26],
  "(": [21, 5, 30],
  ")": [21, 4, 30],
  "*": [44, 5, 53],
  "+": [62, 4, 71],
  ",": [19, 4, 30],
  "-": [38, 8, 54],
  ".": [13, 8, 28],
  "/": [49, 2, 55],
  "0": [91, 5, 102],
  "1": [32, 2, 43],
  "2": [81, 5, 91],
  "3": [79, 6, 91],
  "4": [92, 3, 98],
  "5": [83, 5, 92],
  "6": [85, 8, 97],
  "7": [80, 2, 85],
  "8": [83, 6, 94],
  "9": [85, 5, 97],
  ":": [13, 8, 28],
  ";": [19, 5, 33],
  "<": [46, 3, 56],
  "=": [62, 8, 77],
  ">": [46, 7, 56],
  "?": [63, 3, 69],
  "@": [95, 6, 105],
  "A": [96, 2, 101],
  "B": [86, 9, 100],
  "C": [87, 5, 97],
  "D": [89, 9, 103],
  "E": [87, 5, 99],
  "F": [83, 8, 94],
  "G": [87, 5, 99],
  "H": [85, 9, 102],
  "I": [12, 9, 29],
  "J": [66, 2, 76],
  "K": [84, 9, 93],
  "L": [78, 8, 88],
  "M": [102, 9, 119],
  "N": [90, 9, 107],
  "O": [96, 5, 106],
  "P": [85, 9, 97],
  "Q": [96, 5, 106],
  "R": [86, 9, 100],
  "S": [86, 5, 95],
  "T": [82, 1, 85],
  "U": [84, 8, 100],
  "V": [95, 2, 99],
  "W": [139, 2, 144],
  "X": [88, 1, 89],
  "Y": [93, 0, 94],
  "Z": [81, 5, 91],
};
// The site's Venera is a lighter cut than the bold one lazer sets its counters
// in. This outline, per 100 units, makes up the difference.
const VENERA_BOLDEN = 2.3;
// Counters give every digit the width of this letter.
const FIXED_WIDTH_REFERENCE = VENERA.M[0];
const NEVER_FIXED = new Set([".", ",", ":", " "]);

export interface TextStyle {
  size: number;
  face?: Typeface;
  weight?: number;
  colour?: Rgba;
  // Top and bottom colours, over colour.
  gradient?: [Rgba, Rgba];
  fixed?: boolean;
  spacing?: number;
  shadow?: { alpha: number; offset: number } | null;
}

// lazer's default for its own text.
const DEFAULT_SHADOW = { alpha: 0.2, offset: 0.06 };

let fontsReady: Promise<void> | null = null;

// The canvas draws whatever font is loaded at that moment, so every face is
// loaded first. Inter is only fetched for the skins that set text in it.
export function loadHudFonts(options: { inter: boolean }): Promise<void> {
  fontsReady ??= Promise.all([
    ...[300, 400, 600, 800].map((weight) => document.fonts.load(`${weight} 20px Torus`)),
    document.fonts.load("500 20px Venera"),
  ]).then(() => undefined, () => undefined);
  if (!options.inter) return fontsReady;
  return fontsReady.then(async () => {
    if ([...document.fonts].some((font) => font.family.includes("Inter HUD"))) return;
    const inter = new FontFace("Inter HUD", "url(/fonts/Inter-Latin.woff2)", { weight: "300 700" });
    await inter.load().then((font) => document.fonts.add(font), () => undefined);
  });
}

let measuring: CanvasRenderingContext2D | null = null;
function measureContext(): CanvasRenderingContext2D {
  measuring ??= document.createElement("canvas").getContext("2d");
  if (!measuring) throw new Error("Canvas 2D is not available.");
  return measuring;
}

function fontOf({ face = "torus", weight = 400, size }: TextStyle): string {
  const { family, em } = FACES[face];
  // The site's Torus calls its bold cut 800.
  const cut = face === "venera" ? 500 : face === "torus" && weight >= 700 ? 800 : weight;
  // Anything the typeface lacks (Japanese titles, stars) comes from the system,
  // as lazer takes it from Noto.
  return `${cut} ${size * em}px ${family}, sans-serif`;
}

export function text(value: string, style: TextStyle): Box {
  const { size, face = "torus", colour = [255, 255, 255, 1], gradient, fixed = false, spacing = 0, shadow = DEFAULT_SHADOW } = style;
  const measure = measureContext();
  const font = fontOf(style);
  measure.font = font;
  const glyphs: Array<{ char: string; x: number }> = [];
  let width = 0;
  if (face === "venera" || fixed || spacing !== 0) {
    let previous = "";
    for (const char of value) {
      const metrics = face === "venera" ? VENERA[char] ?? VENERA[char.toUpperCase()] : undefined;
      const [ink, left, advance] = metrics
        ? metrics.map((unit) => (unit * size) / 100)
        : [measure.measureText(char).width, 0, measure.measureText(char).width];
      if (previous) {
        width += spacing;
        if (!fixed) width += measure.measureText(previous + char).width - measure.measureText(previous).width - measure.measureText(char).width;
      }
      if (fixed && !NEVER_FIXED.has(char)) {
        const cell = (FIXED_WIDTH_REFERENCE * size) / 100;
        glyphs.push({ char, x: width + (cell - ink) / 2 - left });
        width += cell;
      } else {
        glyphs.push({ char, x: width });
        width += advance;
      }
      previous = char;
    }
  } else {
    glyphs.push({ char: value, x: 0 });
    width = measure.measureText(value).width;
  }
  const baseline = FACES[face].baseline * size;
  return {
    w: width,
    h: size,
    draw: (ctx) => {
      ctx.save();
      ctx.font = font;
      ctx.textBaseline = "alphabetic";
      if (shadow) {
        ctx.fillStyle = `rgba(0, 0, 0, ${shadow.alpha * colour[3]})`;
        for (const glyph of glyphs) ctx.fillText(glyph.char, glyph.x, baseline + shadow.offset * size);
      }
      if (gradient) {
        const fill = ctx.createLinearGradient(0, 0, 0, size);
        fill.addColorStop(0, css(gradient[0]));
        fill.addColorStop(1, css(gradient[1]));
        ctx.fillStyle = fill;
      } else {
        ctx.fillStyle = css(colour);
      }
      for (const glyph of glyphs) ctx.fillText(glyph.char, glyph.x, baseline);
      if (face === "venera") {
        ctx.strokeStyle = ctx.fillStyle;
        ctx.lineWidth = (VENERA_BOLDEN * size) / 100;
        ctx.lineJoin = "round";
        for (const glyph of glyphs) ctx.strokeText(glyph.char, glyph.x, baseline);
      }
      ctx.restore();
    },
  };
}
