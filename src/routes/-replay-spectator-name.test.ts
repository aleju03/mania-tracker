import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("show my name under spectators", () => {
  it("only ever sends the name as a signed ticket", () => {
    const viewerSource = fs.readFileSync(path.resolve(__dirname, "../components/replay/ReplayViewer.tsx"), "utf8");
    const clientSource = fs.readFileSync(path.resolve(__dirname, "../lib/live-backend.ts"), "utf8");

    // The presence stream takes an identity object, never a raw username: an
    // unsigned name would be whoever edited the query string.
    expect(viewerSource).toContain("getReplaySpectatorTicket");
    expect(viewerSource).toContain("identity: spectatorIdentity.ticket");
    expect(clientSource).toContain('query.set("sig", identity.signature)');
  });
});
