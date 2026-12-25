import { createServerFn } from "@tanstack/react-start";

import type { AuthState } from "./auth-shared";
import { getServerLiveBackendUrl } from "./live-backend";

/*
 * The changelog's Backlog, kept by the live backend (features/changelog-backlog.ts) so the owner can edit it with no
 * release. Everyone reads it; only the owner edits it, and only where admin features work: ninja.mania-tracker.com and
 * local dev. Both sites read the same backend, so an edit made on ninja reaches the main site.
 */

const OWNER_USER_ID = 7095193;
const CACHE_MS = 60_000;
const PATH = "/api/admin/changelog-backlog";

/** Whether this viewer gets the Edit button. The save checks it again on the server. */
export function canEditBacklog(auth: Pick<AuthState, "viewer" | "canUseAdminFeatures">): boolean {
  // Admin features without a viewer means local dev: everywhere else they take a sign-in.
  return auth.canUseAdminFeatures && (!auth.viewer || auth.viewer.id === OWNER_USER_ID);
}

// Per server process. An edit reaches the other processes once their copy is a minute old.
let cached: { items: string[]; at: number } | null = null;

async function callBackend(init: RequestInit): Promise<Response> {
  const base = getServerLiveBackendUrl();
  if (!base) throw new Error("LIVE_BACKEND_URL is not configured.");
  return fetch(`${base}${PATH}`, {
    ...init,
    headers: { ...init.headers, connection: "close", ...(process.env.LIVE_ADMIN_TOKEN ? { authorization: `Bearer ${process.env.LIVE_ADMIN_TOKEN}` } : {}) },
    signal: AbortSignal.timeout(5_000),
  });
}

/** The Backlog's lines, or null when they could not be read. */
export const fetchBacklog = createServerFn({ method: "GET" }).handler(async (): Promise<string[] | null> => {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.items;
  try {
    const response = await callBackend({});
    if (response.ok) cached = { items: ((await response.json()) as { items: string[] }).items, at: Date.now() };
  } catch {
    // The last list read stays in use.
  }
  return cached?.items ?? null;
});

/** Replaces the list and returns it as stored. */
export const saveBacklog = createServerFn({ method: "POST" })
  .validator((data: { items?: unknown }) => ({
    items: Array.isArray(data?.items) ? data.items.filter((item): item is string => typeof item === "string") : [],
  }))
  .handler(async ({ data }): Promise<string[]> => {
    const { readCurrentAuth } = await import("./auth-server");
    if (!canEditBacklog(await readCurrentAuth())) throw new Error("Only the site owner can edit the backlog.");
    const response = await callBackend({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
    if (!response.ok) throw new Error(`Backlog save failed (${response.status}).`);
    const { items } = (await response.json()) as { items: string[] };
    cached = { items, at: Date.now() };
    return items;
  });
