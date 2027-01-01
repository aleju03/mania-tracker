import { createServerFn } from "@tanstack/react-start";

import { adminAuthHeaders } from "./live-backend-tokens";
import { getServerLiveBackendUrl } from "./live-backend";

/* Local imports waiting for an admin (/admin/bridgers?tab=holds), one entry
   per player: flagged ones count until rejected, held ones only once counted. */

export type HoldReason = "other_player_name" | "above_level" | "no_level" | "refused_name" | "copied_inputs" | "generated_inputs" | "slowed_play" | "machine_presses";

export interface HeldName {
  nameKey: string;
  playerName: string;
  plays: number;
  /** Flagged plays, which count while they wait. */
  counting: number;
  reasons: HoldReason[];
  best: { keyCount: number; overall: number; level: number | null } | null;
}

export interface HeldPlayer {
  userId: number;
  username: string;
  avatarUrl: string | null;
  countryCode: string | null;
  plays: number;
  counting: number;
  lastHeldAt: string;
  names: HeldName[];
  /** `counting` are the flagged ones; a backend from before it leaves it out. */
  replays: Array<{ reason: HoldReason; plays: number; counting?: number }>;
}

export interface HeldPlayersPage {
  players: number;
  plays: number;
  counting: number;
  entries: HeldPlayer[];
}

export interface HeldPlay {
  scoreId: string;
  playerName: string;
  reason: HoldReason;
  /** Flagged: it counts until it is rejected. */
  counting: boolean;
  other: { userId: number; username: string; correlation: number } | null;
  chart: { title: string | null; version: string | null };
  keyCount: number | null;
  overall: number | null;
  accuracy: number | null;
  playedAt: string | null;
}

/** The other names one player's imports count under, with nothing waiting on them. */
export interface OtherNames {
  userId: number;
  username: string;
  avatarUrl: string | null;
  countryCode: string | null;
  names: Array<Pick<HeldName, "nameKey" | "playerName" | "plays" | "best">>;
}

/** A local import refused because the play is another player's. */
export interface RefusedImport {
  submissionId: string;
  userId: number;
  username: string;
  playerName: string;
  playedAt: string | null;
  refusedAt: string;
  check: "osu_same_time" | "osu_same_result" | "timing";
  /** scoreId is an osu! score's, except for a timing match, which is another import. */
  other: { userId: number; username: string; scoreId: string; correlation: number | null };
  chart: { title: string | null; version: string | null };
}

export interface RefusedImportsPage {
  total: number;
  refusals: RefusedImport[];
}

const PATH = "/api/admin/companella/import-holds";
const REFUSALS_PATH = "/api/admin/companella/import-refusals";

async function adminFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const base = getServerLiveBackendUrl();
  if (!base) throw new Error("LIVE_BACKEND_URL is not configured.");
  return fetch(`${base}${path}`, {
    ...init,
    headers: { ...adminAuthHeaders(init.method === "POST"), connection: "close", ...(init.headers ?? {}) },
  });
}

function page(data: { limit?: number; offset?: number } | undefined) {
  return {
    limit: Math.min(100, Math.max(1, Math.floor(Number(data?.limit) || 25))),
    offset: Math.max(0, Math.floor(Number(data?.offset) || 0)),
  };
}

function heldUserId(value: unknown): number {
  const userId = Number(value);
  if (!Number.isSafeInteger(userId) || userId <= 0) throw new Error("Invalid player.");
  return userId;
}

export const listHeldPlayers = createServerFn({ method: "GET" })
  .validator((data: { limit?: number; offset?: number; query?: string } | undefined) => ({
    ...page(data), query: typeof data?.query === "string" ? data.query.trim().slice(0, 40) : "",
  }))
  .handler(async ({ data }): Promise<HeldPlayersPage> => {
    const { requireAdminAccess } = await import("./auth");
    await requireAdminAccess("List held imports");
    const query = new URLSearchParams({ limit: String(data.limit), offset: String(data.offset) });
    if (data.query) query.set("q", data.query);
    const response = await adminFetch(`${PATH}?${query.toString()}`);
    if (!response.ok) throw new Error(`Server ${response.status} for ${PATH}`);
    return await response.json() as HeldPlayersPage;
  });

/** The player is found by id or by their whole username; null when there is no such player or no such name. */
export const listOtherNames = createServerFn({ method: "GET" })
  .validator((data: { query?: string } | undefined) => ({ query: typeof data?.query === "string" ? data.query.trim().slice(0, 40) : "" }))
  .handler(async ({ data }): Promise<OtherNames | null> => {
    const { requireAdminAccess } = await import("./auth");
    await requireAdminAccess("List a player's import names");
    if (!data.query) return null;
    const response = await adminFetch(`${PATH}/names?${new URLSearchParams({ q: data.query }).toString()}`);
    // A backend from before the list has no such route.
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Server ${response.status} for ${PATH}/names`);
    return (await response.json() as { player: OtherNames | null }).player;
  });

export const listRefusedImports = createServerFn({ method: "GET" })
  .validator((data: { limit?: number; offset?: number; query?: string } | undefined) => ({
    ...page(data), query: typeof data?.query === "string" ? data.query.trim().slice(0, 40) : "",
  }))
  .handler(async ({ data }): Promise<RefusedImportsPage> => {
    const { requireAdminAccess } = await import("./auth");
    await requireAdminAccess("List refused imports");
    const query = new URLSearchParams({ limit: String(data.limit), offset: String(data.offset) });
    if (data.query) query.set("q", data.query);
    const response = await adminFetch(`${REFUSALS_PATH}?${query.toString()}`);
    if (!response.ok) throw new Error(`Server ${response.status} for ${REFUSALS_PATH}`);
    return await response.json() as RefusedImportsPage;
  });

export const listHeldPlays = createServerFn({ method: "GET" })
  .validator((data: { userId?: unknown; limit?: number; offset?: number }) => ({ ...page(data), userId: heldUserId(data?.userId) }))
  .handler(async ({ data }): Promise<HeldPlay[]> => {
    const { requireAdminAccess } = await import("./auth");
    await requireAdminAccess("List a player's held imports");
    const response = await adminFetch(`${PATH}?user=${data.userId}&limit=${data.limit}&offset=${data.offset}`);
    if (!response.ok) throw new Error(`Server ${response.status} for ${PATH}`);
    return (await response.json() as { plays: HeldPlay[] }).plays;
  });

/**
 * Counts (or takes the flag off) or keeps hidden (holding a flagged play) one play, one name (and its later plays), or everything the player has waiting.
 * `wholeName` rejects a name with every play counting under it, flagged or not.
 */
export const decideHeldImports = createServerFn({ method: "POST" })
  .validator((data: { userId?: unknown; count?: unknown; nameKey?: unknown; scoreId?: unknown; wholeName?: unknown }) => {
    if (data?.nameKey != null && (typeof data.nameKey !== "string" || data.nameKey.length > 128)) throw new Error("Invalid name.");
    if (data?.scoreId != null && !/^[A-Za-z0-9_-]{8,64}$/.test(String(data.scoreId))) throw new Error("Invalid score id.");
    return {
      userId: heldUserId(data?.userId),
      count: data?.count === true,
      nameKey: data?.nameKey == null ? undefined : String(data.nameKey),
      scoreId: data?.scoreId == null ? undefined : String(data.scoreId),
      wholeName: data?.wholeName === true && data?.count !== true && data?.nameKey != null,
    };
  })
  .handler(async ({ data }): Promise<void> => {
    const { requireAdminAccess } = await import("./auth");
    await requireAdminAccess("Decide on held imports");
    const response = await adminFetch(`${PATH}/decide`, {
      method: "POST",
      body: JSON.stringify({ user_id: data.userId, decision: data.count ? "count" : "hide", name_key: data.nameKey, score_id: data.scoreId, ...(data.wholeName ? { whole_name: true } : {}) }),
    });
    if (response.status === 409) throw new Error("This account is blocked, so its plays stay hidden.");
    if (!response.ok) throw new Error(`Server ${response.status} for ${PATH}/decide`);
  });
