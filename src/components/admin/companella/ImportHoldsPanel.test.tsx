// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const refused = vi.hoisted(() => vi.fn());
const held = vi.hoisted(() => ({ players: vi.fn(), plays: vi.fn() }));
vi.mock("../../../lib/companella-import-holds", () => ({
  listHeldPlayers: held.players,
  listHeldPlays: held.plays,
  decideHeldImports: async () => {},
  listRefusedImports: refused,
}));
// Translated, and there is no catalog here.
vi.mock("../../ui/Pagination", () => ({ Pagination: () => null }));
vi.mock("../../ui/Avatar", () => ({ Avatar: () => null }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, params }: { children: React.ReactNode; params: { username: string } }) => <a href={`/player/${params.username}`}>{children}</a>,
}));

import { ImportHoldsPanel } from "./ImportHoldsPanel";

beforeEach(() => {
  held.players.mockResolvedValue({ players: 0, plays: 0, counting: 0, entries: [] });
  held.plays.mockResolvedValue([]);
  refused.mockResolvedValue({ total: 0, refusals: [] });
});
afterEach(cleanup);

it("says what flagged a play without accusing anyone, and keeps the plain words for hidden ones", async () => {
  const entry = (userId: number, counting: number, replays: object[]) => ({ userId, username: `p${userId}`, avatarUrl: "x", countryCode: null, plays: 2, counting, lastHeldAt: "", names: [], replays });
  held.players.mockResolvedValue({ players: 2, plays: 4, counting: 3, entries: [
    entry(1, 2, [{ reason: "generated_inputs", plays: 1 }, { reason: "copied_inputs", plays: 1 }]),
    entry(2, 1, [{ reason: "generated_inputs", plays: 1, counting: 1 }, { reason: "copied_inputs", plays: 1, counting: 0 }]),
  ] });
  const play = { playerName: "p", chart: { title: "Song", version: "Hard" }, keyCount: 4, overall: 30, accuracy: 0.99, playedAt: null, other: { userId: 9, username: "Other", correlation: 0.61 } };
  held.plays.mockResolvedValue([{ ...play, scoreId: "a", reason: "copied_inputs", counting: true }, { ...play, scoreId: "b", reason: "copied_inputs", counting: false }]);
  const { container } = render(<ImportHoldsPanel page={0} query="" onPageChange={() => {}} onQueryChange={() => {}} />);
  expect(await screen.findByTitle("Very steady timing, Timing similar to another player's")).toBeTruthy();
  expect(screen.getByTitle("Very steady timing, Copied key presses")).toBeTruthy();
  fireEvent.click(container.querySelector('[role="button"]')!);
  expect((await screen.findAllByText(/Song/)).length).toBe(2);
  expect(container.textContent).toContain("flagged, timing similar to Other's (61%)");
  expect(container.textContent).toContain("copied key presses from Other (61%)");
});

const refusal = {
  submissionId: "sub-1", userId: 1, username: "Sender", playerName: "Guest", playedAt: "2026-01-30T00:00:00Z", refusedAt: "2026-12-22T00:00:00Z",
  chart: { title: "Song", version: "Hard" },
};

it("lists refused imports with whose play they matched", async () => {
  refused.mockResolvedValue({ total: 2, refusals: [
    { ...refusal, check: "osu_same_result", other: { userId: 2, username: "Other", scoreId: "555", correlation: null } },
    { ...refusal, submissionId: "sub-2", check: "timing", other: { userId: 3, username: "Third", scoreId: "abc", correlation: 0.93 } },
  ] });
  const { container } = render(<ImportHoldsPanel page={0} query="" onPageChange={() => {}} onQueryChange={() => {}} />);
  expect(await screen.findByText("score 555")).toHaveProperty("href", "https://osu.ppy.sh/scores/555");
  expect(container.textContent).toContain("2 plays refused as another player's");
  expect(container.textContent).toContain("Same result as Other");
  expect(container.textContent).toContain("Same key presses as Third (93%)");
});
