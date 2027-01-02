// @vitest-environment jsdom
import { I18nProvider } from "@lingui/react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AuthContext } from "#/lib/auth-context";
import { ANONYMOUS_AUTH_STATE } from "#/lib/auth-shared";
import { getI18n } from "#/lib/i18n";
import type { LiveMapSearchEntry } from "#/lib/live-backend";
import type { OsuScore } from "#/lib/types";
import { ScorePlayDetailModal } from "./ScorePlayDetailModal";

const { loadLiveMapSearchEntry, fetchRatings, backend } = vi.hoisted(() => ({ loadLiveMapSearchEntry: vi.fn(), fetchRatings: vi.fn(), backend: { on: false } }));
vi.mock("../../lib/osu", () => ({ getScore: vi.fn(), getBeatmapFile: vi.fn().mockRejectedValue(new Error("offline")) }));
vi.mock("../maps/ChartPreviewPanel", () => ({ ChartPreviewPanel: () => null }));
vi.mock("@tanstack/react-router", async (original) => ({
  ...await original<typeof import("@tanstack/react-router")>(),
  Link: ({ children, className }: { children?: React.ReactNode; className?: string }) => <a className={className}>{children}</a>,
}));
vi.mock("../../lib/live-backend", async (original) => ({
  ...await original<typeof import("../../lib/live-backend")>(),
  loadLiveMapSearchEntry,
  peekLiveMapSearchEntry: () => undefined,
  isLiveBackendConfigured: () => backend.on,
  fetchLiveRecentPlayRatingsDirect: fetchRatings,
  fetchLiveChartAnalysis: async () => null,
  fetchLiveRateChartAnalysis: async () => null,
}));

afterEach(() => { cleanup(); vi.clearAllMocks(); backend.on = false; });

const wrap = (element: React.ReactNode) => <I18nProvider i18n={getI18n("en")}>{element}</I18nProvider>;

function importScore(companella: OsuScore["companella"]): OsuScore {
  return {
    id: -12345, user_id: 7, accuracy: 0.97, mods: [], score: 900000, max_combo: 500, passed: true, rank: "S",
    statistics: { perfect: 900, great: 50, good: 5, ok: 1, meh: 0, miss: 2 },
    pp: null, created_at: "2026-10-01T00:00:00Z", has_replay: false,
    beatmap: { id: 0, beatmapset_id: 0, mode: "mania", cs: 7, version: "Own", url: "" },
    beatmapset: { id: 0, title: "Own Chart", artist: "Artist", covers: {} },
    user: { id: 7, username: "player" },
    companella,
  } as unknown as OsuScore;
}

const localEntry: LiveMapSearchEntry = {
  beatmapId: -7001, beatmapsetId: 0, title: "Own Chart", artist: "Artist", creator: "Me", version: "Own",
  status: "local", keyCount: 7, stars: 5, bpm: 170, length: 100, playCount: 0, lnCount: 10,
  primaryPattern: "stream", patterns: {}, covers: null, msd: { Overall: 30 }, dan: null, danDt: null, msdDt: null,
};

it("opens a local chart import's Map info from the local chart entry", async () => {
  loadLiveMapSearchEntry.mockResolvedValue(localEntry);
  render(wrap(<ScorePlayDetailModal score={importScore({ importId: "abc", replay: false, localBeatmapId: -7001 })} username="player" onClose={() => {}} />));
  expect(loadLiveMapSearchEntry).toHaveBeenCalledWith(-7001);
  await waitFor(() => expect(screen.getByRole("tab", { name: "Map info" })).toBeTruthy());
});

it("prefers a matched official chart over the local id", () => {
  loadLiveMapSearchEntry.mockResolvedValue(null);
  render(wrap(<ScorePlayDetailModal score={importScore({ importId: "abc", replay: false, reference: { beatmapId: 101, rate: 1.1 }, localBeatmapId: -7001 })} username="player" onClose={() => {}} />));
  expect(loadLiveMapSearchEntry).toHaveBeenCalledWith(101);
});

it("ignores a local id that is not negative", () => {
  loadLiveMapSearchEntry.mockResolvedValue(null);
  render(wrap(<ScorePlayDetailModal score={importScore({ importId: "abc", replay: false, localBeatmapId: 55 })} username="player" onClose={() => {}} />));
  expect(loadLiveMapSearchEntry).toHaveBeenCalledWith(0);
  expect(screen.queryByRole("tab", { name: "Map info" })).toBeNull();
});

it("holds the skill rating panel while an import's rating loads, then fills it", async () => {
  backend.on = true;
  loadLiveMapSearchEntry.mockResolvedValue(null);
  let answer: (value: unknown) => void = () => {};
  const score = importScore({ importId: "rated", replay: false });
  fetchRatings.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
  render(wrap(<ScorePlayDetailModal score={{ ...score, beatmap: { ...score.beatmap!, cs: 4 } }} username="player" onClose={() => {}} />));
  expect(screen.getByLabelText("Skill breakdown").getAttribute("aria-busy")).toBe("true");
  expect(fetchRatings).toHaveBeenCalledWith(7, [], ["rated"], expect.anything());
  answer({ items: {}, imports: { rated: { msd: 38.45, skills: { Stream: 36.78 }, dan: null } } });
  expect(await screen.findByText("38.45")).toBeTruthy();
  expect(screen.getByText("36.78")).toBeTruthy();
});

it("keeps the panel when the play turns out to have no rating", async () => {
  backend.on = true;
  loadLiveMapSearchEntry.mockResolvedValue(null);
  fetchRatings.mockRejectedValue(new Error("offline"));
  render(wrap(<ScorePlayDetailModal score={importScore({ importId: "unrated", replay: false })} username="player" onClose={() => {}} />));
  expect(await screen.findByText("Skill breakdown unavailable")).toBeTruthy();
  expect(screen.queryByText("0.00")).toBeNull();
  expect(screen.queryByText("Overall")).toBeNull();
});

it("leaves a failed play without the panel", () => {
  backend.on = true;
  loadLiveMapSearchEntry.mockResolvedValue(null);
  render(wrap(<ScorePlayDetailModal score={{ ...importScore({ importId: "failed", replay: false }), passed: false }} username="player" onClose={() => {}} />));
  expect(screen.queryByText("Skill rating")).toBeNull();
  expect(fetchRatings).not.toHaveBeenCalled();
});

it("offers Remove on an app's play to the player whose play it is, and nobody else", () => {
  loadLiveMapSearchEntry.mockResolvedValue(null);
  const card = (viewerId: number | null) => wrap(
    <AuthContext.Provider value={{ ...ANONYMOUS_AUTH_STATE, viewer: viewerId == null ? null : { id: viewerId, username: "viewer" } } as never}>
      <ScorePlayDetailModal score={importScore({ importId: "own-import", replay: false })} username="player" onClose={() => {}} />
    </AuthContext.Provider>,
  );
  for (const other of [null, 8]) {
    render(card(other));
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
    cleanup();
  }
  render(card(7));
  expect(screen.getByRole("button", { name: "Remove" })).toBeTruthy();
});

it("heads an LN play with its LN rating, as the map's own Overall is", async () => {
  backend.on = true;
  loadLiveMapSearchEntry.mockResolvedValue(null);
  const score = importScore({ importId: "ln-play", replay: false });
  fetchRatings.mockResolvedValue({ items: {}, imports: { "ln-play": { msd: 23.2, skills: { Stream: 20.65, LN: 27.14 }, dan: { rawDan: 8.62, side: "ln", label: "9--" } } } });
  render(wrap(<ScorePlayDetailModal score={{ ...score, beatmap: { ...score.beatmap!, cs: 4 } }} username="player" onClose={() => {}} />));
  // The headline and the LN bar.
  expect(await screen.findAllByText("27.14")).toHaveLength(2);
  expect(screen.queryByText("23.20")).toBeNull();
});
