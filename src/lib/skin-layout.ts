import {
  getReplaySkinProfile,
  OSU_MANIA_DEFAULT_COLUMN_START,
  OSU_MANIA_DEFAULT_LIGHT_POSITION,
  OSU_MANIA_UNSET_COMBO_POSITION,
  OSU_MANIA_UNSET_HIT_POSITION,
  OSU_MANIA_UNSET_SCORE_POSITION,
  osuManiaStagePositionToReplayPosition,
  REPLAY_SKIN_MAX_COLUMNS,
  replayStagePositionToOsuManiaPosition,
  resolveColumnSpacings,
  type ReplaySkinKeymodeProfile,
  type ReplaySkinSettings,
} from "./replay-skin";
import { getLiveBackendUrl } from "./live-backend";
import type { SkinSummary } from "./skins";

// "Download with my layout": a player's own [Mania] layout values written
// into a catalog skin before it downloads. The editor previews one keymode
// from a small slice of the .osk (the backend's layout kit); the download is
// the stored .osk streamed with a rewritten skin.ini (backend
// skins/layout-kit.ts). Values here are skin.ini units: osu!pixels on the
// 480-tall screen, positions measured from the top.

export const SKIN_LAYOUT_FIELDS = [
  "hitPosition",
  "columnWidth",
  "columnSpacing",
  "columnStart",
  "scorePosition",
  "comboPosition",
  // Switches, stored as 0/1 so they save and reset like the rest.
  "judgementLine",
  "stageHint",
] as const;
export type SkinLayoutField = (typeof SKIN_LAYOUT_FIELDS)[number];
export type SkinLayoutValues = Record<SkinLayoutField, number>;

// HitPosition is the one value osu! clamps: 240 to 480 (lazer's
// LegacyManiaSkinDecoder, Math.Clamp(value, 240, 480)). The rest are not
// clamped by the game; their ranges here are the visible screen (480 tall,
// 854 wide at 16:9 for ColumnStart). Column width (20 to 160) and spacing
// (0 to 40) stay inside what the preview renderer draws, so the preview never
// shows something other than the download.
export const SKIN_LAYOUT_RANGES: Record<SkinLayoutField, { min: number; max: number }> = {
  hitPosition: { min: 240, max: 480 },
  columnWidth: { min: 20, max: 150 },
  columnSpacing: { min: 0, max: 40 },
  columnStart: { min: 0, max: 854 },
  scorePosition: { min: 0, max: 480 },
  comboPosition: { min: 0, max: 480 },
  judgementLine: { min: 0, max: 1 },
  stageHint: { min: 0, max: 1 },
};

// The preview renders up to the replay viewer's column limit.
export const SKIN_LAYOUT_MAX_KEYS = REPLAY_SKIN_MAX_COLUMNS;

// What one keymode of a skin ships with: the slider values plus the
// per-column lists they stand in for.
export interface SkinLayoutBase {
  keys: number;
  values: SkinLayoutValues;
  columnWidths: number[];
  columnSpacings: number[];
  noteHeightScale: number;
  // WidthForNoteHeightScale set in the skin.ini: note height stays put when
  // columns change width. Unset, osu! sizes notes off the narrowest column.
  fixedNoteHeight: boolean;
  // Lazer centres the stage and ignores ColumnStart.
  lazer: boolean;
  // Each column's key images (idle, pressed) as zip paths, for moving the
  // receptors with the hit line.
  keyImages: Array<[string | null, string | null]>;
}

function stagePosition(value: number | null, unset: number): number {
  return value == null ? unset : replayStagePositionToOsuManiaPosition(value);
}

export function readSkinLayoutBase(settings: ReplaySkinSettings, keys: number, ini: string | null): SkinLayoutBase {
  const profile = getReplaySkinProfile(settings, keys);
  const columnWidths = Array.from({ length: keys }, (_, col) => Math.round(profile.columnWidths[col] ?? profile.columnWidth));
  const columnSpacings = resolveColumnSpacings(profile, keys).slice(0, Math.max(0, keys - 1)).map((gap) => Math.round(gap));
  return {
    keys,
    values: {
      // osu! clamps HitPosition to 240-480; show what the game uses.
      hitPosition: Math.max(240, Math.min(480, stagePosition(profile.hitPosition, OSU_MANIA_UNSET_HIT_POSITION))),
      columnWidth: columnWidths[0],
      columnSpacing: columnSpacings[0] ?? 0,
      columnStart: Math.round(profile.columnStart ?? OSU_MANIA_DEFAULT_COLUMN_START),
      scorePosition: stagePosition(profile.scorePosition, OSU_MANIA_UNSET_SCORE_POSITION),
      comboPosition: stagePosition(profile.comboPosition, OSU_MANIA_UNSET_COMBO_POSITION),
      judgementLine: profile.judgementLine ? 1 : 0,
      // The hint image at the hit line: the skin's own, or the default one
      // osu! draws when the skin has none.
      stageHint: profile.assets.stage.hint || profile.defaultStage.includes("hint") ? 1 : 0,
    },
    columnWidths,
    columnSpacings,
    noteHeightScale: profile.noteHeightScale,
    fixedNoteHeight: ini != null && maniaBlockHas(ini, keys, "WidthForNoteHeightScale"),
    lazer: Boolean(profile.lazerBodies),
    keyImages: Array.from({ length: keys }, (_, col) => {
      const column = profile.assets.columns[col];
      return [column?.receptor?.path ?? null, column?.receptorPressed?.path ?? null];
    }),
  };
}

// How the key images (receptors) follow the layout. They sit on the stage
// bottom at their own height, and osu! never moves or resizes them for
// HitPosition or ColumnWidth, so the download edits the images instead:
// - scale: their height follows the notes' (narrower columns, shorter notes,
//   unless the skin pins note height with WidthForNoteHeightScale), so round
//   receptors stay round;
// - shift (skin.ini units, positive up): transparent rows added to or
//   trimmed from the bottom so whatever sat on the skin's hit line sits on
//   the new one. A point d units above the bottom lands at d * scale + shift.
export interface KeyTransform {
  scale: number;
  shift: number;
}

export function noteHeightRatio(base: SkinLayoutBase, values: SkinLayoutValues): number {
  if (base.fixedNoteHeight) return 1;
  const { widths } = columnLists(base, values);
  return Math.min(...widths) / Math.max(1, Math.min(...base.columnWidths));
}

export function keyTransform(base: SkinLayoutBase, values: SkinLayoutValues): KeyTransform {
  const scale = Math.round(noteHeightRatio(base, values) * 1000) / 1000;
  const shift = (480 - values.hitPosition) - scale * (480 - base.values.hitPosition);
  return { scale, shift: Math.round(shift * 100) / 100 };
}

// Whether the first [Mania] block for `keys` sets `key` (stable reads the
// first block for a key count).
export function maniaBlockHas(ini: string, keys: number, key: string): boolean {
  const wanted = key.toLowerCase();
  let inMania = false;
  let blockKeys: number | null = null;
  let seen: string[] = [];
  for (const raw of ini.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("//")) continue;
    const header = /^\[([^\]]*)\]$/.exec(line);
    if (header) {
      if (inMania && blockKeys === keys) return seen.includes(wanted);
      inMania = header[1].trim().toLowerCase() === "mania";
      blockKeys = null;
      seen = [];
      continue;
    }
    if (!inMania) continue;
    const pair = /^([^:]+):(.*)$/.exec(line);
    if (!pair) continue;
    const name = pair[1].trim().toLowerCase();
    seen.push(name);
    if (name === "keys" && blockKeys == null) blockKeys = Number(pair[2].trim());
  }
  return inMania && blockKeys === keys && seen.includes(wanted);
}

// Per-column lists for the chosen values: widths keep the skin's own column
// proportions (a 7K skin with a wider middle column keeps it), gaps shift by
// the same amount.
export function columnLists(base: SkinLayoutBase, values: SkinLayoutValues): { widths: number[]; spacings: number[] } {
  const widthRatio = values.columnWidth / Math.max(1, base.values.columnWidth);
  const spacingDelta = values.columnSpacing - base.values.columnSpacing;
  return {
    widths: base.columnWidths.map((width, col) =>
      col === 0 ? values.columnWidth : Math.max(5, Math.min(200, Math.round(width * widthRatio))),
    ),
    spacings: base.columnSpacings.map((gap) => Math.max(0, Math.min(200, gap + spacingDelta))),
  };
}

function stageWidth(widths: number[], spacings: number[]): number {
  return widths.reduce((sum, width) => sum + width, 0) + spacings.reduce((sum, gap) => sum + gap, 0);
}

// The column light (StageLight at LightPosition) is placed against the hit
// line, so it moves with the line and nothing else. Skins that park it
// elsewhere (LightPosition 0 hides it at the top) are left there.
export function movedLightPosition(light: number, base: SkinLayoutBase, values: SkinLayoutValues): number {
  const moved = values.hitPosition - base.values.hitPosition;
  return moved === 0 ? light : Math.max(0, Math.min(480, Math.round(light + moved)));
}

// Moving columnStart so the stage keeps its centre when widths or gaps change
// - what a player resizing columns expects, and what keeps a centred skin
// centred.
export function centeredColumnStart(base: SkinLayoutBase, values: SkinLayoutValues): number {
  const before = stageWidth(base.columnWidths, base.columnSpacings);
  const { widths, spacings } = columnLists(base, values);
  const after = stageWidth(widths, spacings);
  const { min, max } = SKIN_LAYOUT_RANGES.columnStart;
  return Math.max(min, Math.min(max, Math.round(base.values.columnStart + (before - after) / 2)));
}

// The replay-skin settings the preview renders: the imported skin with the
// chosen values in its keymode profile.
export function applySkinLayout(settings: ReplaySkinSettings, base: SkinLayoutBase, values: SkinLayoutValues): ReplaySkinSettings {
  const profile = getReplaySkinProfile(settings, base.keys);
  const { widths, spacings } = columnLists(base, values);
  const next: ReplaySkinKeymodeProfile = {
    ...profile,
    columnWidth: widths[0],
    columnWidths: widths,
    columnSpacing: spacings[0] ?? profile.columnSpacing,
    columnSpacings: spacings,
    columnStart: values.columnStart,
    noteHeightScale: base.fixedNoteHeight
      ? profile.noteHeightScale
      : Math.max(1, Math.round(base.noteHeightScale * noteHeightRatio(base, values))),
    hitPosition: osuManiaStagePositionToReplayPosition(values.hitPosition),
    // The column light moves with the receptors (the backend writes the same
    // LightPosition into the download).
    lightPosition: profile.lightPosition == null && values.hitPosition === base.values.hitPosition
      ? null
      : movedLightPosition(profile.lightPosition ?? OSU_MANIA_DEFAULT_LIGHT_POSITION, base, values),
    judgementLine: values.judgementLine === 1,
    ...(values.stageHint === 0
      ? {
          assets: { ...profile.assets, stage: { ...profile.assets.stage, hint: undefined } },
          defaultStage: profile.defaultStage.filter((piece) => piece !== "hint"),
        }
      : {}),
    scorePosition: osuManiaStagePositionToReplayPosition(values.scorePosition),
    comboPosition: osuManiaStagePositionToReplayPosition(values.comboPosition),
  };
  return { ...settings, keymodeProfiles: { ...settings.keymodeProfiles, [String(base.keys)]: next } };
}

export function changedFields(base: SkinLayoutBase, values: SkinLayoutValues): SkinLayoutField[] {
  return SKIN_LAYOUT_FIELDS.filter((field) => values[field] !== base.values[field]);
}

// The skin.ini lines for one keymode, only for what changed (the backend's
// SkinKeymodeLayout shape).
export function skinIniOverrides(
  base: SkinLayoutBase,
  values: SkinLayoutValues,
): Record<string, number | number[] | Array<[string | null, string | null]>> | null {
  const changed = new Set(changedFields(base, values));
  if (changed.size === 0) return null;
  const { widths, spacings } = columnLists(base, values);
  const out: Record<string, number | number[] | Array<[string | null, string | null]>> = {};
  if (changed.has("hitPosition")) out.HitPosition = values.hitPosition;
  const keys = keyTransform(base, values);
  if ((keys.scale !== 1 || keys.shift !== 0) && base.keyImages.some(([up, down]) => up || down)) {
    out.KeyImages = base.keyImages;
    out.KeyScale = keys.scale;
    out.KeyShift = keys.shift;
  }
  if (changed.has("columnWidth")) out.ColumnWidth = widths;
  if (changed.has("columnSpacing") && spacings.length > 0) out.ColumnSpacing = spacings;
  if (changed.has("columnStart")) out.ColumnStart = values.columnStart;
  if (changed.has("scorePosition")) out.ScorePosition = values.scorePosition;
  if (changed.has("comboPosition")) out.ComboPosition = values.comboPosition;
  if (changed.has("judgementLine")) out.JudgementLine = values.judgementLine;
  // Hiding the hint swaps in a blank image; there is no way back to "the
  // skin's own" to ask for, so only the hiding is sent.
  if (changed.has("stageHint") && values.stageHint === 0) out.StageHint = 0;
  return out;
}

export function clampField(field: SkinLayoutField, value: number): number {
  const { min, max } = SKIN_LAYOUT_RANGES[field];
  return Math.max(min, Math.min(max, Math.round(value)));
}

// ---- URLs ----

// Bump when the backend changes which files a kit carries: kits are cached
// for a day by browsers and the edge, keyed on the URL.
const LAYOUT_KIT_VERSION = 2;

// "hud" adds what the skin's lazer HUD draws.
export function skinLayoutKitUrl(skin: Pick<SkinSummary, "id" | "oskUrl">, keys: number, kind: "layout" | "hud" = "layout"): string | null {
  const base = getLiveBackendUrl();
  if (!base || !skin.oskUrl) return null;
  // The current .osk's file name versions the URL, so the edge's day-long
  // copy of a kit never outlives an update to the skin.
  const version = skin.oskUrl.split("?")[0].split("/").pop() ?? "";
  return `${base}/api/skins/file/${encodeURIComponent(skin.id)}/${kind}-kit-${keys}k.zip?v=${encodeURIComponent(version)}&k=${LAYOUT_KIT_VERSION}`;
}

export function skinLayoutDownloadUrl(id: string, overrides: Record<number, Record<string, unknown>>): string | null {
  const base = getLiveBackendUrl();
  if (!base) return null;
  return `${base}/api/skins/download?id=${encodeURIComponent(id)}&layout=${encodeURIComponent(JSON.stringify(overrides))}`;
}
