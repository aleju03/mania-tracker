import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { openOskArchive } from "../replay-skin-import";
import { anchorFraction, darken, multiply, parseColour } from "./box";
import { parseHudPieces, readHudLayout } from "./layout-file";
import { beatmapAttributeText, HUD_PIECES } from "./pieces";
import { hudUiScale } from "./render";

async function archive(files: Record<string, unknown>) {
  const zip = new JSZip();
  zip.file("skin.ini", "[General]\nName: Test\n");
  for (const [name, body] of Object.entries(files)) zip.file(name, JSON.stringify(body));
  return openOskArchive(await zip.generateAsync({ type: "arraybuffer" }));
}

const component = (type: string, extra: object = {}) => ({
  Type: `osu.Game.Skinning.${type}, osu.Game, Version=2026.1117.0.0, Culture=neutral, PublicKeyToken=null`,
  Position: { x: 5, y: -3 },
  Rotation: 0,
  Scale: { x: 0.5, y: 0.5 },
  Anchor: 33,
  Origin: 33,
  Settings: {},
  ...extra,
});

describe("readHudLayout", () => {
  it("reads the shared list, then mania's, and keeps the stage's apart", async () => {
    const layout = await readHudLayout(await archive({
      "MainHUDComponents.json": { DrawableInfo: { global: [component("LegacyScoreCounter")], osu: [component("LegacyDefaultComboCounter")], mania: [component("ArgonManiaComboCounter")] } },
      "Playfield.json": { DrawableInfo: { mania: [component("BoxElement")] } },
    }), null);
    expect(layout?.screen.map((piece) => piece.type)).toEqual(["LegacyScoreCounter", "ArgonManiaComboCounter"]);
    expect(layout?.stage.map((piece) => piece.type)).toEqual(["BoxElement"]);
    expect(layout?.screen[0]).toMatchObject({ position: { x: 5, y: -3 }, scale: { x: 0.5, y: 0.5 }, anchor: 33 });
  });

  it("lays out lazer's classic pieces for a list the skin never edited", async () => {
    const layout = await readHudLayout(await archive({ "Playfield.json": { DrawableInfo: { mania: [] } } }), 200);
    expect(layout?.stage).toEqual([]);
    expect(layout?.screen.map((piece) => piece.type)).toContain("LegacyHealthDisplay");
    expect(layout?.screen.find((piece) => piece.type === "LegacyManiaComboCounter")?.position.y).toBe(200);
    // Emptied on purpose is not the same as never edited.
    const emptied = await readHudLayout(await archive({ "MainHUDComponents.json": { DrawableInfo: { global: [], mania: [] } } }), null);
    expect(emptied?.screen).toEqual([]);
  });

  it("has nothing for a skin without a layout, or with a broken one", async () => {
    expect(await readHudLayout(await archive({}), null)).toBeNull();
    expect(await readHudLayout(await archive({ "MainHUDComponents.json": "not a layout" }), null)).toBeNull();
    expect(parseHudPieces([null, {}, { Type: 3 }, component("BPMCounter", { Position: null, Scale: null })])).toMatchObject([
      { type: "BPMCounter", position: { x: 0, y: 0 }, scale: { x: 1, y: 1 } },
    ]);
  });
});

describe("HUD_PIECES", () => {
  it("covers every piece lazer's skin editor offers on the gameplay HUD", () => {
    for (const type of [
      "ArgonAccuracyCounter", "ArgonComboCounter", "ArgonHealthDisplay", "ArgonJudgementCounterDisplay", "ArgonKeyCounterDisplay",
      "ArgonManiaComboCounter", "ArgonPerformancePointsCounter", "ArgonScoreCounter", "ArgonSongProgress", "ArgonUnstableRateCounter",
      "ArgonWedgePiece", "BPMCounter", "BarHitErrorMeter", "BeatmapAttributeText", "BigBlackBox", "BoxElement", "ClicksPerSecondCounter",
      "ColourHitErrorMeter", "DefaultAccuracyCounter", "DefaultComboCounter", "DefaultHealthDisplay", "DefaultKeyCounterDisplay",
      "DefaultRankDisplay", "DefaultScoreCounter", "DefaultSongProgress", "DrawableGameplayLeaderboard", "FlowKeyCounterDisplay",
      "JudgementCounterDisplay", "LegacyAccuracyCounter", "LegacyBarHitErrorMeter", "LegacyDefaultComboCounter", "LegacyHealthDisplay",
      "LegacyKeyCounterDisplay", "LegacyManiaComboCounter", "LegacyPerformancePointsCounter", "LegacyRankDisplay", "LegacyScoreCounter",
      "LegacySongProgress", "LongestComboCounter", "PerformancePointsCounter", "PlayerAvatar", "PlayerFlag", "PlayerName", "PlayerTeamFlag",
      "SkinnableModDisplay", "SkinnableSprite", "SpectatorList", "TextElement", "TrianglesPerformancePointsCounter", "TrianglesUnstableRateCounter",
    ]) expect(HUD_PIECES[type], type).toBeTypeOf("function");
  });
});

describe("beatmapAttributeText", () => {
  it("fills the template, by number or by name", () => {
    expect(beatmapAttributeText({ attribute: 8, template: "{Label}: {Value}" }, 4)).toBe("Creator: Mapper");
    expect(beatmapAttributeText({ attribute: "Title", template: "{Value} [{DifficultyName}] {CircleSize}K {Nope}" }, 7)).toBe("Song title [Difficulty] 7K {Nope}");
  });
});

describe("hudUiScale", () => {
  it("takes the scale a skin says it is made for", () => {
    expect(hudUiScale("Panels 7k & 4k [UI scale 0.95x]")).toBe(0.95);
    expect(hudUiScale("Panels FOR LAZER !!! 0.90x SCALE")).toBe(0.9);
    expect(hudUiScale("Panels\nFor the intended alignment use UI scaling of 0.95x")).toBe(0.95);
  });

  it("ignores numbers that are not one", () => {
    expect(hudUiScale("circles v1.2 (bars)")).toBe(1);
    expect(hudUiScale("full scale 0.2 edit")).toBe(1);
    expect(hudUiScale("upscaled 1.5")).toBe(1);
  });
});

describe("layout helpers", () => {
  it("reads osu!framework's anchors", () => {
    expect(anchorFraction(1 | 8)).toEqual({ x: 0, y: 0 });
    expect(anchorFraction(2 | 16)).toEqual({ x: 0.5, y: 0.5 });
    expect(anchorFraction(4 | 32)).toEqual({ x: 1, y: 1 });
  });

  it("reads and combines colours", () => {
    expect(parseColour("#66CCFF")).toEqual([102, 204, 255, 1]);
    expect(parseColour("nonsense")).toEqual([255, 255, 255, 1]);
    expect(multiply([255, 128, 0, 0.5], [128, 255, 255, 0.5])).toEqual([128, 128, 0, 0.25]);
    expect(darken([130, 130, 130, 1], 0.3)[0]).toBeCloseTo(100);
  });
});
