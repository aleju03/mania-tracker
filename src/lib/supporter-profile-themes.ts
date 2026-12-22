import { msg } from "@lingui/core/macro";
import type { MessageDescriptor } from "@lingui/core";
import type { CSSProperties } from "react";

/* Supporter profile themes: the mood of a supporter's whole profile. A theme
   re-tints every surface and accent on the page (the site's colours all hang
   off --theme-hue and --theme-sat, so setting those on the profile's root is
   enough) and plays a living backdrop behind it, drawn by a WebGL shader
   (profile-theme-shaders.ts, loaded on demand). The bands of the page turn
   see-through over it, so the backdrop glows between the panels. The backend
   keeps the pick against the same ids (SUPPORTER_PROFILE_THEMES in
   features/supporters.ts), and it lapses with the status like the frame. */

export const SUPPORTER_PROFILE_THEMES = [
  "aurora", "sakura", "synthwave", "abyss", "cosmos", "terminal",
  "inferno", "frost", "highway", "storm", "noir", "sunset",
  "judgements", "koi", "hanabi", "vaporwave", "blackhole", "singularity",
  "knight", "knightfight", "sketch", "redtree",
  "fireflies", "crystal", "maple", "chrome", "aero", "tty", "galaxy", "aeroglass", "clockwork", "matsuri", "arcade", "treasure", "worldedge",
  "dandan",
  "ferris", "whale", "terraces", "balloons", "viaduct", "castle", "startrails", "tulips", "islands", "ringed", "jelly", "reef",
  "mushrooms", "supercell", "dandelions", "wisteria", "village", "orbit", "papersea", "minicity", "soap", "tide", "library",
  "marbles", "ironhand", "lanterns", "tung", "airships", "pool", "circuit", "sushi", "pinball", "sand", "canyon", "snowglobe",
  "lava", "autumn", "flipdots", "pixel", "knit", "dominoes", "blocks", "stairs", "honey", "treehouse", "chess", "sakurarealm",
] as const;

export type SupporterProfileThemeId = (typeof SUPPORTER_PROFILE_THEMES)[number];

export function isSupporterProfileTheme(value: unknown): value is SupporterProfileThemeId {
  return typeof value === "string" && (SUPPORTER_PROFILE_THEMES as readonly string[]).includes(value);
}

export interface ProfileThemeLook {
  /** The site hue and saturation (0..1) the profile takes on. */
  hue: number;
  sat: number;
  /** The backdrop's darkest colour, shown until the shader draws. */
  base: string;
  /** A flat stand-in for the backdrop, for thumbnails and browsers without WebGL2. */
  swatch: string;
  /** How strongly the player's cover shows in the hero, soft-lit into the backdrop. */
  cover: number;
}

export const PROFILE_THEME_LOOKS: Record<SupporterProfileThemeId, ProfileThemeLook> = {
  aurora: { hue: 162, sat: 0.8, base: "#03080d", swatch: "linear-gradient(180deg,#05131c 0%,#0c3b3a 45%,#3a2a6b 70%,#03080d 100%)", cover: 0.25 },
  sakura: { hue: 342, sat: 0.72, base: "#120810", swatch: "linear-gradient(170deg,#2a1020 0%,#4d1d36 55%,#1a0b14 100%)", cover: 0.25 },
  synthwave: { hue: 292, sat: 0.95, base: "#0b0418", swatch: "linear-gradient(180deg,#14062e 0%,#5a1460 48%,#ff6a8a 50%,#1a0730 52%,#0b0418 100%)", cover: 0.2 },
  abyss: { hue: 196, sat: 0.9, base: "#010810", swatch: "linear-gradient(180deg,#0b3a52 0%,#06202f 45%,#010810 100%)", cover: 0.25 },
  cosmos: { hue: 252, sat: 0.8, base: "#04030c", swatch: "radial-gradient(120% 90% at 30% 30%,#3b1f6e 0%,#140b33 45%,#04030c 100%)", cover: 0.25 },
  terminal: { hue: 138, sat: 0.7, base: "#010603", swatch: "linear-gradient(180deg,#02140a 0%,#010603 100%)", cover: 0.2 },
  inferno: { hue: 16, sat: 1, base: "#0b0302", swatch: "radial-gradient(90% 75% at 45% 100%,#b8400c 0%,#5a1405 36%,#170705 68%,#0b0302 100%)", cover: 0.25 },
  frost: { hue: 204, sat: 0.45, base: "#050b12", swatch: "linear-gradient(180deg,#070d1a 0%,#17303f 31%,#0a1721 35%,#06202b 70%,#050b12 100%)", cover: 0.3 },
  highway: { hue: 222, sat: 0.75, base: "#03040b", swatch: "linear-gradient(180deg,#03040b 0%,#0d1440 70%,#2a3c9a 100%)", cover: 0.2 },
  storm: { hue: 214, sat: 0.32, base: "#05070a", swatch: "linear-gradient(180deg,#1a2028 0%,#0b0e13 60%,#05070a 100%)", cover: 0.3 },
  noir: { hue: 0, sat: 0, base: "#050505", swatch: "radial-gradient(circle at 30% 70%,#3a3a3a 0 3%,transparent 4%),radial-gradient(circle at 70% 60%,#2e2e2e 0 4%,transparent 5%),linear-gradient(0deg,#1c1c1c 0%,#0c0c0c 50%,#050505 100%)", cover: 0.35 },
  judgements: { hue: 268, sat: 0.32, base: "#08050d", swatch: "radial-gradient(90% 80% at 60% 25%,#3a2560 0%,#160e24 55%,#08050d 100%)", cover: 0.1 },
  koi: { hue: 178, sat: 0.55, base: "#021012", swatch: "radial-gradient(100% 90% at 40% 40%,#0d3b3a 0%,#06201f 55%,#021012 100%)", cover: 0.2 },
  hanabi: { hue: 255, sat: 0.55, base: "#03030c", swatch: "radial-gradient(70% 60% at 60% 35%,#5a2a5a 0%,#151230 45%,#03030c 100%)", cover: 0.2 },
  vaporwave: { hue: 300, sat: 0.6, base: "#160a1c", swatch: "linear-gradient(180deg,#3a1f5a 0%,#b0608a 45%,#f0a080 52%,#2a1838 56%,#160a1c 100%)", cover: 0.18 },
  blackhole: { hue: 28, sat: 0.75, base: "#030203", swatch: "radial-gradient(60% 30% at 60% 50%,#ffb060 0%,#5a2a10 30%,#030203 70%)", cover: 0.2 },
  singularity: { hue: 226, sat: 0.8, base: "#040a26", swatch: "radial-gradient(9% 14% at 63% 41%,#fff 0%,#ffd9a0 60%,#f0200c 85%,transparent 100%),radial-gradient(19% 32% at 64% 40%,#03040f 0%,#081350 92%,transparent 100%),linear-gradient(115deg,#0f2a9c 0%,#5aa8f8 45%,#1638b8 70%,#f5123f 100%)", cover: 0.05 },
  knight: { hue: 318, sat: 0.4, base: "#030103", swatch: "linear-gradient(160deg,#030103 0%,#030103 46%,#ffffff 47%,#030103 49%,#2a0a2a 100%)", cover: 0.15 },
  knightfight: { hue: 272, sat: 0.6, base: "#06020c", swatch: "radial-gradient(60% 55% at 62% 35%,#5a1f8a 0%,#22093a 45%,#06020c 100%)", cover: 0.15 },
  sketch: { hue: 40, sat: 0.06, base: "#0c0b0f", swatch: "linear-gradient(160deg,#16151a 0%,#0c0b0f 60%,#08070a 100%)", cover: 0.2 },
  redtree: { hue: 348, sat: 0.62, base: "#0b0614", swatch: "radial-gradient(40% 35% at 66% 38%,#e8233e 0%,#7a1240 45%,transparent 70%),linear-gradient(180deg,#08051a 0%,#1c0a26 62%,#2a1036 66%,#120818 100%)", cover: 0.2 },
  sunset: { hue: 22, sat: 0.85, base: "#120610", swatch: "linear-gradient(180deg,#2a0f3a 0%,#8a2f4a 45%,#f08a3c 70%,#3a1222 100%)", cover: 0.22 },
  fireflies: { hue: 96, sat: 0.6, base: "#020805", swatch: "radial-gradient(70% 60% at 62% 48%,#1d4a39 0%,#0a2018 45%,#020805 100%)", cover: 0.2 },
  crystal: { hue: 280, sat: 0.7, base: "#050208", swatch: "radial-gradient(70% 70% at 72% 62%,#5a2a8a 0%,#22103a 45%,#050208 100%)", cover: 0.18 },
  maple: { hue: 28, sat: 0.85, base: "#1c1008", swatch: "radial-gradient(60% 70% at 52% 30%,#c08a3a 0%,#7a3a14 45%,#2a160a 100%)", cover: 0.15 },
  chrome: { hue: 230, sat: 0.15, base: "#020203", swatch: "linear-gradient(160deg,#020203 0%,#020203 40%,#9a9aa6 46%,#101014 52%,#020203 70%,#5a5a64 78%,#020203 84%)", cover: 0.2 },
  aero: { hue: 168, sat: 0.7, base: "#03161a", swatch: "radial-gradient(70% 40% at 55% 62%,#3f7a1c 0%,transparent 70%),linear-gradient(180deg,#0a3a40 0%,#06272c 60%,#03161a 100%)", cover: 0.25 },
  tty: { hue: 36, sat: 0.9, base: "#080502", swatch: "radial-gradient(60% 55% at 68% 34%,#7a4a08 0%,transparent 70%),linear-gradient(180deg,#140b03 0%,#080502 100%)", cover: 0.12 },
  aeroglass: { hue: 186, sat: 0.75, base: "#01090f", swatch: "radial-gradient(70% 60% at 76% 80%,#0a4a52 0%,transparent 70%),linear-gradient(156deg,transparent 46%,#3fd0c0 47%,transparent 49%,transparent 58%,#6fdc4a 59%,transparent 61%),linear-gradient(180deg,#01090f 0%,#031c26 100%)", cover: 0.2 },
  clockwork: { hue: 20, sat: 0.55, base: "#0b0708", swatch: "radial-gradient(34% 52% at 18% 42%,#7a3f28 0%,#4a2519 62%,transparent 64%),radial-gradient(36% 56% at 62% 96%,#5c5650 0%,#38332f 62%,transparent 64%),radial-gradient(20% 32% at 88% 34%,#5a5048 0%,transparent 70%),linear-gradient(180deg,#1a1114 0%,#0b0708 100%)", cover: 0.12 },
  worldedge: { hue: 254, sat: 0.5, base: "#0a0a1e", swatch: "radial-gradient(11% 19% at 78% 15%,#ffe6bd 0%,#e8b48a 92%,transparent 100%),radial-gradient(50% 50% at 80% 24%,#8a4a7a 0%,transparent 100%),linear-gradient(172deg,transparent 58%,#cfe4e0 59%,#2f7a8c 63%,#0c2f4a 100%),linear-gradient(180deg,#17163a 0%,#33244f 30%,#0b2a3c 32%,#0b2a3c 100%)", cover: 0.1 },
  treasure: { hue: 38, sat: 0.55, base: "#060b0d", swatch: "radial-gradient(46% 26% at 60% 62%,#e8b23a 0%,#8a5a16 60%,transparent 100%),radial-gradient(14% 40% at 47% 6%,#d8e0b8 0%,transparent 100%),linear-gradient(180deg,#15211f 0%,#0a1a1c 58%,#0d4a4a 70%,#061418 100%)", cover: 0.1 },
  arcade: { hue: 262, sat: 0.6, base: "#07050f", swatch: "linear-gradient(100deg,#8a1c5a 0%,#1c1238 22%,transparent 34%),linear-gradient(260deg,#1a7a8a 0%,#141034 22%,transparent 34%),radial-gradient(30% 20% at 50% 14%,#b070d0 0%,transparent 100%),linear-gradient(180deg,#0c0820 0%,#07050f 100%)", cover: 0.12 },
  matsuri: { hue: 12, sat: 0.7, base: "#0d070b", swatch: "radial-gradient(7% 15% at 18% 20%,#e0442a 0%,#8a2014 80%,transparent 84%),radial-gradient(7% 15% at 46% 24%,#f0c070 0%,#9a6a30 80%,transparent 84%),radial-gradient(7% 15% at 76% 18%,#e0442a 0%,#8a2014 80%,transparent 84%),radial-gradient(40% 22% at 50% 60%,#a8401f 0%,transparent 100%),linear-gradient(180deg,#1c1020 0%,#2a1016 60%,#3a1a12 100%)", cover: 0.12 },
  galaxy: { hue: 222, sat: 0.6, base: "#03040a", swatch: "radial-gradient(38% 30% at 62% 42%,#e8c78a 0%,#5a6a9a 28%,transparent 75%),linear-gradient(180deg,#05060f 0%,#03040a 100%)", cover: 0.15 },
  dandan: { hue: 226, sat: 0.42, base: "#05070e", swatch: "radial-gradient(34% 44% at 65% 35%,#3f5fae 0%,transparent 100%),linear-gradient(180deg,#141d38 0%,#0e1427 52%,#070a14 100%)", cover: 0.1 },
  ferris: { hue: 338, sat: 0.6, base: "#0d090f", swatch: "radial-gradient(34% 44% at 65% 25%,#d2879b 0%,transparent 100%),linear-gradient(180deg,#603c65 0%,#5c414a 52%,#20162a 100%)", cover: 0.1 },
  whale: { hue: 214, sat: 0.5, base: "#050910", swatch: "radial-gradient(34% 44% at 53% 55%,#d0a97b 0%,transparent 100%),linear-gradient(180deg,#323e5a 0%,#71685f 52%,#162645 100%)", cover: 0.1 },
  terraces: { hue: 84, sat: 0.4, base: "#100e0b", swatch: "radial-gradient(34% 44% at 96% 5%,#ffe098 0%,transparent 100%),linear-gradient(180deg,#917d5a 0%,#614f38 52%,#4f4737 100%)", cover: 0.1 },
  balloons: { hue: 24, sat: 0.6, base: "#100806", swatch: "radial-gradient(34% 44% at 96% 45%,#f59d7d 0%,transparent 100%),linear-gradient(180deg,#644555 0%,#915f53 52%,#4c261c 100%)", cover: 0.1 },
  viaduct: { hue: 216, sat: 0.5, base: "#070910", swatch: "radial-gradient(34% 44% at 65% 15%,#99c5ff 0%,transparent 100%),linear-gradient(180deg,#425787 0%,#23263d 52%,#171f38 100%)", cover: 0.1 },
  castle: { hue: 40, sat: 0.4, base: "#100e0d", swatch: "radial-gradient(34% 44% at 84% 55%,#c5b6a4 0%,transparent 100%),linear-gradient(180deg,#7e7c7a 0%,#8b7e70 52%,#776b5e 100%)", cover: 0.1 },
  startrails: { hue: 236, sat: 0.55, base: "#06070b", swatch: "radial-gradient(34% 44% at 90% 45%,#c0a386 0%,transparent 100%),linear-gradient(180deg,#283359 0%,#4a3f4b 52%,#11141e 100%)", cover: 0.1 },
  tulips: { hue: 350, sat: 0.5, base: "#100505", swatch: "radial-gradient(34% 44% at 65% 45%,#c6b6a7 0%,transparent 100%),linear-gradient(180deg,#42657f 0%,#746f68 52%,#4a1a17 100%)", cover: 0.1 },
  islands: { hue: 318, sat: 0.45, base: "#100d0c", swatch: "radial-gradient(34% 44% at 96% 35%,#dab598 0%,transparent 100%),linear-gradient(180deg,#866673 0%,#6e564b 52%,#896d64 100%)", cover: 0.1 },
  ringed: { hue: 172, sat: 0.4, base: "#0f100e", swatch: "radial-gradient(34% 44% at 53% 25%,#89aca0 0%,transparent 100%),linear-gradient(180deg,#1b2628 0%,#303c3a 52%,#2f342d 100%)", cover: 0.1 },
  jelly: { hue: 292, sat: 0.55, base: "#050610", swatch: "radial-gradient(34% 44% at 78% 15%,#ce93df 0%,transparent 100%),linear-gradient(180deg,#32357c 0%,#21235d 52%,#0d0f2e 100%)", cover: 0.1 },
  reef: { hue: 182, sat: 0.6, base: "#0c1010", swatch: "radial-gradient(34% 44% at 59% 5%,#43e6e2 0%,transparent 100%),linear-gradient(180deg,#228789 0%,#28646a 52%,#576f6b 100%)", cover: 0.1 },
  mushrooms: { hue: 164, sat: 0.55, base: "#08100f", swatch: "radial-gradient(34% 44% at 71% 35%,#72ffff 0%,transparent 100%),linear-gradient(180deg,#2a5265 0%,#55839b 52%,#1e443c 100%)", cover: 0.1 },
  supercell: { hue: 204, sat: 0.42, base: "#100a04", swatch: "radial-gradient(34% 44% at 96% 45%,#edd8bd 0%,transparent 100%),linear-gradient(180deg,#68665c 0%,#928775 52%,#492d12 100%)", cover: 0.1 },
  dandelions: { hue: 32, sat: 0.55, base: "#100c03", swatch: "radial-gradient(34% 44% at 59% 55%,#ffcb7e 0%,transparent 100%),linear-gradient(180deg,#7c5f5e 0%,#ae7e55 52%,#59430f 100%)", cover: 0.1 },
  wisteria: { hue: 276, sat: 0.42, base: "#0f100f", swatch: "radial-gradient(34% 44% at 65% 5%,#d9bdc1 0%,transparent 100%),linear-gradient(180deg,#7d6c6e 0%,#3b2e44 52%,#2d302f 100%)", cover: 0.1 },
  village: { hue: 214, sat: 0.5, base: "#100e0e", swatch: "radial-gradient(34% 44% at 90% 5%,#c8a4c2 0%,transparent 100%),linear-gradient(180deg,#605880 0%,#6d5a69 52%,#6b5e61 100%)", cover: 0.1 },
  orbit: { hue: 212, sat: 0.45, base: "#07090d", swatch: "radial-gradient(34% 44% at 96% 55%,#b99ca1 0%,transparent 100%),linear-gradient(180deg,#0a0a10 0%,#2e3048 52%,#151a25 100%)", cover: 0.1 },
  papersea: { hue: 350, sat: 0.5, base: "#060a10", swatch: "radial-gradient(34% 44% at 78% 15%,#ffc470 0%,transparent 100%),linear-gradient(180deg,#7f4b4e 0%,#6c5559 52%,#17253a 100%)", cover: 0.1 },
  minicity: { hue: 218, sat: 0.42, base: "#100b0b", swatch: "radial-gradient(34% 44% at 96% 5%,#a27e67 0%,transparent 100%),linear-gradient(180deg,#4a3a3c 0%,#4a3738 52%,#4b3532 100%)", cover: 0.1 },
  soap: { hue: 300, sat: 0.5, base: "#0c0910", swatch: "radial-gradient(34% 44% at 71% 15%,#d1882b 0%,transparent 100%),linear-gradient(180deg,#533830 0%,#302b4d 52%,#231a31 100%)", cover: 0.1 },
  tide: { hue: 200, sat: 0.6, base: "#060a10", swatch: "radial-gradient(34% 44% at 65% 5%,#b6deff 0%,transparent 100%),linear-gradient(180deg,#5f768d 0%,#233855 52%,#1d3053 100%)", cover: 0.1 },
  library: { hue: 28, sat: 0.5, base: "#100b08", swatch: "radial-gradient(34% 44% at 59% 25%,#e5bf85 0%,transparent 100%),linear-gradient(180deg,#573923 0%,#684b37 52%,#463124 100%)", cover: 0.1 },
  marbles: { hue: 32, sat: 0.5, base: "#0c0e0b", swatch: "radial-gradient(34% 44% at 71% 5%,#668366 0%,transparent 100%),linear-gradient(180deg,#2f3f32 0%,#29352b 52%,#1f261f 100%)", cover: 0.1 },
  ironhand: { hue: 104, sat: 0.4, base: "#101008", swatch: "radial-gradient(34% 44% at 84% 15%,#c5d5dd 0%,transparent 100%),linear-gradient(180deg,#6a8092 0%,#5f6963 52%,#3e3d20 100%)", cover: 0.1 },
  lanterns: { hue: 262, sat: 0.45, base: "#0d0b0c", swatch: "radial-gradient(34% 44% at 65% 25%,#eed187 0%,transparent 100%),linear-gradient(180deg,#574351 0%,#52383c 52%,#251c20 100%)", cover: 0.1 },
  tung: { hue: 26, sat: 0.5, base: "#100a04", swatch: "radial-gradient(34% 44% at 40% 55%,#cb8f3a 0%,transparent 100%),linear-gradient(180deg,#4e240e 0%,#6e4622 52%,#583518 100%)", cover: 0.1 },
  airships: { hue: 186, sat: 0.42, base: "#100e0a", swatch: "radial-gradient(34% 44% at 96% 45%,#f5e2bb 0%,transparent 100%),linear-gradient(180deg,#7b7f73 0%,#7e6c52 52%,#72614b 100%)", cover: 0.1 },
  pool: { hue: 184, sat: 0.55, base: "#091010", swatch: "radial-gradient(34% 44% at 90% 45%,#79cecc 0%,transparent 100%),linear-gradient(180deg,#4a5751 0%,#51746f 52%,#3c7070 100%)", cover: 0.1 },
  circuit: { hue: 150, sat: 0.5, base: "#060c0d", swatch: "radial-gradient(34% 44% at 96% 5%,#468c7f 0%,transparent 100%),linear-gradient(180deg,#173536 0%,#1b3132 52%,#112324 100%)", cover: 0.1 },
  sushi: { hue: 20, sat: 0.5, base: "#100a06", swatch: "radial-gradient(34% 44% at 84% 25%,#ce7f3e 0%,transparent 100%),linear-gradient(180deg,#585539 0%,#4f311d 52%,#311d13 100%)", cover: 0.1 },
  pinball: { hue: 8, sat: 0.55, base: "#100c0d", swatch: "radial-gradient(34% 44% at 71% 35%,#e3c080 0%,transparent 100%),linear-gradient(180deg,#351f23 0%,#45332c 52%,#2b2126 100%)", cover: 0.1 },
  sand: { hue: 28, sat: 0.45, base: "#100c0d", swatch: "radial-gradient(34% 44% at 53% 5%,#7a5a51 0%,transparent 100%),linear-gradient(180deg,#523e3b 0%,#4d3c3d 52%,#3d3032 100%)", cover: 0.1 },
  canyon: { hue: 18, sat: 0.6, base: "#100704", swatch: "radial-gradient(34% 44% at 59% 55%,#f9ac63 0%,transparent 100%),linear-gradient(180deg,#7f3924 0%,#843a24 52%,#7a3220 100%)", cover: 0.1 },
  snowglobe: { hue: 212, sat: 0.5, base: "#100909", swatch: "radial-gradient(34% 44% at 84% 55%,#ead0ae 0%,transparent 100%),linear-gradient(180deg,#445489 0%,#6b6d89 52%,#361f1e 100%)", cover: 0.1 },
  lava: { hue: 330, sat: 0.6, base: "#070303", swatch: "radial-gradient(34% 44% at 65% 45%,#ff7825 0%,transparent 100%),linear-gradient(180deg,#401411 0%,#5a2d28 52%,#130908 100%)", cover: 0.1 },
  autumn: { hue: 22, sat: 0.6, base: "#100b08", swatch: "radial-gradient(34% 44% at 65% 5%,#ffffeb 0%,transparent 100%),linear-gradient(180deg,#7c4831 0%,#2d160f 52%,#37251d 100%)", cover: 0.1 },
  flipdots: { hue: 56, sat: 0.5, base: "#0b0a05", swatch: "radial-gradient(34% 44% at 71% 15%,#a99a37 0%,transparent 100%),linear-gradient(180deg,#39341a 0%,#252316 52%,#1b190e 100%)", cover: 0.1 },
  pixel: { hue: 268, sat: 0.5, base: "#0e0e10", swatch: "radial-gradient(34% 44% at 59% 55%,#c6a5c4 0%,transparent 100%),linear-gradient(180deg,#48315c 0%,#422c51 52%,#2e3137 100%)", cover: 0.1 },
  knit: { hue: 210, sat: 0.45, base: "#100808", swatch: "radial-gradient(34% 44% at 53% 55%,#d1caba 0%,transparent 100%),linear-gradient(180deg,#121a2c 0%,#4d5144 52%,#452425 100%)", cover: 0.1 },
  dominoes: { hue: 300, sat: 0.5, base: "#100b10", swatch: "radial-gradient(34% 44% at 78% 35%,#ffbf44 0%,transparent 100%),linear-gradient(180deg,#2a223c 0%,#543d4c 52%,#30222e 100%)", cover: 0.1 },
  blocks: { hue: 178, sat: 0.5, base: "#08100f", swatch: "radial-gradient(34% 44% at 71% 5%,#eec083 0%,transparent 100%),linear-gradient(180deg,#485846 0%,#334b42 52%,#122d2b 100%)", cover: 0.1 },
  stairs: { hue: 342, sat: 0.45, base: "#10090a", swatch: "radial-gradient(34% 44% at 90% 55%,#e58c80 0%,transparent 100%),linear-gradient(180deg,#5e3d53 0%,#996866 52%,#8d5254 100%)", cover: 0.1 },
  honey: { hue: 38, sat: 0.62, base: "#100802", swatch: "radial-gradient(34% 44% at 78% 55%,#f89a0e 0%,transparent 100%),linear-gradient(180deg,#824a13 0%,#945610 52%,#6a370c 100%)", cover: 0.1 },
  treehouse: { hue: 34, sat: 0.5, base: "#0a0905", swatch: "radial-gradient(34% 44% at 65% 45%,#955622 0%,transparent 100%),linear-gradient(180deg,#281f0f 0%,#2d2110 52%,#1a180d 100%)", cover: 0.1 },
  chess: { hue: 32, sat: 0.4, base: "#100d09", swatch: "radial-gradient(34% 44% at 65% 35%,#d1a97e 0%,transparent 100%),linear-gradient(180deg,#664f38 0%,#7d664d 52%,#846d49 100%)", cover: 0.1 },
  sakurarealm: { hue: 340, sat: 0.55, base: "#10070c", swatch: "radial-gradient(34% 44% at 84% 25%,#fffbf3 0%,transparent 100%),linear-gradient(180deg,#7f4858 0%,#8e5166 52%,#4b2137 100%)", cover: 0.1 },
};

export const SUPPORTER_PROFILE_THEME_LABELS: Record<SupporterProfileThemeId, MessageDescriptor> = {
  aurora: msg`Aurora`,
  sakura: msg`Sakura`,
  synthwave: msg`Synthwave`,
  abyss: msg`Deep sea`,
  cosmos: msg`Nebula`,
  terminal: msg`Code rain`,
  inferno: msg`Inferno`,
  frost: msg`Frost`,
  highway: msg`Note highway`,
  storm: msg`Thunderstorm`,
  noir: msg`Noir`,
  sunset: msg`Golden hour`,
  judgements: msg`Judgement rain`,
  koi: msg`Koi pond`,
  hanabi: msg`Hanabi`,
  vaporwave: msg`Vaporwave`,
  blackhole: msg`Black hole`,
  singularity: msg`Universe Shifter`,
  knight: msg`Shattered stars`,
  knightfight: msg`Bullet hell`,
  sketch: msg`Sketchbook`,
  redtree: msg`Red tree`,
  fireflies: msg`Firefly forest`,
  crystal: msg`Crystal cave`,
  maple: msg`Autumn maple`,
  chrome: msg`Liquid chrome`,
  aero: msg`Aero`,
  tty: msg`Terminal`,
  galaxy: msg`Galaxy`,
  aeroglass: msg`Aero glass`,
  clockwork: msg`Clockwork`,
  matsuri: msg`Matsuri`,
  arcade: msg`Arcade`,
  treasure: msg`Treasure cave`,
  worldedge: msg`Moonlit falls`,
  dandan: msg`Dan dan dan`,
  ferris: msg`Seaside funfair`,
  whale: msg`Sky whale`,
  terraces: msg`Rice terraces`,
  balloons: msg`Balloon valley`,
  viaduct: msg`Night train`,
  castle: msg`Castle in the clouds`,
  startrails: msg`Star trails`,
  tulips: msg`Tulip fields`,
  islands: msg`Sky islands`,
  ringed: msg`Ringed planet`,
  jelly: msg`Jellyfish`,
  reef: msg`Coral reef`,
  mushrooms: msg`Glowing mushrooms`,
  supercell: msg`Supercell`,
  dandelions: msg`Dandelions`,
  wisteria: msg`Wisteria pond`,
  village: msg`Winter village`,
  orbit: msg`Low orbit`,
  papersea: msg`Paper sea`,
  minicity: msg`Little city`,
  soap: msg`Soap film`,
  tide: msg`Glowing tide`,
  library: msg`Great library`,
  marbles: msg`Marble run`,
  ironhand: msg`Iron hand`,
  lanterns: msg`Sky lanterns`,
  tung: msg`Tung tung tung`,
  airships: msg`Airship harbor`,
  pool: msg`Pool day`,
  circuit: msg`Circuit board`,
  sushi: msg`Sushi belt`,
  pinball: msg`Pinball`,
  sand: msg`Sand table`,
  canyon: msg`Slot canyon`,
  snowglobe: msg`Snow globe`,
  lava: msg`Lava lamps`,
  autumn: msg`Autumn river`,
  flipdots: msg`Flip dots`,
  pixel: msg`Pixel valley`,
  knit: msg`Knitted winter`,
  dominoes: msg`Dominoes`,
  blocks: msg`Block waves`,
  stairs: msg`Endless stairs`,
  honey: msg`Honeycomb`,
  treehouse: msg`Treehouses`,
  chess: msg`Chess`,
  sakurarealm: msg`Sakura 2`,
};

/* A theme's own switches, saved with the pick (the backend keeps the same
   keys): `charts` has the Note highway play the owner's top plays instead of
   made-up notes; `stockNotes` keeps the Note highway's own notes and blue
   instead of the owner's replay skin notes; `rows` lays a strip of the theme
   behind the owner's rows in lists (rankings, leaderboards), which is off
   unless they turn it on; `hideCover` leaves out the owner's osu! banner,
   which otherwise shows faintly through the theme on their profile;
   `dim` and `blur` (each 0..1, steps of 0.05) darken and soften the theme
   behind the profile's text, for a picture too bright or busy to read over. */

/* Dim and blur as drawn, shared by the profile and the picker. Full dim is a
   75% layer of near-black; full blur is 12px, with the picture scaled up a
   little so its soft edges stay out of view. */
export function themeDimColor(dim: number | undefined): string | null {
  return dim ? `rgba(8,4,12,${(Math.min(1, dim) * 0.75).toFixed(3)})` : null;
}

export function themeBlurStyle(blur: number | undefined): CSSProperties | undefined {
  return blur ? { filter: `blur(${(Math.min(1, blur) * 12).toFixed(1)}px)`, transform: `scale(${(1 + Math.min(1, blur) * 0.06).toFixed(3)})` } : undefined;
}

function themeAmount(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const stepped = Math.round(Math.min(1, Math.max(0, value)) * 20) / 20;
  return stepped > 0 ? stepped : null;
}

export interface ProfileThemeOptions {
  charts?: true;
  stockNotes?: true;
  rows?: true;
  hideCover?: true;
  dim?: number;
  blur?: number;
}

export function parseProfileThemeOptions(value: unknown): ProfileThemeOptions {
  if (!value || typeof value !== "object") return {};
  const raw = value as Record<string, unknown>;
  return {
    ...(raw.charts === true ? { charts: true as const } : {}),
    ...(raw.stockNotes === true ? { stockNotes: true as const } : {}),
    ...(raw.rows === true ? { rows: true as const } : {}),
    ...(raw.hideCover === true ? { hideCover: true as const } : {}),
    ...(themeAmount(raw.dim) !== null ? { dim: themeAmount(raw.dim)! } : {}),
    ...(themeAmount(raw.blur) !== null ? { blur: themeAmount(raw.blur)! } : {}),
  };
}

/* The colour override for an element wearing the theme: everything under it
   that uses the site colours takes the theme's hue. The site keeps its dark
   surfaces near grey; a theme turns their tint up (--theme-surface, styles.css)
   so the panels and buttons wear the theme's colour, not the default's. */
const THEME_SURFACE = "3";

export function profileThemeStyle(theme: SupporterProfileThemeId | null, notes: HighwayNotes | null = null): CSSProperties | undefined {
  if (!theme) return undefined;
  const look = PROFILE_THEME_LOOKS[theme];
  // The Note highway takes the colour of the player's own notes.
  if (theme === "highway" && notes?.accent) {
    const { hue, sat } = rgbToHueSat(notes.accent);
    return { "--theme-hue": String(hue), "--theme-sat": String(Math.max(0.45, Math.min(0.9, sat))), "--theme-surface": THEME_SURFACE } as CSSProperties;
  }
  return { "--theme-hue": String(look.hue), "--theme-sat": String(look.sat), "--theme-surface": THEME_SURFACE } as CSSProperties;
}

/* A player's replay skin notes for the Note highway (loaded by
   components/supporter/use-highway-notes.ts, drawn by profile-theme-gl.ts). */
export const HIGHWAY_MAX_LANES = 10;

export interface HighwayNotes {
  lanes: number;
  /** Each lane's tap note side by side, one equal cell per lane; null for a skin without note art. */
  atlas: HTMLCanvasElement | null;
  /** Each lane's note height over its width, to undo the cell's stretch. */
  aspects: number[];
  /** Each lane's note colour, 0..1 rgb. */
  colors: [number, number, number][];
  /** Changes whenever the notes do, for the renderer to know when to re-upload. */
  key: string;
  /** The player's replay judgements (judgement-atlas.ts), for Judgement rain. */
  judgements: HTMLCanvasElement | null;
  /** The notes' dominant colour, 0..1 rgb at full brightness, when they have
      one: the playfield's lines and glow and the whole profile take it on.
      Null for white or grey notes, which keep the theme's blue. */
  accent: [number, number, number] | null;
}

/* Hue (degrees) and saturation (0..1) of an rgb colour. */
export function rgbToHueSat([r, g, b]: [number, number, number]): { hue: number; sat: number } {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  const delta = max - min;
  if (delta < 1e-6) return { hue: 0, sat: 0 };
  const sat = delta / (1 - Math.abs(2 * lightness - 1));
  const hue = max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return { hue: Math.round((hue * 60 + 360) % 360), sat: Math.min(1, sat) };
}

/* A visitor playing the Note highway (use-highway-play.ts fills it, the
   renderer reads it every frame): which keys are down, and what they hit. */
export interface HighwayPlay {
  /** Notes answer the keys instead of lighting them on their own. */
  on: boolean;
  /** The backdrop's clock: its seconds are (performance.now() - epoch) / 1000. Set by the renderer; null where it holds one still frame. */
  epoch: number | null;
  /** Per lane: the key is held. */
  down: boolean[];
  /** Per lane: when the key last went down and when it last hit a note, in the backdrop's seconds; -1 for never. */
  pressedAt: number[];
  hitAt: number[];
  /** Per lane: the start (ms into the chart's loop) of the last note hit, which is gone from the lane; -1 for none. */
  hitUntil: number[];
}

/* A real chart section for the Note highway (use-highway-chart.ts builds it).
   Times are in ms from the section's start. */
export interface HighwayChart {
  lanes: number;
  /** One RGBA32F texel per note: start, end, 0, 0; lane after lane, each in time order. */
  notes: Float32Array;
  notesWidth: number;
  notesHeight: number;
  /** R32F, `buckets` wide and one row per lane: the first note of the lane still sounding at each bucket's start, or -1. */
  index: Float32Array;
  buckets: number;
  bucketMs: number;
  /** Per lane, one past its last note's position in `notes`. */
  laneEnd: number[];
  /** The loop's length, section plus a breath. */
  period: number;
  key: string;
}
