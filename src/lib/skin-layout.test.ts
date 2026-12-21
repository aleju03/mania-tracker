import { describe, expect, it } from "vitest";
import {
  applySkinLayout,
  keyTransform,
  centeredColumnStart,
  columnLists,
  maniaBlockHas,
  skinIniOverrides,
  type SkinLayoutBase,
} from "./skin-layout";
import { DEFAULT_REPLAY_SKIN_SETTINGS, getReplaySkinProfile } from "./replay-skin";

function base(overrides: Partial<SkinLayoutBase> = {}): SkinLayoutBase {
  return {
    keys: 4,
    values: { hitPosition: 430, columnWidth: 70, columnSpacing: 0, columnStart: 287, scorePosition: 300, comboPosition: 111, judgementLine: 1, stageHint: 1 },
    columnWidths: [70, 70, 70, 70],
    columnSpacings: [0, 0, 0],
    noteHeightScale: 70,
    fixedNoteHeight: false,
    lazer: false,
    keyImages: [["skin/k1.png", "skin/k1d.png"], ["skin/k2.png", null], ["skin/k2.png", null], ["skin/k1.png", "skin/k1d.png"]],
    ...overrides,
  };
}

describe("skin layout", () => {
  it("keeps a skin's column proportions when the width changes", () => {
    const seven = base({
      keys: 7,
      values: { ...base().values, columnWidth: 60 },
      columnWidths: [60, 60, 60, 80, 60, 60, 60],
      columnSpacings: [0, 0, 0, 0, 0, 0],
    });
    expect(columnLists(seven, { ...seven.values, columnWidth: 45 }).widths).toEqual([45, 45, 45, 60, 45, 45, 45]);
  });

  it("grows the stage from its centre", () => {
    const b = base();
    // 4 x 70 -> 4 x 60: 40 narrower, so the left edge moves 20 right.
    expect(centeredColumnStart(b, { ...b.values, columnWidth: 60 })).toBe(307);
  });

  it("writes only what changed, as skin.ini lists", () => {
    const b = base();
    expect(skinIniOverrides(b, b.values)).toBeNull();
    // Receptors move with the hit line: 20 units lower.
    expect(skinIniOverrides(b, { ...b.values, hitPosition: 450 })).toEqual({
      HitPosition: 450,
      KeyImages: b.keyImages,
      KeyScale: 1,
      KeyShift: -20,
    });
    // Narrower columns shrink the receptors with the notes, then re-seat
    // them on the hit line (50 units up): 50 - 50 * 60/70.
    expect(skinIniOverrides(b, { ...b.values, columnWidth: 60 })).toEqual({
      ColumnWidth: [60, 60, 60, 60],
      KeyImages: b.keyImages,
      KeyScale: 0.857,
      KeyShift: 7.15,
    });
    expect(skinIniOverrides({ ...b, fixedNoteHeight: true }, { ...b.values, columnWidth: 60 })).toEqual({ ColumnWidth: [60, 60, 60, 60] });
  });

  it("scales note height with the columns unless the skin pins it", () => {
    const b = base();
    const loose = getReplaySkinProfile(applySkinLayout(DEFAULT_REPLAY_SKIN_SETTINGS, b, { ...b.values, columnWidth: 35 }), 4);
    expect(loose.noteHeightScale).toBe(35);
    const pinned = getReplaySkinProfile(
      applySkinLayout(DEFAULT_REPLAY_SKIN_SETTINGS, { ...b, fixedNoteHeight: true }, { ...b.values, columnWidth: 35 }),
      4,
    );
    expect(pinned.noteHeightScale).toBe(getReplaySkinProfile(DEFAULT_REPLAY_SKIN_SETTINGS, 4).noteHeightScale);
  });

  it("turns the judgement line and stage hint off", () => {
    const b = base();
    expect(skinIniOverrides(b, { ...b.values, judgementLine: 0, stageHint: 0 })).toEqual({ JudgementLine: 0, StageHint: 0 });
    const profile = getReplaySkinProfile(applySkinLayout(DEFAULT_REPLAY_SKIN_SETTINGS, b, { ...b.values, judgementLine: 0, stageHint: 0 }), 4);
    expect(profile.judgementLine).toBe(false);
    expect(profile.defaultStage).not.toContain("hint");
    expect(profile.assets.stage.hint).toBeUndefined();
  });

  it("keeps whatever sat on the hit line on it", () => {
    const b = base();
    const values = { ...b.values, hitPosition: 400, columnWidth: 35 };
    const { scale, shift } = keyTransform(b, values);
    // The skin's hit line, 50 units up, lands on the new one, 80 units up.
    expect((480 - b.values.hitPosition) * scale + shift).toBeCloseTo(480 - values.hitPosition, 1);
  });

  it("moves the column light with the receptors", () => {
    const b = base();
    const profile = getReplaySkinProfile(applySkinLayout(DEFAULT_REPLAY_SKIN_SETTINGS, b, { ...b.values, hitPosition: 410 }), 4);
    // Hit line 20 units higher, light (default 413) 20 higher too.
    expect(profile.lightPosition).toBe(393);
  });

  it("reads WidthForNoteHeightScale from the first block for the key count only", () => {
    const ini = "[Mania]\nKeys: 4\nWidthForNoteHeightScale: 50\n\n[Mania]\nKeys: 7\nHitPosition: 400\n";
    expect(maniaBlockHas(ini, 4, "WidthForNoteHeightScale")).toBe(true);
    expect(maniaBlockHas(ini, 7, "WidthForNoteHeightScale")).toBe(false);
    expect(maniaBlockHas(ini, 7, "HitPosition")).toBe(true);
  });
});
