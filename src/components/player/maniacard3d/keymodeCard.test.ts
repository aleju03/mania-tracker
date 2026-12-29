import { describe, expect, test } from "vitest";
import type { LiveKeymodePpPlay } from "#/lib/live-backend";
import { computeManiaSkills } from "#/lib/maniacard";
import type { OsuScore } from "#/lib/types";
import { buildKeymodeCardInput, getCardKeyModes, MIN_KEYMODE_CARD_PLAYS } from "./keymodeCard";

const plays = (keys: number, count: number, convert = false) =>
  Array.from({ length: count }, (_, id) => ({ id: keys * 1000 + id, pp: 500 - id, beatmap: { id: keys * 1000 + id, cs: keys, convert } }) as unknown as OsuScore);

const viewer = { id: 1, username: "player", avatar_url: "", country_code: "CR" };
const user = { ...viewer, statistics: { global_rank: 10, pp: 15_000 } };

const tracked = (beatmapId: number, overrides: Partial<LiveKeymodePpPlay> = {}): LiveKeymodePpPlay => ({
  beatmapId, keyCount: 7, pp: 200, beatmapsetId: 1, title: null, artist: null, version: null, accuracy: 0.97, rank: "S",
  mods: [], playedAt: null, maxCombo: 900, hasReplay: null, soloScoreId: beatmapId, totalScore: null, legacyScoreId: null,
  statistics: { perfect: 900, great: 300, miss: 2 }, creator: null, stars: 5, bpm: 180,
  chart: { notes: 1000, holds: 200, od: 8, drain: 8, length: 120, maxCombo: 1400 },
  ...overrides,
});

const build = (windowScores: OsuScore[], trackedPlays: LiveKeymodePpPlay[], variants = [{ variant: "4k", pp: 13_000 }, { variant: "7k", pp: 9_000 }]) =>
  buildKeymodeCardInput({ user, viewer, windowScores, trackedPlays, keyMode: "7k", variants });

describe("getCardKeyModes", () => {
  test("offers the keymodes with enough plays, when there are at least two", () => {
    expect(getCardKeyModes([...plays(4, 150), ...plays(7, MIN_KEYMODE_CARD_PLAYS)])).toEqual(["4k", "7k"]);
    expect(getCardKeyModes([...plays(4, 150), ...plays(7, MIN_KEYMODE_CARD_PLAYS - 1)])).toEqual([]);
    expect(getCardKeyModes([...plays(7, 40), ...plays(6, 90), ...plays(4, 5)])).toEqual(["6k", "7k"]);
  });

  test("counts tracked plays for a keymode with none in the top 200", () => {
    expect(getCardKeyModes(plays(4, 200), [{ keyCount: 7, count: 30 }])).toEqual(["4k", "7k"]);
    expect(getCardKeyModes(plays(4, 200), [{ keyCount: 6, count: 30 }, { keyCount: 5, count: 3 }])).toEqual(["4k", "6k"]);
  });

  test("does not count converts", () => {
    expect(getCardKeyModes([...plays(4, 150), ...plays(7, 50, true)])).toEqual([]);
  });
});

describe("buildKeymodeCardInput", () => {
  test("uses the keymode's own plays and pp, best first, each map once", () => {
    const input = build([...plays(4, 30), ...plays(7, 2)], [tracked(7000), tracked(1), tracked(2, { pp: 600 }), tracked(3, { keyCount: 4 })]);
    expect(input.scores.map((score) => [score.beatmap.id, score.pp])).toEqual([[2, 600], [7000, 500], [7001, 499], [1, 200]]);
    expect(input.user.statistics).toEqual({ global_rank: 10, pp: 9_000 });
  });

  test("rates a card from tracked plays alone", () => {
    const skills = computeManiaSkills(build([], [tracked(1), tracked(2)]).scores, { globalPp: 9_000 });
    expect(skills).toMatchObject({ mainKeyMode: 7, sampleSize: 2 });
  });

  test("keeps the map's 1.0x numbers and the exact speed on a rate-modded play", () => {
    const [score] = build([], [tracked(1, { mods: ["DT"], rate: 1.2 })]).scores;
    expect(score.beatmap).toMatchObject({ difficulty_rating: 5, bpm: 180 });
    expect(score.mods).toEqual([{ acronym: "DT", settings: { speed_change: 1.2 } }]);
  });

  test("reads an unknown combo as full and leaves out a play with no chart data", () => {
    const { scores } = build([], [tracked(1, { maxCombo: null }), tracked(2, { chart: null })]);
    expect(scores).toHaveLength(1);
    expect(scores[0].max_combo).toBe(1400);
  });

  test("leaves pp at 0 when osu! gives no total for the keymode", () => {
    expect(build(plays(7, 30), [], []).user.statistics?.pp).toBe(0);
  });
});
