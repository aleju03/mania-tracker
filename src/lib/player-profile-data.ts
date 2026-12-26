import { getUser, getUserScoresBestWindow } from "./osu";
import {
  fetchLivePlayerAboutDirect,
  fetchLivePlayerProfileFreshnessDirect,
  fetchLivePlayerProfileSnapshotDirect,
  fetchLivePlayerRecentScoresDirect,
  fetchRestrictedPpPlayerDirect,
  LiveBackendRequestError,
  type RestrictedPpPlayer,
} from "./live-backend";
import { getDisplayedRank, getScoreIdentity, getScoreTimeMs } from "./score";
import { companellaImportsToScores, dropCompanellaOsuTwins } from "./companella-scores";
import type { OsuScore, OsuUser } from "./types";
import { fallbackCompleteSince } from "./play-sessions";
import { stripUntrackedProfilePresence } from "./player-shell-cache";
import { matchesModAcronymFilter, type ModFilterState } from "./mod-filter";
import { getTrackedPlayRank } from "./tracked-play-score";
import type { BestListRow } from "../components/player/ScoreRows";
import { getSortablePp, matchesModFilter, type BestSort } from "../components/player/BestScoresControls";
import { dedupeScores } from "./player-route";

const userRequestCache = new Map<string, Promise<OsuUser>>();
/** The Recent tab's plays, with what cutting them into sessions needs. */
export interface UserRecent {
  scores: OsuScore[];
  /** The list holds every play from this time on. */
  completeSince: number;
  /** The player's own timezone, or null from a backend that does not send it. */
  timeZone: string | null;
}
const userRecentRequestCache = new Map<number, Promise<UserRecent>>();
const userBestWindowRequestCache = new Map<number, Promise<OsuScore[]>>();
export const userDataCache = new Map<string, { data: OsuUser; expiresAt: number }>();
const userRecentDataCache = new Map<number, { data: UserRecent; expiresAt: number }>();
export const userBestWindowDataCache = new Map<number, { data: OsuScore[]; expiresAt: number }>();
export type PlayerSnapshotData = {
  user: OsuUser;
  bestScores: OsuScore[];
  keymodeKeyCounts?: number[];
  keymodePlayCounts?: { keyCount: number; count: number }[];
  fetchedAt: string;
  userFetchedAt: string;
  isStale: boolean;
};
export const playerSnapshotDataCache = new Map<string, { data: PlayerSnapshotData; expiresAt: number }>();
const playerSnapshotRequestCache = new Map<string, Promise<PlayerSnapshotData | null>>();
interface PlayerAboutData {
  html: string | null;
  raw: string | null;
  /** A restricted player's own page, written here: render `raw`. */
  own?: boolean;
}
export const playerAboutDataCache = new Map<number, { data: PlayerAboutData; expiresAt: number }>();
const playerAboutRequestCache = new Map<string, Promise<PlayerAboutData>>();
export const USER_CLIENT_CACHE_TTL = 5 * 60 * 1000;
const USER_RECENT_CLIENT_CACHE_TTL = 2 * 60 * 1000;
export const USER_BEST_WINDOW_CLIENT_CACHE_TTL = 5 * 60 * 1000;
const PLAYER_SNAPSHOT_CLIENT_CACHE_TTL = 5 * 60 * 1000;
const PLAYER_ABOUT_CLIENT_CACHE_TTL = 2 * 60 * 1000;
const PLAYER_ABOUT_LIVE_TIMEOUT_MS = 8_000;
export const PLAYER_RECENT_LIVE_TIMEOUT_MS = 8_000;
const RESTRICTED_PP_LIVE_TIMEOUT_MS = 8_000;
// The backend rebuilds these standings at most once a minute.
const RESTRICTED_PP_CLIENT_CACHE_TTL = 60_000;
const restrictedPpDataCache = new Map<number, { data: RestrictedPpPlayer | null; expiresAt: number }>();
const restrictedPpRequestCache = new Map<number, Promise<RestrictedPpPlayer | null>>();
const PROFILE_USER_METADATA_STALE_MS = 10 * 60_000;
// A snapshot whose user metadata the backend has not refreshed inside
// PROFILE_USER_METADATA_STALE_MS used to cache for a single second, on the
// assumption the retry ladder below would pick up the queued refresh and
// re-cache at the full TTL. It does that about 59% of the time; the rest of the
// time the entry expired before the visitor could come back, so re-entering a
// profile paid for another ~690KB snapshot and another skeleton. Nearly every
// stored profile sits past the stale mark (13,335 of 13,373 on prod), so that
// was the normal path, not the exception. Keep the shortened TTL -- a stale
// profile really should be re-checked sooner -- but make it long enough to
// survive a back-and-forth, and let the stale-while-revalidate window below
// cover the gap beyond it.
const PROFILE_USER_METADATA_STALE_CACHE_TTL = 60_000;
// Past its TTL a cached snapshot is still worth painting immediately while a
// fresh one loads underneath. Re-entering a profile is the common case and the
// visitor already saw this data seconds ago; showing it again beats showing a
// skeleton. Beyond this window the data is old enough to be worth waiting for.
const PLAYER_SNAPSHOT_STALE_WHILE_REVALIDATE_MS = 30 * 60_000;
// Each ladder rung asks only when the profile was last refreshed and downloads
// the snapshot again once that moved, but the ladder re-arms on every mount.
// Without this, bouncing in and out of a profile multiplies the ladder by the
// number of visits; one run per profile per cooldown is plenty given the median
// refresh lands at ~22s.
export const PROFILE_USER_METADATA_RETRY_COOLDOWN_MS = 30_000;
export const playerSnapshotMetadataRetryStartedAt = new Map<string, number>();
const BEST_SCORES_WINDOW_SIZE = 200;

export function bestListRowKey(row: BestListRow): string {
  return row.kind === "score" ? getScoreIdentity(row.score) : `tracked:${row.play.beatmapId}`;
}

function bestListRowPp(row: BestListRow): number | null {
  return row.kind === "score" ? getSortablePp(row.score) : row.play.pp;
}

function bestListRowTimeMs(row: BestListRow): number {
  if (row.kind === "score") return getScoreTimeMs(row.score);
  const ms = row.play.playedAt ? new Date(row.play.playedAt).getTime() : 0;
  return Number.isFinite(ms) ? ms : 0;
}

export function sortBestListRows(rows: BestListRow[], sort: BestSort): BestListRow[] {
  const copy = [...rows];
  if (sort === "pp-desc" || sort === "pp-asc") {
    copy.sort((a, b) => {
      const aPp = bestListRowPp(a);
      const bPp = bestListRowPp(b);
      if (aPp == null && bPp == null) return 0;
      if (aPp == null) return 1;
      if (bPp == null) return -1;
      return sort === "pp-desc" ? bPp - aPp : aPp - bPp;
    });
    return copy;
  }

  copy.sort((a, b) => {
    const diff = bestListRowTimeMs(b) - bestListRowTimeMs(a);
    return sort === "newest" ? diff : -diff;
  });
  return copy;
}

/** The mod filter over either kind of row, so a merged keymode list can be
    ranked and cut once and filtered afterwards. */
export function bestListRowMatchesModFilter(row: BestListRow, modFilter: ModFilterState): boolean {
  return row.kind === "score"
    ? matchesModFilter(row.score, modFilter)
    : matchesModAcronymFilter(row.play.mods, modFilter);
}

export function bestListRowRank(row: BestListRow): string {
  return row.kind === "score" ? getDisplayedRank(row.score) : getTrackedPlayRank(row.play);
}


export function hasProjectedOnlyProfileStats(user: OsuUser): boolean {
  const stats = user.statistics;
  const gradeCount =
    (stats.grade_counts?.ss ?? 0) +
    (stats.grade_counts?.ssh ?? 0) +
    (stats.grade_counts?.s ?? 0) +
    (stats.grade_counts?.sh ?? 0) +
    (stats.grade_counts?.a ?? 0);
  const hasRankingSignal =
    stats.pp > 0 ||
    stats.global_rank != null ||
    stats.country_rank != null;

  return hasRankingSignal &&
    stats.hit_accuracy === 0 &&
    stats.play_count === 0 &&
    (stats.play_time ?? 0) === 0 &&
    stats.total_hits === 0 &&
    gradeCount === 0;
}

export function hasValidDate(value: string | null | undefined): value is string {
  if (!value) return false;
  return Number.isFinite(Date.parse(value));
}

function sortRecentScores(scores: OsuScore[]): OsuScore[] {
  return [...scores].sort((a, b) => getScoreTimeMs(b) - getScoreTimeMs(a));
}

/* An import and the osu! row for the same play never share an identity, so
   an osu! row arriving later takes the import's place here. */
export function mergeRecentScores(current: OsuScore[], fetched: OsuScore[]): OsuScore[] {
  return sortRecentScores(dropCompanellaOsuTwins(dedupeScores([...fetched, ...current])));
}

function getScoreListSignature(scores: OsuScore[]): string {
  return scores
    .map((score) => [
      getScoreIdentity(score),
      score.pp ?? "",
      score.accuracy ?? "",
      getScoreTimeMs(score),
      score.companellaTimed ? "timed" : "",
    ].join(":"))
    .join("|");
}

export function scoreListsAreEquivalent(a: OsuScore[], b: OsuScore[]): boolean {
  return a.length === b.length && getScoreListSignature(a) === getScoreListSignature(b);
}

export function profileUsersAreEquivalent(a: OsuUser | null, b: OsuUser): boolean {
  if (!a) return false;
  return (
    a.id === b.id &&
    a.username === b.username &&
    a.avatar_url === b.avatar_url &&
    a.country_code === b.country_code &&
    a.is_online === b.is_online &&
    a.last_visit === b.last_visit &&
    a.is_supporter === b.is_supporter &&
    a.account_status === b.account_status &&
    a.display_name === b.display_name &&
    a.display_name_source === b.display_name_source &&
    a.display_name_next_change_at === b.display_name_next_change_at &&
    JSON.stringify(a.server_links ?? []) === JSON.stringify(b.server_links ?? []) &&
    JSON.stringify(a.team ?? null) === JSON.stringify(b.team ?? null) &&
    a.statistics?.pp === b.statistics?.pp &&
    a.statistics?.play_count === b.statistics?.play_count &&
    a.statistics?.global_rank === b.statistics?.global_rank &&
    a.statistics?.country_rank === b.statistics?.country_rank
  );
}

export function profileSnapshotUserMetadataIsStale(snapshot: Pick<PlayerSnapshotData, "userFetchedAt">): boolean {
  const fetchedAt = Date.parse(snapshot.userFetchedAt);
  return !Number.isFinite(fetchedAt) || Date.now() - fetchedAt >= PROFILE_USER_METADATA_STALE_MS;
}

export function loadUserCached(username: string): Promise<OsuUser> {
  const cacheKey = username.trim().toLowerCase();
  const now = Date.now();
  const cachedData = userDataCache.get(cacheKey);
  if (cachedData && cachedData.expiresAt > now) {
    return Promise.resolve(cachedData.data);
  }
  if (cachedData) {
    userDataCache.delete(cacheKey);
  }

  const cached = userRequestCache.get(cacheKey);
  if (cached) return cached;

  const request = getUser({ data: { key: username } })
    .then((user) => {
      const profileUser = stripUntrackedProfilePresence(user);
      userDataCache.set(cacheKey, {
        data: profileUser,
        expiresAt: Date.now() + USER_CLIENT_CACHE_TTL,
      });
      return profileUser;
    })
    .finally(() => {
      userRequestCache.delete(cacheKey);
    });

  userRequestCache.set(cacheKey, request);
  return request;
}

export function readCachedUser(username: string): OsuUser | undefined {
  const cacheKey = username.trim().toLowerCase();
  const cachedData = userDataCache.get(cacheKey);
  if (!cachedData) return undefined;
  if (cachedData.expiresAt <= Date.now()) {
    userDataCache.delete(cacheKey);
    return undefined;
  }
  return cachedData.data;
}

export function resetPlayerSnapshotCachesForTests(): void {
  playerSnapshotDataCache.clear();
  playerSnapshotRequestCache.clear();
  playerSnapshotMetadataRetryStartedAt.clear();
  userDataCache.clear();
  userBestWindowDataCache.clear();
  restrictedPpDataCache.clear();
  restrictedPpRequestCache.clear();
}

export function loadPlayerSnapshotCached(
  username: string,
  options: {
    bypassDataCache?: boolean;
    // Invoked when a stale-but-usable entry was served from cache and the
    // refresh behind it landed, so the page can swap in the newer data.
    onRevalidated?: (data: PlayerSnapshotData) => void;
  } = {},
): Promise<PlayerSnapshotData | null> {
  const cacheKey = username.trim().toLowerCase();
  const now = Date.now();
  const cachedData = playerSnapshotDataCache.get(cacheKey);
  if (!options.bypassDataCache && cachedData) {
    if (cachedData.expiresAt > now) return Promise.resolve(cachedData.data);
    if (now - cachedData.expiresAt <= PLAYER_SNAPSHOT_STALE_WHILE_REVALIDATE_MS) {
      const { onRevalidated } = options;
      void fetchPlayerSnapshot(cacheKey, username).then((fresh) => {
        if (fresh && onRevalidated) onRevalidated(fresh);
      }).catch(() => undefined);
      return Promise.resolve(cachedData.data);
    }
    // Too old to paint. Drop it so a failed refetch cannot resurrect it.
    playerSnapshotDataCache.delete(cacheKey);
  }
  return fetchPlayerSnapshot(cacheKey, username);
}

/* The stored profile again, but only once the backend has refreshed it since
   `held` was served; null while the queued refresh is still on its way. */
export async function loadPlayerSnapshotIfRefreshed(
  username: string,
  held: Pick<PlayerSnapshotData, "fetchedAt" | "userFetchedAt">,
): Promise<PlayerSnapshotData | null> {
  const freshness = await fetchLivePlayerProfileFreshnessDirect(username);
  if (!freshness) return null;
  if (freshness.userFetchedAt === held.userFetchedAt && freshness.fetchedAt === held.fetchedAt) return null;
  return loadPlayerSnapshotCached(username, { bypassDataCache: true });
}

/** The backend answered that there is no such player (or they deleted their profile), as opposed to failing. */
export function isMissingPlayer(error: unknown): boolean {
  return error instanceof LiveBackendRequestError && error.status === 404;
}

/* Null when the backend could not be read; rejects only for a missing player. */
function fetchPlayerSnapshot(cacheKey: string, username: string): Promise<PlayerSnapshotData | null> {
  const cached = playerSnapshotRequestCache.get(cacheKey);
  if (cached) return cached;

  const request = fetchLivePlayerProfileSnapshotDirect(username)
    .then((snapshot) => {
      if (!snapshot) return null;
      const data = {
        user: snapshot.user,
        bestScores: dedupeScores(snapshot.bestScores),
        keymodeKeyCounts: snapshot.keymodeKeyCounts,
        keymodePlayCounts: snapshot.keymodePlayCounts,
        fetchedAt: snapshot.fetchedAt,
        userFetchedAt: snapshot.userFetchedAt,
        isStale: snapshot.isStale,
      };
      const userMetadataStale = profileSnapshotUserMetadataIsStale(data);
      const cacheTtl = userMetadataStale ? PROFILE_USER_METADATA_STALE_CACHE_TTL : PLAYER_SNAPSHOT_CLIENT_CACHE_TTL;
      const userCacheTtl = userMetadataStale ? PROFILE_USER_METADATA_STALE_CACHE_TTL : USER_CLIENT_CACHE_TTL;
      playerSnapshotDataCache.set(cacheKey, {
        data,
        expiresAt: Date.now() + cacheTtl,
      });
      userDataCache.set(cacheKey, {
        data: data.user,
        expiresAt: Date.now() + userCacheTtl,
      });
      userBestWindowDataCache.set(data.user.id, {
        data: data.bestScores,
        expiresAt: Date.now() + USER_BEST_WINDOW_CLIENT_CACHE_TTL,
      });
      return data;
    })
    .catch((error: unknown) => {
      if (isMissingPlayer(error)) throw error;
      return null;
    })
    .finally(() => {
      playerSnapshotRequestCache.delete(cacheKey);
    });

  playerSnapshotRequestCache.set(cacheKey, request);
  return request;
}

export function loadUserRecentCached(userId: number): Promise<UserRecent> {
  const now = Date.now();
  const cachedData = userRecentDataCache.get(userId);
  if (cachedData && cachedData.expiresAt > now) {
    return Promise.resolve(cachedData.data);
  }
  if (cachedData) {
    userRecentDataCache.delete(userId);
  }

  const cached = userRecentRequestCache.get(userId);
  if (cached) return cached;

  const request = withTimeout(fetchLivePlayerRecentScoresDirect(userId), PLAYER_RECENT_LIVE_TIMEOUT_MS)
    // The Companella imports ride next to the osu! plays and are cached with them.
    .then((section) => {
      const imports = companellaImportsToScores(section.imports);
      const completeSince = Date.parse(section.completeSince ?? "");
      const data: UserRecent = {
        scores: mergeRecentScores(section.payload, imports),
        completeSince: Number.isFinite(completeSince) ? completeSince : fallbackCompleteSince(section.payload, imports),
        timeZone: section.timezone ?? null,
      };
      userRecentDataCache.set(userId, { data, expiresAt: Date.now() + USER_RECENT_CLIENT_CACHE_TTL });
      return data;
    })
    .finally(() => {
      userRecentRequestCache.delete(userId);
    });

  userRecentRequestCache.set(userId, request);
  return request;
}

/** Drops the cached recent list, so the next load reads the backend again. */
export function forgetUserRecent(userId: number): void {
  userRecentDataCache.delete(userId);
  userRecentRequestCache.delete(userId);
}

export function readCachedUserRecent(userId: number): UserRecent | undefined {
  const cachedData = userRecentDataCache.get(userId);
  if (!cachedData) return undefined;
  if (cachedData.expiresAt <= Date.now()) {
    userRecentDataCache.delete(userId);
    return undefined;
  }
  return cachedData.data;
}

export function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timeout = window.setTimeout(() => reject(new Error("Request timed out.")), timeoutMs);
    promise
      .then(resolve, reject)
      .finally(() => window.clearTimeout(timeout));
  });
}

export function loadPlayerAboutCached(userId: number, username: string): Promise<PlayerAboutData> {
  const now = Date.now();
  const cachedData = playerAboutDataCache.get(userId);
  if (cachedData && cachedData.expiresAt > now) {
    return Promise.resolve(cachedData.data);
  }
  if (cachedData) {
    playerAboutDataCache.delete(userId);
  }

  const requestKey = `${userId}:${username.trim().toLowerCase()}`;
  const cached = playerAboutRequestCache.get(requestKey);
  if (cached) return cached;

  const request = withTimeout(fetchLivePlayerAboutDirect(userId), PLAYER_ABOUT_LIVE_TIMEOUT_MS)
    .then((section): PlayerAboutData => ({
      html: section?.payload.html ?? null,
      raw: section?.payload.raw ?? null,
      own: section?.payload.own === true,
    }))
    .finally(() => {
      playerAboutRequestCache.delete(requestKey);
    });

  playerAboutRequestCache.set(requestKey, request);
  return request.then((about) => {
    playerAboutDataCache.set(userId, {
      data: about,
      expiresAt: Date.now() + PLAYER_ABOUT_CLIENT_CACHE_TTL,
    });
    return about;
  });
}

// osu! sends an empty About as a bare wrapper div, which would otherwise render
// as an empty card.
export function isBlankAboutHtml(html: string): boolean {
  if (/<(img|iframe|video|audio|hr)\b/i.test(html)) return false;
  return html.replace(/<[^>]*>/g, "").replace(/&nbsp;|\s/g, "") === "";
}

export function readCachedPlayerAbout(userId: number): PlayerAboutData | undefined {
  const cachedData = playerAboutDataCache.get(userId);
  if (!cachedData) return undefined;
  if (cachedData.expiresAt <= Date.now()) {
    playerAboutDataCache.delete(userId);
    return undefined;
  }
  return cachedData.data;
}

export function loadRestrictedPpCached(userId: number): Promise<RestrictedPpPlayer | null> {
  const cached = restrictedPpRequestCache.get(userId);
  if (cached) return cached;

  const request = withTimeout(fetchRestrictedPpPlayerDirect(userId), RESTRICTED_PP_LIVE_TIMEOUT_MS)
    .then((standing) => {
      restrictedPpDataCache.set(userId, {
        data: standing,
        expiresAt: Date.now() + RESTRICTED_PP_CLIENT_CACHE_TTL,
      });
      return standing;
    })
    .finally(() => {
      restrictedPpRequestCache.delete(userId);
    });

  restrictedPpRequestCache.set(userId, request);
  return request;
}

/** Undefined when nothing is cached; null is a cached "no standing". */
export function readCachedRestrictedPp(userId: number): RestrictedPpPlayer | null | undefined {
  const cachedData = restrictedPpDataCache.get(userId);
  if (!cachedData) return undefined;
  if (cachedData.expiresAt <= Date.now()) {
    restrictedPpDataCache.delete(userId);
    return undefined;
  }
  return cachedData.data;
}

export function loadUserBestWindowCached(userId: number): Promise<OsuScore[]> {
  const now = Date.now();
  const cachedData = userBestWindowDataCache.get(userId);
  if (cachedData && cachedData.expiresAt > now) {
    return Promise.resolve(cachedData.data);
  }
  if (cachedData) {
    userBestWindowDataCache.delete(userId);
  }

  const cached = userBestWindowRequestCache.get(userId);
  if (cached) return cached;

  const request = getUserScoresBestWindow({ data: { userId, totalLimit: BEST_SCORES_WINDOW_SIZE, parallel: true } })
    .then((scores) => {
      userBestWindowDataCache.set(userId, {
        data: scores,
        expiresAt: Date.now() + USER_BEST_WINDOW_CLIENT_CACHE_TTL,
      });
      return scores;
    })
    .finally(() => {
      userBestWindowRequestCache.delete(userId);
    });

  userBestWindowRequestCache.set(userId, request);
  return request;
}
