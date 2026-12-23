// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const refused = vi.hoisted(() => vi.fn());
vi.mock("../../../lib/companella-import-holds", () => ({
  listHeldPlayers: async () => ({ players: 0, plays: 0, counting: 0, entries: [] }),
  listHeldPlays: async () => [],
  decideHeldImports: async () => {},
  listRefusedImports: refused,
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, params }: { children: React.ReactNode; params: { username: string } }) => <a href={`/player/${params.username}`}>{children}</a>,
}));

import { ImportHoldsPanel } from "./ImportHoldsPanel";

afterEach(cleanup);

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
