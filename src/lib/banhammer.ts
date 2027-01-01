import { createServerFn } from "@tanstack/react-start";

import { adminAuthHeaders } from "./live-backend-tokens";
import { getServerLiveBackendUrl } from "./live-backend";

/* Plays far above their player's level, for the admin to decide on
   (/admin/banhammer, backend features/banhammer.ts). */

export type BanhammerSource = "import" | "osu";
export type BanhammerSide = "rc" | "ln" | "all";
export type BanhammerAction = "fine" | "remove" | "ban_imports" | "ban";

export interface BanhammerCaseKey {
  userId: number;
  source: BanhammerSource;
  keyCount: number;
  side: BanhammerSide;
}

export interface BanhammerCase extends BanhammerCaseKey {
  username: string;
  avatarUrl: string | null;
  countryCode: string | null;
  /** False for an account already off the site: only its imports can be banned. */
  active: boolean;
  plays: number;
  /** Raw dan for imports, rating for osu! plays. */
  value: number;
  level: number;
  valueLabel: string | null;
  levelLabel: string | null;
  /** For imports, the level is the player's own plays around each play's date. How far the profile's dan sits above it: what these plays lift it by. Null for osu! plays. */
  lift: number | null;
  flaggedAt: string;
}

export interface BanhammerChartEntry extends BanhammerCaseKey {
  /** Listed because of the chart: value is the dan it credited the player and level their own dan. */
  credit: boolean;
  /** The player's case with a play on this chart, or null when there is none to open. */
  waiting: BanhammerCaseKey | null;
  username: string;
  avatarUrl: string | null;
  countryCode: string | null;
  plays: number;
  value: number;
  level: number;
  valueLabel: string | null;
  levelLabel: string | null;
  /** When it was flagged; for a credit, when it was played ("" when unknown). */
  flaggedAt: string;
}

export interface BanhammerChart {
  chart: string;
  beatmapId: number | null;
  beatmapsetId: number | null;
  title: string | null;
  version: string | null;
  keyCount: number;
  value: number;
  valueLabel: string | null;
  source: BanhammerSource;
  plays: number;
  /** Set when the chart itself is listed: the players it credited far above their own dan, out of all it credited. */
  farAbove: { players: number; of: number } | null;
  /** One per player, the highest first. */
  entries: BanhammerChartEntry[];
}

export interface BanhammerPlay {
  playKey: string;
  beatmapId: number | null;
  beatmapsetId: number | null;
  title: string | null;
  version: string | null;
  mods: string[];
  rate: number;
  accuracy: number | null;
  value: number;
  label: string | null;
  playedAt: string | null;
  importId: string | null;
  scoreId: number | null;
  /** The name on an import's replay; a backend from before it leaves it out. */
  playerName?: string | null;
}

export interface BanhammerDetail {
  plays: BanhammerPlay[];
  /** The player's other plays there: time in ms and value. */
  history: Array<[number, number]>;
  playedFrom: string | null;
  playedTo: string | null;
}

/** Players' reports about one player (backend features/player-reports.ts). */
export interface BanhammerReportPlay {
  playKey: string;
  keyCount: number | null;
  beatmapId: number | null;
  beatmapsetId: number | null;
  title: string | null;
  version: string | null;
  rating: number | null;
  accuracy: number | null;
  replay: boolean;
  /** The score id an osu! play's replay opens by. */
  watchId?: number;
  /** osu! could not say whose play this is, so it cannot be removed from here. */
  unchecked?: true;
  /** Players who named it. */
  reports: number;
  /** Removed, held or deleted since. */
  gone: boolean;
}

export interface BanhammerReportCase {
  userId: number;
  username: string;
  avatarUrl: string | null;
  countryCode: string | null;
  active: boolean;
  hasImports: boolean;
  /** Players who reported them, and how many of those said which. */
  reporters: number;
  cheating: number;
  notTheirs: number;
  plays: BanhammerReportPlay[];
  notes: Array<{ id: string; reporterId: number; username: string | null; reason: "cheating" | "not_theirs"; note: string; at: string }>;
  reportedAt: string;
}

export interface BanhammerDecision {
  decisionId: string;
  /** Set for a chart called fine, which has no player. */
  chart: { beatmapId: number; beatmapsetId: number | null; title: string | null; version: string | null } | null;
  userId: number;
  username: string;
  avatarUrl: string | null;
  countryCode: string | null;
  decision: "fine" | "removed" | "ban_imports" | "ban";
  plays: number;
  /** Reports it closed, when it was made on those; a backend from before reports leaves it out. */
  reports?: number;
  decidedAt: string;
}

const PATH = "/api/admin/banhammer";

const ERRORS: Record<string, string> = {
  case_gone: "These plays are no longer waiting.",
  chart_gone: "This chart is no longer listed.",
  decision_gone: "This decision was already undone.",
  already_inactive: "This player is already off the site. Ban their imports instead.",
  nothing_picked: "Pick at least one play.",
  account_blocked: "This player's imports are banned. Undo the ban first.",
  imports_banned: "This player's imports are already banned.",
};

async function adminFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const base = getServerLiveBackendUrl();
  if (!base) throw new Error("LIVE_BACKEND_URL is not configured.");
  return fetch(`${base}${PATH}${path}`, { ...init, headers: adminAuthHeaders(init.method === "POST") });
}

async function read<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null) as (T & { error?: unknown }) | null;
  if (response.ok && body) return body;
  const code = String(body?.error ?? "");
  throw new Error(ERRORS[code] ?? `Server ${response.status}${code ? `: ${code}` : ""}`);
}

function validateKey(data: BanhammerCaseKey): BanhammerCaseKey {
  const userId = Number(data?.userId);
  const keyCount = Number(data?.keyCount);
  if (!Number.isSafeInteger(userId) || userId <= 0 || !Number.isInteger(keyCount) || keyCount <= 0) throw new Error("Invalid case.");
  if (data.source !== "import" && data.source !== "osu") throw new Error("Invalid case.");
  if (data.side !== "rc" && data.side !== "ln" && data.side !== "all") throw new Error("Invalid case.");
  return { userId, keyCount, source: data.source, side: data.side };
}

export const listBanhammerCases = createServerFn({ method: "GET" }).handler(async (): Promise<BanhammerCase[]> => {
  const { requireAdminAccess } = await import("./auth");
  await requireAdminAccess("Read the Banhammer list");
  return (await read<{ cases: BanhammerCase[] }>(await adminFetch(""))).cases;
});

/** Pages of the backend's own size: charts and decisions come 50 at a time. */
export const BANHAMMER_PAGE = 50;

const validatePage = (data: { page?: number }) => {
  const page = Number(data?.page ?? 0);
  return { page: Number.isSafeInteger(page) && page > 0 ? page : 0 };
};

export const listBanhammerCharts = createServerFn({ method: "GET" })
  .validator(validatePage)
  .handler(async ({ data }): Promise<{ charts: BanhammerChart[]; total: number }> => {
    const { requireAdminAccess } = await import("./auth");
    await requireAdminAccess("Read the Banhammer charts");
    return read(await adminFetch(`/charts?page=${data.page}`));
  });

export const getBanhammerChart = createServerFn({ method: "GET" })
  .validator((data: { chart: string }) => {
    if (typeof data?.chart !== "string" || !/^(b:\d+|s:[0-9a-f]{64})$/.test(data.chart)) throw new Error("Invalid chart.");
    return { chart: data.chart };
  })
  .handler(async ({ data }): Promise<BanhammerChart | null> => {
    const { requireAdminAccess } = await import("./auth");
    await requireAdminAccess("Read a Banhammer chart");
    return (await read<{ charts: BanhammerChart[] }>(await adminFetch(`/charts?chart=${encodeURIComponent(data.chart)}`))).charts[0] ?? null;
  });

export const getBanhammerCase = createServerFn({ method: "GET" })
  .validator(validateKey)
  .handler(async ({ data }): Promise<BanhammerDetail> => {
    const { requireAdminAccess } = await import("./auth");
    await requireAdminAccess("Read a Banhammer case");
    const search = new URLSearchParams({ user: String(data.userId), source: data.source, keys: String(data.keyCount), side: data.side });
    return read<BanhammerDetail>(await adminFetch(`/case?${search}`));
  });

export const listBanhammerDecisions = createServerFn({ method: "GET" })
  .validator(validatePage)
  .handler(async ({ data }): Promise<{ decisions: BanhammerDecision[]; total: number }> => {
    const { requireAdminAccess } = await import("./auth");
    await requireAdminAccess("Read Banhammer decisions");
    return read(await adminFetch(`/decisions?page=${data.page}`));
  });

export const decideBanhammerCase = createServerFn({ method: "POST" })
  .validator((data: BanhammerCaseKey & { action: BanhammerAction; playKeys?: string[] }) => {
    if (!["fine", "remove", "ban_imports", "ban"].includes(data?.action)) throw new Error("Invalid decision.");
    const playKeys = Array.isArray(data.playKeys) ? data.playKeys.filter((key) => typeof key === "string").slice(0, 5_000) : [];
    return { ...validateKey(data), action: data.action, playKeys };
  })
  .handler(async ({ data }): Promise<{ decisionId: string; removed: number }> => {
    const { requireAdminAccess } = await import("./auth");
    await requireAdminAccess("Decide a Banhammer case");
    return read(await adminFetch("/decide", { method: "POST", body: JSON.stringify(data) }));
  });

/** Keeps a chart listed for what it credits off the list, until that is undone. */
export const fineBanhammerChart = createServerFn({ method: "POST" })
  .validator((data: { chart: string }) => {
    if (typeof data?.chart !== "string" || !/^b:\d+$/.test(data.chart)) throw new Error("Invalid chart.");
    return { chart: data.chart };
  })
  .handler(async ({ data }): Promise<{ decisionId: string }> => {
    const { requireAdminAccess } = await import("./auth");
    await requireAdminAccess("Decide a Banhammer chart");
    return read(await adminFetch("/fine-chart", { method: "POST", body: JSON.stringify(data) }));
  });

export const listBanhammerReports = createServerFn({ method: "GET" }).handler(async (): Promise<BanhammerReportCase[]> => {
  const { requireAdminAccess } = await import("./auth");
  await requireAdminAccess("Read the player reports");
  return (await read<{ cases: BanhammerReportCase[] }>(await adminFetch("/reports"))).cases;
});

export const decideBanhammerReports = createServerFn({ method: "POST" })
  .validator((data: { userId: number; action: BanhammerAction; playKeys?: string[]; reports: Array<{ id: string; at: string }> }) => {
    const userId = Number(data?.userId);
    if (!Number.isSafeInteger(userId) || userId <= 0) throw new Error("Invalid player.");
    if (!["fine", "remove", "ban_imports", "ban"].includes(data.action)) throw new Error("Invalid decision.");
    const playKeys = Array.isArray(data.playKeys) ? data.playKeys.filter((key) => typeof key === "string").slice(0, 5_000) : [];
    // The reports on screen: one filed since keeps waiting.
    const reports = (Array.isArray(data.reports) ? data.reports : []).map(({ id, at }) => ({ id: String(id), at: String(at) }));
    return { userId, action: data.action, playKeys, reports };
  })
  .handler(async ({ data }): Promise<{ decisionId: string; removed: number }> => {
    const { requireAdminAccess } = await import("./auth");
    await requireAdminAccess("Decide on player reports");
    return read(await adminFetch("/decide-reports", { method: "POST", body: JSON.stringify(data) }));
  });

export const undoBanhammerDecision = createServerFn({ method: "POST" })
  .validator((data: { decisionId: string }) => {
    if (typeof data?.decisionId !== "string" || !data.decisionId) throw new Error("Invalid decision.");
    return { decisionId: data.decisionId.slice(0, 64) };
  })
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    const { requireAdminAccess } = await import("./auth");
    await requireAdminAccess("Undo a Banhammer decision");
    return read(await adminFetch("/undo", { method: "POST", body: JSON.stringify(data) }));
  });
