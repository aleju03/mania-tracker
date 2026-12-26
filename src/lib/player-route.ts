import { fetchLivePlayerCachedProfileSnapshot, fetchServerSupporterLook, type LivePlayerProfileSnapshot } from "./live-backend";
import { getDisplayedRank, getScoreIdentity } from "./score";
import { computeManiaSkills, type ManiaSkills } from "./maniacard";
import type { OsuCovers, OsuScore, OsuUser, UserProfileInsights } from "./types";
import { calculateUserProfileInsights } from "./profile-insights";
import { pageSeo, playerOgImagePath } from "./seo";
import type { PlayerTab } from "./player-tabs";
import { getAvailableKeyModes, getAvailableGrades, getRelevantMods } from "../components/player/BestScoresControls";

// With SSR pinned next to the backend (fra1 <-> Nuremberg, ~5ms RTT) the happy
// path is ~50ms; this budget exists to absorb backend event-loop stalls, which
// run ~0.5-1.5s. Waiting one out beats serving a skeleton: a miss costs the
// visitor a multi-second client-side refetch instead.
const PROFILE_CACHED_SNAPSHOT_LOADER_TIMEOUT_MS = 1_200;
// The SSR document only needs enough scores to paint the initial list; the
// profile-wide insight projection is calculated separately before this slice.
// The deferred post-mount refresh streams the full 200-score window straight
// from the live backend. Embedding all 200 made the player document the biggest
// origin-transfer line on Vercel.
const PROFILE_LOADER_BEST_SCORES_LIMIT = 50;
export function normalizePlayerTab(tab: PlayerTab): PlayerTab {
  return tab;
}

function getPlayerTabLabel(tab: PlayerTab): string {
  if (tab === "best") return "Best Performance";
  if (tab === "recent") return "Recent Plays";
  if (tab === "firsts") return "First Places";
  if (tab === "card") return "Maniacard";
  if (tab === "activity") return "Activity";
  if (tab === "skills") return "Skills";
  return "About";
}

function getPlayerTabSlug(tab: PlayerTab): string | null {
  if (tab === "best") return null;
  if (tab === "card") return "maniacard";
  if (tab === "firsts") return "first-places";
  return tab;
}

export function getPlayerTabPath(username: string, tab: PlayerTab): string {
  const encodedUsername = encodeURIComponent(username);
  const slug = getPlayerTabSlug(normalizePlayerTab(tab));
  return slug ? `/player/${encodedUsername}/${slug}` : `/player/${encodedUsername}`;
}

export type PlayerLoaderData = {
  cachedSnapshot: LivePlayerProfileSnapshot | null;
  /* The player's supporter look as the backend sent it (theme, frame, name,
     stats, plays, companion), so a reload renders it from the first paint. */
  cachedSupporterLook?: unknown;
  cachedInsights: UserProfileInsights | null;
  cachedBestFilters: PlayerBestFilterMetadata | null;
  cachedManiaCardSkills: ManiaSkills | null;
};

export type PlayerBestFilterMetadata = {
  keyModes: string[];
  mods: string[];
  /** Grade chip keys over the whole window, so the chips do not wait on it. */
  grades: string[];
};

// The cached snapshot is dehydrated into the SSR HTML, so every byte here is
// document weight and hydration work (~580KB raw for a 200-score snapshot,
// dominated by fields nothing on this page reads). Rebuild user/scores from
// the typed fields only; the deferred post-mount refresh fetches the full
// payload straight from the server, and the about tab fetches page
// HTML on demand.
function slimLoaderScore(score: OsuScore): OsuScore {
  const { weight: _weight, ...rest } = score;
  return {
    ...rest,
    beatmap: score.beatmap ? {
      id: score.beatmap.id,
      beatmapset_id: score.beatmap.beatmapset_id,
      difficulty_rating: score.beatmap.difficulty_rating,
      mode: score.beatmap.mode,
      status: score.beatmap.status,
      total_length: score.beatmap.total_length,
      cs: score.beatmap.cs,
      drain: score.beatmap.drain,
      accuracy: score.beatmap.accuracy,
      ar: score.beatmap.ar,
      bpm: score.beatmap.bpm,
      note_bpm: score.beatmap.note_bpm,
      convert: score.beatmap.convert,
      count_circles: score.beatmap.count_circles,
      count_sliders: score.beatmap.count_sliders,
      count_spinners: score.beatmap.count_spinners,
      max_combo: score.beatmap.max_combo,
      version: score.beatmap.version,
      url: score.beatmap.url,
    } : score.beatmap,
    beatmapset: score.beatmapset ? {
      id: score.beatmapset.id,
      title: score.beatmapset.title,
      artist: score.beatmapset.artist,
      creator: score.beatmapset.creator,
      user_id: score.beatmapset.user_id,
      status: score.beatmapset.status,
      play_count: score.beatmapset.play_count,
      favourite_count: score.beatmapset.favourite_count,
      submitted_date: score.beatmapset.submitted_date,
      ranked_date: score.beatmapset.ranked_date,
      last_updated: score.beatmapset.last_updated,
      bpm: score.beatmapset.bpm,
      preview_url: score.beatmapset.preview_url,
      covers: {
        list: score.beatmapset.covers?.list,
        cover: score.beatmapset.covers?.cover,
        "cover@2x": score.beatmapset.covers?.["cover@2x"],
      } as OsuCovers,
    } : score.beatmapset,
    user: score.user ? {
      id: score.user.id,
      username: score.user.username,
      avatar_url: score.user.avatar_url,
      country_code: score.user.country_code,
    } : score.user,
  };
}

function slimLoaderUser(user: OsuUser): OsuUser {
  return {
    id: user.id,
    username: user.username,
    avatar_url: user.avatar_url,
    cover_url: user.cover_url,
    cover: user.cover,
    country_code: user.country_code,
    country: user.country,
    join_date: user.join_date,
    last_visit: user.last_visit,
    is_active: user.is_active,
    is_online: user.is_online,
    is_supporter: user.is_supporter,
    statistics: user.statistics,
    rank_history: user.rank_history,
    rank_highest: user.rank_highest,
    page: null,
    badges: user.badges ?? [],
    user_achievements: [],
    follower_count: user.follower_count,
    mapping_follower_count: user.mapping_follower_count,
    previous_usernames: user.previous_usernames,
    playmode: user.playmode,
    playstyle: user.playstyle,
    post_count: user.post_count,
    comments_count: user.comments_count,
    ...(user.account_status ? { account_status: user.account_status } : {}),
    ...(user.display_name ? { display_name: user.display_name } : {}),
    ...(user.display_name_source ? { display_name_source: user.display_name_source } : {}),
    ...(user.display_name_next_change_at ? { display_name_next_change_at: user.display_name_next_change_at } : {}),
    ...(user.server_links?.length ? { server_links: user.server_links } : {}),
    ...(user.team ? { team: user.team } : {}),
  };
}

function slimLoaderSnapshot(snapshot: LivePlayerProfileSnapshot): LivePlayerProfileSnapshot {
  return {
    ...snapshot,
    user: slimLoaderUser(snapshot.user),
    bestScores: snapshot.bestScores.slice(0, PROFILE_LOADER_BEST_SCORES_LIMIT).map(slimLoaderScore),
  };
}

// Keep the SSR score payload capped without changing full-window UI: insights,
// filter options, and Maniacard skills are tiny projections calculated before
// trimming the scores used to paint the initial list.
export function buildPlayerLoaderData(snapshot: LivePlayerProfileSnapshot | null, supporterLook: unknown = null): PlayerLoaderData {
  const bestScores = snapshot ? dedupeScores(snapshot.bestScores) : [];
  return {
    cachedSupporterLook: supporterLook,
    cachedSnapshot: snapshot ? slimLoaderSnapshot({ ...snapshot, bestScores }) : null,
    cachedInsights: bestScores.length
      ? calculateUserProfileInsights(bestScores)
      : null,
    cachedBestFilters: bestScores.length
      ? buildPlayerBestFilterMetadata(bestScores)
      : null,
    cachedManiaCardSkills: bestScores.length
      ? computeManiaSkills(bestScores, { globalPp: snapshot?.user.statistics?.pp })
      : null,
  };
}

const PROFILE_SUPPORTER_LOOK_LOADER_TIMEOUT_MS = 300;

function withProfileLoaderBudget<T>(promise: Promise<T>, timeoutMs: number): Promise<T | null> {
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<null>((resolve) => {
    timeoutId = setTimeout(() => resolve(null), timeoutMs);
  });
  return Promise.race([
    promise.finally(() => {
      if (timeoutId) clearTimeout(timeoutId);
    }),
    timeoutPromise,
  ]);
}

// SSR fetches to the server occasionally fail instantly when a kept-alive
// socket was closed by the proxy between requests; a fresh connection almost
// always succeeds, so one immediate retry turns those misses into hits.
async function fetchCachedSnapshotWithRetry(username: string): Promise<LivePlayerProfileSnapshot | null> {
  try {
    return await fetchLivePlayerCachedProfileSnapshot({ data: { key: username } });
  } catch {
    return fetchLivePlayerCachedProfileSnapshot({ data: { key: username } });
  }
}

export async function loadPlayerRouteData(username: string): Promise<PlayerLoaderData> {
  // SSR only: on client navigations the page's own deferred snapshot fetch
  // goes straight to the live backend, so running the loader would round-trip
  // the same payload through a server function for nothing.
  if (typeof document !== "undefined") return buildPlayerLoaderData(null);

  let cachedSnapshot: LivePlayerProfileSnapshot | null = null;
  try {
    cachedSnapshot = await withProfileLoaderBudget(
      fetchCachedSnapshotWithRetry(username),
      PROFILE_CACHED_SNAPSHOT_LOADER_TIMEOUT_MS,
    );
  } catch {
    cachedSnapshot = null;
  }
  // a quick read, so the page renders in the player's look rather than
  // switching to it after it loads
  const supporterLook = cachedSnapshot?.user.id
    ? await fetchServerSupporterLook(cachedSnapshot.user.id, PROFILE_SUPPORTER_LOOK_LOADER_TIMEOUT_MS)
    : null;

  return buildPlayerLoaderData(cachedSnapshot, supporterLook);
}

/* The name the player shows, as the profile's loader read it: handed the
   profile route's own loader data, or a tab route's matches. */
export function playerHeadDisplayName(source: PlayerLoaderData | ReadonlyArray<{ loaderData?: unknown }> | undefined): string | null {
  const data = Array.isArray(source)
    ? source.map((match) => match.loaderData as PlayerLoaderData | undefined).find((loaded) => loaded?.cachedSnapshot)
    : (source as PlayerLoaderData | undefined);
  return data?.cachedSnapshot?.user?.display_name || null;
}

export function buildPlayerRouteHead({
  username,
  displayName,
  origin,
  tab,
}: {
  username: string;
  /* The name the player shows, which the title and description read by; the path and image keep the osu! name. */
  displayName?: string | null;
  origin: string;
  tab?: PlayerTab;
}) {
  const normalizedTab = normalizePlayerTab(tab ?? "best");
  const suffix = normalizedTab !== "best" ? ` ${getPlayerTabLabel(normalizedTab)}` : "";
  const path = getPlayerTabPath(username, normalizedTab);
  return pageSeo({
    title: `${displayName || username}${suffix}`,
    description: `${displayName || username}'s osu!mania stats.`,
    path,
    origin,
    image: playerOgImagePath(username, displayName),
    type: "profile",
  });
}

export function buildPlayerBestFilterMetadata(scores: OsuScore[]): PlayerBestFilterMetadata {
  return {
    keyModes: getAvailableKeyModes(scores),
    mods: getRelevantMods(scores),
    grades: getAvailableGrades(scores.map(getDisplayedRank), {}),
  };
}

export function dedupeScores(scores: OsuScore[]): OsuScore[] {
  const seen = new Set<string>();
  const unique: OsuScore[] = [];

  for (const score of scores) {
    const identity = getScoreIdentity(score);
    if (seen.has(identity)) continue;
    seen.add(identity);
    unique.push(score);
  }

  return unique;
}
