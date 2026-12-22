import type { OskArchive } from "../replay-skin-import";
import type { HudPieceInfo } from "./pieces";

// What lazer's skin editor saved: MainHUDComponents.json for the screen, one
// list shared by every ruleset ("global") and one per ruleset, and Playfield.json
// for pieces pinned to the stage.

export interface HudLayout {
  screen: HudPieceInfo[];
  stage: HudPieceInfo[];
}

const MANIA_DEFAULT_COMBO_POSITION = 111 * 1.6;

function piece(type: string, patch: Partial<HudPieceInfo> = {}): HudPieceInfo {
  return {
    type,
    position: { x: 0, y: 0 },
    rotation: 0,
    scale: { x: 1, y: 1 },
    width: null,
    height: null,
    anchor: TOP_LEFT,
    origin: TOP_LEFT,
    settings: {},
    ...patch,
  };
}

const TOP_LEFT = 1 | 8;
const TOP_CENTRE = 1 | 16;
const TOP_RIGHT = 1 | 32;
const CENTRE_LEFT = 2 | 8;
const CENTRE = 2 | 16;
const CENTRE_RIGHT = 2 | 32;
const BOTTOM_CENTRE = 4 | 16;

// A list the skin never edited is not in its file, and lazer lays out its
// classic one there.
const classicScreen = (): HudPieceInfo[] => [
  piece("LegacyScoreCounter", { anchor: TOP_RIGHT, origin: TOP_RIGHT, scale: { x: 0.96, y: 0.96 } }),
  piece("LegacyAccuracyCounter", { anchor: TOP_RIGHT, origin: TOP_RIGHT, scale: { x: 0.576, y: 0.576 }, position: { x: 0, y: 43 } }),
  piece("LegacySongProgress", { anchor: TOP_RIGHT, origin: CENTRE_RIGHT, position: { x: -130, y: 62 } }),
  piece("LegacyHealthDisplay"),
];

const classicMania = (comboPosition: number | null): HudPieceInfo[] => [
  piece("LegacyManiaComboCounter", { anchor: TOP_CENTRE, origin: CENTRE, position: { x: 0, y: comboPosition ?? MANIA_DEFAULT_COMBO_POSITION } }),
  piece("DrawableGameplayLeaderboard", { anchor: CENTRE_LEFT, origin: CENTRE_LEFT, position: { x: 10, y: 0 } }),
  piece("LegacyBarHitErrorMeter", { anchor: BOTTOM_CENTRE, origin: BOTTOM_CENTRE }),
];

const finite = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const vector = (value: unknown, fallback: number) => {
  const { x, y } = (value ?? {}) as { x?: unknown; y?: unknown };
  return { x: finite(x) ?? fallback, y: finite(y) ?? fallback };
};

export function parseHudPieces(list: unknown): HudPieceInfo[] | null {
  if (!Array.isArray(list)) return null;
  return list.flatMap((entry: unknown) => {
    const item = entry as Record<string, unknown> | null;
    // "osu.Game.Skinning.LegacyScoreCounter, osu.Game, Version=..."
    const type = typeof item?.Type === "string" ? item.Type.split(",")[0].split(".").pop() : null;
    if (!item || !type) return [];
    return [{
      type,
      position: vector(item.Position, 0),
      rotation: finite(item.Rotation) ?? 0,
      scale: vector(item.Scale, 1),
      width: finite(item.Width),
      height: finite(item.Height),
      anchor: finite(item.Anchor) ?? TOP_LEFT,
      origin: finite(item.Origin) ?? TOP_LEFT,
      settings: item.Settings && typeof item.Settings === "object" ? item.Settings as Record<string, unknown> : {},
    }];
  });
}

async function readLists(archive: OskArchive, name: string): Promise<Record<string, unknown> | null> {
  const path = [...archive.lookup.keys()].filter((key) => key === name || key.endsWith(`/${name}`)).sort((a, b) => a.length - b.length)[0];
  const file = path ? archive.lookup.get(path) : undefined;
  if (!file) return null;
  try {
    const parsed = JSON.parse((await file.async("string")).replace(/^\uFEFF/, "")) as { DrawableInfo?: Record<string, unknown> } | null;
    return parsed?.DrawableInfo ?? null;
  } catch {
    return null;
  }
}

// Null for a skin with no HUD layout of its own.
export async function readHudLayout(archive: OskArchive, comboPosition: number | null): Promise<HudLayout | null> {
  const [screen, stage] = await Promise.all([
    readLists(archive, "mainhudcomponents.json"),
    readLists(archive, "playfield.json"),
  ]);
  if (!screen && !stage) return null;
  return {
    screen: [
      ...(parseHudPieces(screen?.global) ?? classicScreen()),
      ...(parseHudPieces(screen?.mania) ?? classicMania(comboPosition)),
    ],
    stage: parseHudPieces(stage?.mania) ?? [],
  };
}
