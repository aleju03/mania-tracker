import { describe, expect, it } from "vitest";
import type { ManiaNote } from "./beatmap-parser";
import {
  calculateReplayAccuracy,
  getManiaReplayHitWindows,
  getManiaReplayRuleset,
  simulateManiaReplayJudgements,
} from "#replay-judge/mania-replay-judgement";
import { getManiaAccuracyFromCounts, scoreUsesLazerScoring } from "./score";

const hold: ManiaNote = { column: 0, time: 1000, endTime: 2000, isHold: true };

describe("stable ScoreV2 replays", () => {
  it.each(["SV2", "V2"])("recognizes %s without identifying the replay as lazer", (mod) => {
    expect(scoreUsesLazerScoring(null, 20260820)).toBe(false);
    const ruleset = getManiaReplayRuleset(false, ["DT", mod]);
    expect(ruleset.accuracyMode).toBe("stable-scorev2");
    expect(ruleset.speedMultiplier).toBe(1.5);
    expect(ruleset.useClassicWindows).toBe(false);
    expect(getManiaReplayHitWindows(5, ruleset).perfect).toBe(29.5);
    expect(getManiaReplayHitWindows(5, getManiaReplayRuleset(false, ["DT"])).perfect).toBe(24.5);
  });

  it("counts the head and tail separately, with lenient release windows", () => {
    const ruleset = getManiaReplayRuleset(false, ["SV2"]);
    const windows = getManiaReplayHitWindows(5, ruleset);
    const { events } = simulateManiaReplayJudgements(
      [hold], [[{ start: 1030, end: 2025 }]], 1, windows, ruleset.accuracyMode,
    );
    expect(events.map(({ part, judgment, time }) => ({ part, judgment, time }))).toEqual([
      { part: "hold-head", judgment: 2, time: 1030 },
      { part: "hold-tail", judgment: 1, time: 2025 },
    ]);
  });

  it("caps a re-grabbed hold's tail after a body break", () => {
    const ruleset = getManiaReplayRuleset(false, ["SV2"]);
    const { events } = simulateManiaReplayJudgements(
      [hold], [[{ start: 1000, end: 1200 }, { start: 1800, end: 2000 }]], 1,
      getManiaReplayHitWindows(5, ruleset), ruleset.accuracyMode,
    );
    expect(events.map(({ part, judgment }) => [part, judgment])).toEqual([
      ["hold-head", 1], ["hold-break", null], ["hold-tail", 5],
    ]);
  });

  // Each row was played back in stable at OD8 (Good 73, OK 103, Meh 127, miss
  // gate 164); grades are in note order, a hold's head before its tail.
  it.each<{ name: string; notes: [number, number?][]; keys: [number, number][]; grades: number[] }>([
    { name: "a hold missed early is done once its release is judged", notes: [[0, 67], [134, 267]], keys: [[-133, -28], [47, 118], [203, 272]], grades: [6, 3, 4, 5] },
    { name: "one dropped sooner keeps presses until its head window closes", notes: [[0, 67], [227, 427]], keys: [[-150, -140], [125, 427]], grades: [6, 6, 6, 6] },
    { name: "then the next note gets them", notes: [[0, 67], [227, 427]], keys: [[-150, -140], [133, 427]], grades: [6, 6, 4, 1] },
    { name: "a short hold hit early can't be pressed again near its tail", notes: [[0, 100]], keys: [[-109, -101], [63, 166]], grades: [5, 6] },
    { name: "a dropped hold still takes a press the next note can't", notes: [[0, 400], [560, 710]], keys: [[0, 250], [410, 415], [555, 710]], grades: [1, 5, 1, 1] },
    { name: "an untouched hold gives way to the next note", notes: [[0, 200], [267, 467]], keys: [[180, 467]], grades: [6, 6, 4, 1] },
    { name: "an untouched hold uses up a press the next note can't take", notes: [[0, 200], [320, 520]], keys: [[180, 520]], grades: [6, 6, 6, 6] },
    { name: "an untouched hold can be caught after its tail", notes: [[0, 200]], keys: [[210, 240]], grades: [6, 2] },
    { name: "a late catch let go before the tail's Meh window is capped", notes: [[0, 400]], keys: [[135, 270]], grades: [6, 5] },
    { name: "a key held across the head and into the tail ends the hold", notes: [[0], [67, 201]], keys: [[40, 203], [228, 236]], grades: [2, 6, 6] },
    { name: "a key held across the head and let go sooner breaks it", notes: [[0], [67, 600]], keys: [[40, 300], [400, 600]], grades: [2, 6, 5] },
  ])("gives each press to the note stable gives it: $name", ({ notes, keys, grades }) => {
    const ruleset = getManiaReplayRuleset(false, ["SV2"]);
    const { events } = simulateManiaReplayJudgements(
      notes.map(([start, end]) => ({ column: 0, time: 1000 + start, endTime: 1000 + (end ?? start), isHold: end != null })),
      [keys.map(([start, end]) => ({ start: 1000 + start, end: 1000 + end }))],
      1, getManiaReplayHitWindows(8, ruleset), ruleset.accuracyMode, { legacyReplayFrameRounding: true },
    );
    const judged = events.filter((event) => event.judgment != null)
      .sort((x, y) => x.noteIndex - y.noteIndex || (x.part === "hold-head" ? -1 : 1));
    expect(judged.map((event) => event.judgment)).toEqual(grades);
  });

  it("does not widen the early-press gate under EZ", () => {
    const ruleset = getManiaReplayRuleset(false, ["EZ", "SV2"]);
    const { events } = simulateManiaReplayJudgements(
      [{ column: 0, time: 1000, endTime: 1000, isHold: false }], [[{ start: 820, end: 860 }, { start: 1005, end: 1040 }]],
      1, getManiaReplayHitWindows(8, ruleset), ruleset.accuracyMode, { legacyReplayFrameRounding: true },
    );
    expect(events.map(({ judgment, offsetMs }) => [judgment, offsetMs])).toEqual([[1, 5]]);
  });

  // Probed case by case in stable at OD8 (Meh 127, so the cut-off is 190 ms).
  it.each([
    { name: "let go near the tail", release: 1810, press: null, tap: null, grades: [1, 5] },
    { name: "let go too early", release: 1809, press: null, tap: null, grades: [1, 6] },
    { name: "let go too early, caught just after the tail", release: 1800, press: 2110, tap: null, grades: [1, 5] },
    { name: "let go too early, caught too late", release: 1800, press: 2126, tap: null, grades: [1, 6] },
    { name: "let go too early, the next note out of reach", release: 1800, press: 2020, tap: 2182, grades: [1, 5, 6] },
    { name: "let go too early, the next note in reach", release: 1800, press: 2060, tap: 2182, grades: [1, 6, 5] },
    { name: "let go near the tail, the press goes to the next note", release: 1860, press: 2050, tap: 2091, grades: [1, 5, 3] },
  ])("judges a dropped hold as stable does: $name", ({ release, press, tap, grades }) => {
    const ruleset = getManiaReplayRuleset(false, ["SV2"]);
    const notes = tap == null ? [hold] : [hold, { column: 0, time: tap, endTime: tap, isHold: false }];
    const segments = [{ start: 1000, end: release }, ...(press == null ? [] : [{ start: press, end: press + 40 }])];
    const { events } = simulateManiaReplayJudgements(
      notes, [segments], 1, getManiaReplayHitWindows(8, ruleset), ruleset.accuracyMode, { legacyReplayFrameRounding: true },
    );
    const judged = events.filter((event) => event.judgment != null).sort((x, y) => x.noteIndex - y.noteIndex || (x.part === "hold-head" ? -1 : 1));
    expect(judged.map((event) => event.judgment)).toEqual(grades);
  });

  it("keeps the re-grab press with the broken hold instead of reusing it for the next note", () => {
    const ruleset = getManiaReplayRuleset(false, ["SV2"]);
    const notes = [hold, { column: 0, time: 2150, endTime: 2150, isHold: false }];
    // Let go well before the tail's input window, so the re-grab decides it.
    const { events } = simulateManiaReplayJudgements(notes, [[
      { start: 1000, end: 1600 },
      { start: 1980, end: 2010 },
      { start: 2155, end: 2170 },
    ]], 1, getManiaReplayHitWindows(5, ruleset), ruleset.accuracyMode);
    expect(events.map(({ part, judgment, time }) => [part, judgment, time])).toEqual([
      ["hold-head", 1, 1000],
      ["hold-break", null, 1600],
      ["hold-tail", 5, 2010],
      ["note", 1, 2155],
    ]);
  });

  it("leaves a press after the broken hold's deadline available to the next note", () => {
    const ruleset = getManiaReplayRuleset(false, ["SV2"]);
    const { events } = simulateManiaReplayJudgements(
      [hold, { column: 0, time: 2300, endTime: 2300, isHold: false }],
      [[{ start: 1000, end: 1500 }, { start: 2300, end: 2320 }]],
      1, getManiaReplayHitWindows(5, ruleset), ruleset.accuracyMode,
    );
    expect(events.filter((event) => event.part === "hold-tail").map((event) => event.judgment)).toEqual([6]);
    expect(events.find((event) => event.part === "note")).toMatchObject({ judgment: 1, time: 2300 });
  });

  it("consumes a recovery press for a missed head, without capping its tail, before judging the following note", () => {
    const ruleset = getManiaReplayRuleset(false, ["SV2"]);
    const { events } = simulateManiaReplayJudgements(
      [hold, { column: 0, time: 2150, endTime: 2150, isHold: false }],
      [[{ start: 1950, end: 2020 }, { start: 2155, end: 2170 }]],
      1, getManiaReplayHitWindows(5, ruleset), ruleset.accuracyMode,
    );
    expect(events.map(({ part, judgment }) => [part, judgment])).toEqual([
      ["hold-head", 6], ["hold-tail", 1], ["note", 1],
    ]);
  });

  it("retains stable's late OK cutoff instead of accepting lazer's late Meh", () => {
    const ruleset = getManiaReplayRuleset(false, ["SV2"]);
    const windows = getManiaReplayHitWindows(5, ruleset);
    const note = { ...hold, endTime: hold.time, isHold: false };
    const segments = [[{ start: 1120, end: 1130 }]];
    const stable = simulateManiaReplayJudgements([note], segments, 1, windows, ruleset.accuracyMode);
    const lazer = simulateManiaReplayJudgements([note], segments, 1, windows, "lazer");
    expect(stable.events[0].judgment).toBe(6);
    expect(lazer.events[0].judgment).toBe(5);
  });

  it("gates early DT input on the unscaled miss window, including early Meh taps", () => {
    const ruleset = getManiaReplayRuleset(false, ["DT", "SV2"]);
    const { events } = simulateManiaReplayJudgements(
      [{ column: 0, time: 1000, endTime: 1000, isHold: false }],
      [[{ start: 832, end: 834 }, { start: 837, end: 900 }]],
      1, getManiaReplayHitWindows(7.6, ruleset), ruleset.accuracyMode,
      { speedMultiplier: 1.5 },
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ judgment: 5, time: 837, offsetMs: -163 });
  });

  it.each([
    { previousFrame: 1149, nextJudgment: 1, nextHitTime: 1323 },
    { previousFrame: 1156, nextJudgment: 5, nextHitTime: 1157 },
  ])("uses the previous replay frame to expire a tap ($previousFrame)", ({ previousFrame, nextJudgment, nextHitTime }) => {
    const ruleset = getManiaReplayRuleset(false, ["DT", "SV2"]);
    const { events } = simulateManiaReplayJudgements(
      [1000, 1320].map((time) => ({ column: 0, time, endTime: time, isHold: false })),
      [[{ startPrevious: previousFrame, start: 1157, end: 1200 }, { startPrevious: 1310, start: 1323, end: 1400 }]],
      1, getManiaReplayHitWindows(7.6, ruleset), ruleset.accuracyMode,
      { speedMultiplier: 1.5, legacyReplayFrameRounding: true },
    );
    expect(events.find((event) => event.noteIndex === 0)?.judgment).toBe(6);
    expect(events.find((event) => event.noteIndex === 1)).toMatchObject({ judgment: nextJudgment, time: nextHitTime });
  });

  it("gives an input at the next note's exact timestamp to that note", () => {
    const ruleset = getManiaReplayRuleset(false, ["DT", "SV2"]);
    const { events } = simulateManiaReplayJudgements(
      [66000, 66128].map((time) => ({ column: 0, time, endTime: time, isHold: false })),
      [[{ startPrevious: 66120, start: 66128, end: 66200 }]],
      1, getManiaReplayHitWindows(7.6, ruleset), ruleset.accuracyMode,
      { speedMultiplier: 1.5, legacyReplayFrameRounding: true },
    );
    expect(events.find((event) => event.noteIndex === 0)?.judgment).toBe(6);
    expect(events.find((event) => event.noteIndex === 1)).toMatchObject({ judgment: 1, time: 66128 });
  });

  it("does not let an untouched hold grab input after its tail has passed", () => {
    const ruleset = getManiaReplayRuleset(false, ["DT", "SV2"]);
    const { events } = simulateManiaReplayJudgements(
      [{ ...hold, endTime: 1100 }, { column: 0, time: 1250, endTime: 1250, isHold: false }],
      [[{ startPrevious: 1205, start: 1210, end: 1260 }]],
      1, getManiaReplayHitWindows(7.6, ruleset), ruleset.accuracyMode,
      { speedMultiplier: 1.5, legacyReplayFrameRounding: true },
    );
    expect(events.filter((event) => event.noteIndex === 0).map((event) => event.judgment)).toEqual([6, 6]);
    expect(events.find((event) => event.noteIndex === 1)).toMatchObject({ judgment: 2, time: 1210 });
  });

  it.each([
    { offset: -91, judgment: 2 }, { offset: -92, judgment: 3 },
    { offset: -166, judgment: 3 }, { offset: -167, judgment: 4 },
  ])("truncates the tail window before applying release lenience ($offset)", ({ offset, judgment }) => {
    const ruleset = getManiaReplayRuleset(false, ["DT", "SV2"]);
    const { events } = simulateManiaReplayJudgements(
      [hold], [[{ start: 1000, end: 2000 + offset }]],
      1, getManiaReplayHitWindows(7.6, ruleset), ruleset.accuracyMode, { speedMultiplier: 1.5 },
    );
    expect(events.find((event) => event.part === "hold-tail")?.judgment).toBe(judgment);
  });

  it("misses both components of an untouched hold", () => {
    const ruleset = getManiaReplayRuleset(false, ["SV2"]);
    const { events } = simulateManiaReplayJudgements(
      [hold], [[]], 1, getManiaReplayHitWindows(5, ruleset), ruleset.accuracyMode,
    );
    expect(events.map(({ part, judgment }) => [part, judgment])).toEqual([
      ["hold-head", 6], ["hold-tail", 6],
    ]);
  });

  it("matches the captured 83.36% accuracy from SWADEEF's ScoreV2 header", () => {
    const counts = [0, 2762, 2746, 1712, 633, 142, 182];
    expect(calculateReplayAccuracy(counts, "stable-scorev2")).toBeCloseTo(83.360966, 6);
    const stats = { count_geki: 2762, count_300: 2746, count_katu: 1712, count_100: 633, count_50: 142, count_miss: 182 };
    expect(getManiaAccuracyFromCounts(stats, false, ["DT", "SV2"]) * 100).toBeCloseTo(83.360966, 6);
    expect(getManiaAccuracyFromCounts(stats, false) * 100).toBeCloseTo(84.187355, 6);
  });
  // Cases below were played back in osu!stable (4K OD8, V2+NF, frame-exact
  // replay) and match its judgement counters.
  const sv2Od8 = () => {
    const ruleset = getManiaReplayRuleset(false, ["SV2"]);
    return { ruleset, windows: getManiaReplayHitWindows(8, ruleset) };
  };
  const judge = (notes: ManiaNote[], segments: Array<{ start: number; end: number }>) => {
    const { ruleset, windows } = sv2Od8();
    const { events } = simulateManiaReplayJudgements(notes, [segments], 1, windows, ruleset.accuracyMode);
    return events.filter((event) => event.judgment != null)
      .sort((a, b) => a.noteIndex - b.noteIndex || (a.part === "hold-tail" ? 1 : 0) - (b.part === "hold-tail" ? 1 : 0))
      .map(({ noteIndex, part, judgment }) => [noteIndex, part, judgment]);
  };

  it("does not cap a tail for a late-missed head", () => {
    expect(judge([{ column: 0, time: 1000, endTime: 1400, isHold: true }], [{ start: 1110, end: 1400 }]))
      .toEqual([[0, "hold-head", 6], [0, "hold-tail", 1]]);
    expect(judge([{ column: 0, time: 1000, endTime: 1069, isHold: true }], [{ start: 1108, end: 1202 }]))
      .toEqual([[0, "hold-head", 6], [0, "hold-tail", 4]]);
  });

  it("hits a head with an early press in the miss window", () => {
    expect(judge([{ column: 0, time: 1000, endTime: 1400, isHold: true }], [{ start: 860, end: 900 }, { start: 1100, end: 1400 }]))
      .toEqual([[0, "hold-head", 6], [0, "hold-tail", 5]]);
  });

  it("lets a head missed by an early press take one regrab before the next note", () => {
    expect(judge(
      [{ column: 0, time: 1000, endTime: 1200, isHold: true }, { column: 0, time: 1300, endTime: 1500, isHold: true }],
      [{ start: 860, end: 900 }, { start: 1150, end: 1190 }, { start: 1300, end: 1500 }],
    )).toEqual([[0, "hold-head", 6], [0, "hold-tail", 5], [1, "hold-head", 1], [1, "hold-tail", 1]]);
  });

  it("passes the same press to the next note when the head was hit", () => {
    expect(judge(
      [{ column: 0, time: 1000, endTime: 1200, isHold: true }, { column: 0, time: 1300, endTime: 1500, isHold: true }],
      [{ start: 1000, end: 1050 }, { start: 1150, end: 1190 }, { start: 1300, end: 1500 }],
    )).toEqual([[0, "hold-head", 1], [0, "hold-tail", 5], [1, "hold-head", 6], [1, "hold-tail", 5]]);
  });

  it("caps a release before the early Meh edge and misses one before the Meh lenience", () => {
    const tail = (release: number) => judge([{ column: 0, time: 1000, endTime: 1400, isHold: true }], [{ start: 1000, end: release }])[1][2];
    expect(tail(1400 - 120)).toBe(4);
    expect(tail(1400 - 140)).toBe(5);
    expect(tail(1400 - 189)).toBe(5);
    expect(tail(1400 - 191)).toBe(6);
    expect(tail(1400 - 220)).toBe(6);
  });
  it("keeps the OD's own early-press gate under HR", () => {
    const ruleset = getManiaReplayRuleset(false, ["HR", "SV2"]);
    const windows = getManiaReplayHitWindows(9, ruleset);
    const { events } = simulateManiaReplayJudgements(
      [{ column: 0, time: 1000, endTime: 1000, isHold: false }],
      [[{ start: 854, end: 863 }, { start: 985, end: 1072 }]], 1, windows, ruleset.accuracyMode,
    );
    // -146ms is past HR's 115ms miss window but inside OD9's 161ms gate.
    expect(events.filter((event) => event.judgment != null).map(({ judgment, offsetMs }) => [judgment, offsetMs])).toEqual([[6, -146]]);
  });
});
