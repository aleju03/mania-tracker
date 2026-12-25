import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const routeSource = fs.readFileSync(path.resolve(__dirname, "rankings.tsx"), "utf8");

describe("rankings rank-delta loading", () => {
  // osu! only exposes rank_history on the single-user endpoint, so covering a
  // 50-row page from osu! costs 50 calls, in the interactive limiter lane that
  // skips the shared spacing gate. Untracked countries paid that on every view
  // and helped pin the budget at 84/min against a 55 target (2026-08-06).
  it("loads deltas from the live backend and never from the osu! rank_history path", () => {
    expect(routeSource).toContain("fetchLiveRankDeltas");
    expect(routeSource).not.toContain("getUsersRankHistory");
    expect(routeSource).not.toContain("getGlobalRankChange");
    expect(routeSource).not.toContain("rankHistories[");
  });
});
