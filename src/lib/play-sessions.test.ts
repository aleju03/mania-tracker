import { describe, expect, it } from "vitest";
import type { LivePlayerActivityDay, LivePlayerActivityMap } from "./live-backend";
import {
  buildActivitySessions, buildRecentSessions, fallbackCompleteSince, getSessionStats, groupSessionLines,
  joinSessions, sessionDayKey, sessionForKey, sessionIsOnDay, wholeRecentSessions,
} from "./play-sessions";
import type { OsuScore } from "./types";

const viewer = { id: 7, username: "Tester", avatar_url: "https://a/7.png", country_code: "CR" };
const BASE = Date.parse("2026-12-20T12:00:00.000Z");
const MINUTE = 60_000;

function play(minutes: number, overrides: Record<string, unknown> = {}): OsuScore {
  return {
    id: 1000 + minutes, user_id: 7, passed: true, rank: "S", accuracy: 0.97, pp: 100 + minutes, mods: [], max_combo: 1,
    statistics: { count_geki: 80, count_300: 10, count_katu: 5, count_100: 3, count_50: 1, count_miss: 1 },
    ended_at: new Date(BASE + minutes * MINUTE).toISOString(),
    beatmap: { id: minutes + 1, cs: 4 }, beatmapset: { id: 1 }, ...overrides,
  } as unknown as OsuScore;
}

function dayMap(beatmapId: number, playedAt: number, keyCount = 4): LivePlayerActivityMap {
  return {
    key: String(beatmapId), beatmapId, beatmapsetId: 5, title: "t", artist: "a", version: "v", coverUrl: "https://cover/list.jpg",
    plays: 1, accuracy: 0.95, pp: 200, rank: "S", mods: [], keyCount, skills: null,
    play: {
      soloScoreId: beatmapId, legacyScoreId: null, isLazer: true, hasReplay: false, maxCombo: 10, totalScore: 1,
      statistics: { perfect: 10 }, playedAt: new Date(playedAt).toISOString(),
    },
  };
}

function segment(sessionIndex: number, startAt: number, endAt: number, playCount: number, keyCount: number | null = 4) {
  return {
    key: `${sessionIndex}:${startAt}`, sessionIndex, startAt: new Date(startAt).toISOString(), endAt: new Date(endAt).toISOString(),
    playCount, keyCount, primarySkill: "stream", patterns: null,
  } as unknown as LivePlayerActivityDay["timeline"][number];
}

function day(timeline: LivePlayerActivityDay["timeline"], maps: LivePlayerActivityMap[]): LivePlayerActivityDay {
  return { date: "2026-12-20", scoreCount: 0, passedCount: 0, sessionCount: 0, mapCount: maps.length, maps, skills: null, timeline };
}

describe("buildRecentSessions", () => {
  it("starts a session after a break longer than 45 minutes", () => {
    const sessions = buildRecentSessions([play(0), play(45), play(91), play(100)], 0);
    expect(sessions.map((session) => session.plays.map((score) => score.beatmap?.id))).toEqual([[101, 92], [46, 1]]);
    expect(sessions[1]).toMatchObject({ startMs: BASE, endMs: BASE + 45 * MINUTE, playCount: 2, source: "recent" });
  });

  it("begins a session when its first play began", () => {
    const began = (overrides: Record<string, unknown>) => buildRecentSessions([play(0, overrides), play(10)], 0)[0].beganMs;
    const beatmap = { id: 1, cs: 4, total_length: 180 };
    expect(began({})).toBe(BASE);
    expect(began({ beatmap })).toBe(BASE - 3 * MINUTE);
    expect(began({ beatmap, mods: [{ acronym: "DT" }] })).toBe(BASE - 2 * MINUTE);
    expect(began({ beatmap, passed: false })).toBe(BASE);
    expect(began({ beatmap, passed: false, started_at: new Date(BASE - MINUTE).toISOString() })).toBe(BASE - MINUTE);
  });

  it("marks a session that may start before the list does", () => {
    const sessions = buildRecentSessions([play(0), play(200)], BASE - 10 * MINUTE);
    expect(sessions.map((session) => session.cut)).toEqual([false, true]);
    expect(wholeRecentSessions(sessions)).toEqual([sessions[0]]);
    // A sitting longer than the whole list still shows, without totals it cannot know.
    const only = buildRecentSessions([play(0), play(5)], BASE);
    expect(wholeRecentSessions(only)).toHaveLength(1);
    expect(getSessionStats(only[0])).toEqual({ notes: null, accuracy: null, bestPp: null });
  });
});

describe("fallbackCompleteSince", () => {
  it("trusts the list only from its oldest import, or 14 days", () => {
    const now = BASE + 24 * 60 * MINUTE;
    expect(fallbackCompleteSince([play(0)], [], now)).toBe(now - 14 * 24 * 60 * MINUTE);
    expect(fallbackCompleteSince([play(0)], [play(30), play(60)], now)).toBe(BASE + 30 * MINUTE);
    expect(fallbackCompleteSince(Array.from({ length: 100 }, (_, index) => play(index)), [], now)).toBe(BASE);
  });
});

describe("getSessionStats", () => {
  it("counts hit notes without misses, and averages passes only", () => {
    const [session] = buildRecentSessions([
      play(0, { accuracy: 0.9 }),
      play(5, { passed: false, rank: "F", pp: null }),
      play(6, { companella: { importId: "x", client: "etterna" }, pp: null }),
    ], 0);
    const stats = getSessionStats(session);
    expect(stats.notes).toBe(3 * 99);
    expect(stats.bestPp).toBe(100);
    const [alone] = buildRecentSessions([play(0, { accuracy: 0.9 })], 0);
    expect(stats.accuracy).toBe(getSessionStats(alone).accuracy);
  });
});

describe("buildActivitySessions", () => {
  it("puts a day's stored plays in the session they were set in", () => {
    const sessions = buildActivitySessions(day(
      [segment(1, BASE, BASE + 10 * MINUTE, 2), segment(1, BASE + 12 * MINUTE, BASE + 20 * MINUTE, 3, 7), segment(2, BASE + 300 * MINUTE, BASE + 310 * MINUTE, 1)],
      [dayMap(1, BASE), dayMap(2, BASE + 15 * MINUTE, 7), dayMap(3, BASE + 310 * MINUTE), dayMap(4, BASE + 200 * MINUTE)],
    ), viewer);
    expect(sessions.map((session) => [session.playCount, session.plays.map((score) => score.beatmap?.id)])).toEqual([[1, [3]], [5, [2, 1]]]);
    expect(sessions[0].plays[0].beatmapset?.covers?.list).toBe("https://cover/list.jpg");
    // Two of five plays are kept, so nothing that needs all of them is claimed.
    expect(getSessionStats(sessions[1])).toEqual({ notes: null, accuracy: null, bestPp: 200 });
    expect(sessionForKey(sessions[1], 7)).toMatchObject({ playCount: 3 });
    expect(sessionForKey(sessions[1], 5)).toBeNull();
  });
});

describe("joinSessions", () => {
  it("adds only the sessions that ended before the recent ones, and joins the halves of a midnight", () => {
    const recent = buildRecentSessions([play(600), play(610)], 0);
    const midnight = BASE + 200 * MINUTE;
    const after = buildActivitySessions(day([segment(1, midnight + MINUTE, midnight + 20 * MINUTE, 4), segment(2, BASE + 600 * MINUTE, BASE + 610 * MINUTE, 2)], []), viewer);
    const before = buildActivitySessions(day([segment(1, midnight - 30 * MINUTE, midnight - MINUTE, 3)], []), viewer);
    const joined = joinSessions(recent, [...before, ...after]);
    expect(joined.map((session) => session.playCount)).toEqual([2, 7]);
    expect(joined[1]).toMatchObject({ startMs: midnight - 30 * MINUTE, endMs: midnight + 20 * MINUTE });
  });
});

describe("groupSessionLines", () => {
  it("shares one line between a day's single plays, never with the newest session", () => {
    const sessions = buildRecentSessions([play(0), play(100), play(200), play(300), play(400), play(405)], 0);
    expect(groupSessionLines(sessions, "UTC").map((line) => line.sessions.length)).toEqual([1, 4]);
    const singles = buildRecentSessions([play(0), play(100), play(200)], 0);
    expect(groupSessionLines(singles, "UTC").map((line) => line.sessions.length)).toEqual([1, 2]);
  });
});

describe("session days", () => {
  it("reads the day in the player's timezone, and keeps a session on both days it touches", () => {
    const late = Date.parse("2026-12-20T23:50:00.000Z");
    expect(sessionDayKey(late, "UTC")).toBe("2026-12-20");
    expect(sessionDayKey(late, "Europe/Moscow")).toBe("2026-12-21");
    const [session] = buildRecentSessions([play((late - BASE) / MINUTE), play((late - BASE) / MINUTE + 20)], 0);
    expect(["2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22"].map((key) => sessionIsOnDay(session, key, "UTC"))).toEqual([false, true, true, false]);
  });
});
