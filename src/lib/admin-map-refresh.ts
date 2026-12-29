import { createServerFn } from "@tanstack/react-start";

import { adminAuthHeaders } from "./live-backend-tokens";
import { getServerLiveBackendUrl } from "./live-backend";

/* The map card's "Update from osu!" for admins, backed by backend
   features/map-set-refresh.ts. */

export interface AdminMapSetRefresh {
  status: "updated" | "not_found";
  changed: number;
  added: number;
  removed: number;
}

export const refreshAdminMapSet = createServerFn({ method: "POST" })
  .validator((data: { beatmapsetId?: unknown }) => {
    const beatmapsetId = Number(data?.beatmapsetId);
    if (!Number.isSafeInteger(beatmapsetId) || beatmapsetId <= 0) throw new Error("Invalid beatmapset id.");
    return { beatmapsetId };
  })
  .handler(async ({ data }): Promise<AdminMapSetRefresh> => {
    const { requireAdminAccess } = await import("./auth");
    await requireAdminAccess("Update a map from osu!");
    const base = getServerLiveBackendUrl();
    if (!base) throw new Error("LIVE_BACKEND_URL is not configured.");
    const response = await fetch(`${base}/api/admin/map-set/refresh`, {
      method: "POST", headers: adminAuthHeaders(true), body: JSON.stringify(data),
    });
    if (!response.ok) throw new Error(`Server ${response.status} for /api/admin/map-set/refresh`);
    const body = await response.json() as Partial<AdminMapSetRefresh>;
    return {
      status: body.status === "not_found" ? "not_found" : "updated",
      changed: Number(body.changed) || 0, added: Number(body.added) || 0, removed: Number(body.removed) || 0,
    };
  });
