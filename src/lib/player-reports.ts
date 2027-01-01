import { createServerFn } from "@tanstack/react-start";

import { bridgeAuthHeaders } from "./live-backend-tokens";
import { getServerLiveBackendUrl } from "./live-backend";

/* Reporting a player's plays (PlayerReportModal). The reports wait on the
   Reports tab of /admin/banhammer; backend features/player-reports.ts owns the
   rules. Only for signed-in players: the viewer comes from the login cookie
   here, never from the browser. */

export type PlayerReportReason = "cheating" | "not_theirs";

export const PLAYER_REPORT_NOTE_MAX = 1000;
/** The backend keeps this many plays of one report. */
export const PLAYER_REPORT_PLAYS_MAX = 100;

/** An osu! play by its score id, or an import by its import id. */
export interface PlayerReportPlayRef {
  scoreId?: number;
  importId?: string;
}

export type PlayerReportResult = { ok: true } | { ok: false; reason: "signed_out" | "failed" };

export const submitPlayerReport = createServerFn({ method: "POST" })
  .validator((data: { userId: number; reason: PlayerReportReason; note: string; plays: PlayerReportPlayRef[] }) => data)
  .handler(async ({ data }): Promise<PlayerReportResult> => {
    const { setResponseHeader } = await import("@tanstack/react-start/server");
    setResponseHeader("Cache-Control", "private, no-store");
    const base = getServerLiveBackendUrl();
    if (!base) return { ok: false, reason: "failed" };
    const { readCurrentAuth } = await import("./auth-server");
    const viewer = (await readCurrentAuth()).viewer;
    if (!viewer) return { ok: false, reason: "signed_out" };
    try {
      const response = await fetch(`${base}/api/player-reports/submit`, {
        method: "POST",
        headers: bridgeAuthHeaders(true),
        body: JSON.stringify({ userId: data.userId, reporterId: viewer.id, reason: data.reason, note: data.note, plays: data.plays }),
      });
      return response.ok ? { ok: true } : { ok: false, reason: "failed" };
    } catch {
      return { ok: false, reason: "failed" };
    }
  });
