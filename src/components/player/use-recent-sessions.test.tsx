// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OsuScore } from "../../lib/types";

const { fetchDay, fetchYear } = vi.hoisted(() => ({ fetchDay: vi.fn(), fetchYear: vi.fn() }));
vi.mock("../../lib/live-backend", async (original) => ({
  ...await original<typeof import("../../lib/live-backend")>(),
  isLiveBackendConfigured: () => true,
  fetchLivePlayerActivityDayDirect: (_user: number, _scope: string, day: string) => fetchDay(day),
  fetchLivePlayerActivityDirect: (_user: number, _scope: string, year: number) => fetchYear(year),
}));

const { useRecentSessions } = await import("./use-recent-sessions");

const viewer = { id: 7, username: "Tester", avatar_url: "", country_code: "CR" };
const at = (day: string, time = "12:00") => `${day}T${time}:00.000Z`;
const score = (id: number, endedAt: string) => ({
  id, user_id: 7, passed: true, rank: "S", accuracy: 0.97, pp: 100, mods: [], max_combo: 1, statistics: { count_geki: 10 },
  ended_at: endedAt, beatmap: { id, cs: 4 }, beatmapset: { id: 1 },
}) as unknown as OsuScore;
const activityDay = (date: string, plays = 3) => ({
  date, scoreCount: plays, passedCount: plays, sessionCount: 1, mapCount: plays, maps: [], skills: null,
  timeline: [{ key: date, sessionIndex: 1, startAt: at(date), endAt: at(date, "12:30"), playCount: plays, keyCount: 4, primarySkill: "stream", patterns: null }],
});
const year = (value: number, days: string[]) => ({ year: value, timezone: "UTC", availableYears: [2026, 2024], days: days.map((date) => activityDay(date)) });

const scores = [score(1, at("2026-01-05")), score(2, at("2026-01-04"))];
const render = (completeSince: string, keyCount: number | null = null, listed = scores) => renderHook(() => useRecentSessions({
  viewer, scores: listed, completeSince: Date.parse(completeSince), timeZone: "UTC", keyCount,
}));
const counts = (view: { current: ReturnType<typeof useRecentSessions> }) => view.current.sessions.map((session) => session.playCount);

describe("useRecentSessions", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(at("2026-01-06")));
    fetchDay.mockReset().mockImplementation(async (day: string) => activityDay(day));
    fetchYear.mockReset().mockImplementation(async (value: number) => (value === 2026
      ? year(2026, ["2026-01-03", "2026-01-04", "2026-01-05"])
      : year(value, ["2024-12-01", "2024-12-02", "2024-12-03", "2024-12-04", "2024-12-05"])));
  });

  afterEach(() => { vi.useRealTimers(); });

  it("asks Activity for nothing until older plays are wanted", () => {
    const { result } = render(at("2026-01-01"));
    expect(counts(result)).toEqual([1, 1]);
    expect(fetchYear).not.toHaveBeenCalled();
    expect(result.current.canLoadOlder).toBe(true);
  });

  it("hands a cut session to Activity and stops at the start of the month", async () => {
    const { result } = render(at("2026-01-04", "11:30"));
    expect(counts(result)).toEqual([1]);
    await act(async () => { await result.current.loadOlder(); });
    // The 5th is whole in the list; the 4th now has its real count.
    await waitFor(() => expect(counts(result)).toEqual([1, 3, 3]));
    expect(fetchDay.mock.calls.map(([day]) => day)).toEqual(["2026-01-05", "2026-01-04", "2026-01-03"]);
    expect(fetchYear.mock.calls).toEqual([[2026]]);
    expect(result.current.canLoadOlder).toBe(false);
  });

  it("keeps a few sessions from before a month that has just begun", async () => {
    vi.setSystemTime(new Date(at("2026-02-01")));
    const { result } = render(at("2026-01-01"));
    expect(counts(result)).toEqual([1, 1]);
    expect(result.current.canLoadOlder).toBe(true);
    await act(async () => { await result.current.loadOlder(); });
    await waitFor(() => expect(counts(result)).toEqual([1, 1, 3]));
    expect(fetchDay.mock.calls.map(([day]) => day)).toEqual(["2026-01-04", "2026-01-03"]);
    expect(result.current.canLoadOlder).toBe(false);
  });

  it("drops last month's sessions once this month has enough", () => {
    vi.setSystemTime(new Date(at("2026-02-10")));
    const listed = [score(1, at("2026-02-09")), score(2, at("2026-02-08")), score(3, at("2026-02-07")), score(4, at("2026-02-06")), score(5, at("2026-01-31"))];
    const { result } = render(at("2026-01-30"), null, listed);
    expect(counts(result)).toEqual([1, 1, 1, 1]);
    expect(result.current.canLoadOlder).toBe(false);
  });

  it("lists a picked day alone, and forgets it without leaving a hole in the list", async () => {
    const { result } = render(at("2026-01-01"));
    await act(async () => { result.current.loadYear(2024); });
    await act(async () => { result.current.pickDay("2024-12-02"); });
    await waitFor(() => expect(counts(result)).toEqual([3]));
    expect(result.current.dayCounts.get("2024-12-02")).toBe(3);
    act(() => result.current.pickDay(null));
    expect(counts(result)).toEqual([1, 1]);
    // A day the list already holds in full is not read again.
    fetchDay.mockClear();
    act(() => result.current.pickDay("2026-01-05"));
    expect(counts(result)).toEqual([1]);
    expect(fetchDay).not.toHaveBeenCalled();
  });

  it("keeps the list's own plays when the player has no Activity", async () => {
    fetchYear.mockResolvedValue({ year: 2026, timezone: "UTC", availableYears: [], days: [] });
    const { result } = render(at("2026-01-04", "11:30"));
    await act(async () => { await result.current.loadOlder(); });
    await waitFor(() => expect(counts(result)).toEqual([1, 1]));
    expect(result.current.canLoadOlder).toBe(false);
  });

  it("never passes the recent days off as the whole calendar", async () => {
    fetchYear.mockRejectedValueOnce(new Error("offline"));
    const { result } = render(at("2026-01-01"));
    expect(result.current.yearState(2026)).toBe("loading");
    await act(async () => { result.current.loadYear(2026); });
    await waitFor(() => expect(result.current.yearState(2026)).toBe("failed"));
    await act(async () => { result.current.loadYear(2026); result.current.loadYear(2026); });
    await waitFor(() => expect(result.current.yearState(2026)).toBe("ready"));
    // The second press joined the read already under way.
    expect(fetchYear).toHaveBeenCalledTimes(2);
    expect(result.current.dayCounts.get("2026-01-03")).toBe(3);
  });

  it("reads on past days without the filtered keymode, and counts every keymode it saw", async () => {
    vi.setSystemTime(new Date(at("2026-01-20")));
    const days = ["08", "09", "10", "11", "12", "13", "14", "15"].map((value) => `2026-01-${value}`);
    fetchYear.mockImplementation(async () => year(2026, days));
    fetchDay.mockImplementation(async (day: string) => {
      const read = activityDay(day);
      return day === "2026-01-09" ? { ...read, timeline: read.timeline.map((segment) => ({ ...segment, keyCount: 7 })) } : read;
    });
    const { result } = render(at("2026-01-14", "11:30"), 7, [score(1, at("2026-01-15")), score(2, at("2026-01-14"))]);
    expect(counts(result)).toEqual([]);
    await act(async () => { await result.current.loadOlder(); });
    await waitFor(() => expect(counts(result)).toEqual([3]));
    expect(fetchDay).toHaveBeenCalledTimes(8);
    expect([...result.current.keyCounts.keys()].sort()).toEqual([4, 7]);
  });

  it("offers Show more again after a failed read", async () => {
    fetchDay.mockRejectedValue(new Error("offline"));
    const { result } = render(at("2026-01-01"));
    await act(async () => { await result.current.loadOlder(); });
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current.canLoadOlder).toBe(true);
    expect(result.current.loadingOlder).toBe(false);
  });
});
