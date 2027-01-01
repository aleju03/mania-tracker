import { getRouteApi, useCanGoBack, useNavigate, useRouter } from "@tanstack/react-router";
import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { motion } from "framer-motion";
import { useLingui } from "@lingui/react/macro";
import { msg } from "@lingui/core/macro";
import type { MessageDescriptor } from "@lingui/core";
import { getReplayParsed, getBeatmapFile, getScore, lookupBeatmapByChecksum, getUserScoresBest, getUserScoresFirsts, getUserScoresPinned, getUserScoresRecent, searchBeatmaps, getBeatmapScores, getRankings, getBeatmapScoreLookupStatus, getPartialBeatmapScores, submitCommunityBeatmap } from "../../lib/osu";
import { searchPlayers } from "../../lib/player-search";
import { calculateManiaStarRating } from "../../lib/mania-star-rating";
import { preloadReplayRenderer } from "../../lib/replay-renderer-loader";
import { filterBeatmapSearchResults } from "../../lib/beatmap-search";
import { getDisplayedAccuracy, getDisplayedRank, getEffectiveManiaKeyCount, getManiaKeyModCount, getManiaParseKeyCount, getModDisplayList, getScoreRate, scoreHasReplay, scoreUsesLazerScoring } from "../../lib/score";
import { useAppStore, useHiddenUserIds, useSelectedCountry } from "../../store";
import { PageHeader } from "../layout/PageHeader";
import { CLIENT_CACHE_TTL, isCacheStale } from "../../lib/cache";
import { MissingBeatmapPanel, ReplayBrowseView } from "./ReplayBrowseView";
import type { ReplayBrowseMode } from "./ReplayBrowseView";
import { ReplaySideBySideView } from "./ReplaySideBySideView";
import { ReplayInfo } from "./ReplayInfo";
import type { ReplayPlayerProfile } from "./ReplayInfo";
import { PlayerReportModal, type ReportablePlay } from "../player/PlayerReportModal";
import { useAuth } from "../../lib/auth-context";
import { track } from "../../lib/analytics";
import { withTimeout } from "../../lib/promise-timeout";
import { normalizeReplayPlayerParam, shouldStartReplayPlayerLoad } from "../../lib/replay-player-autoload";
import { getReplayBackNavigation } from "../../lib/replay-navigation";
import { unpackReplayFrames } from "../../lib/replay-frames";
import { parseReplayScoreInput } from "../../lib/replay-score-input";
import { getReplayScoreAvailability, isReplayFileMissingError, replayFileMissingMessage } from "../../lib/replay-score-availability";
import { buildReplayDownloadUrl, buildReplayShareUrl, replayDownloadFilename } from "../../lib/replay-share";
import { getBeatmapAudioUrl } from "../../lib/audio-url";
import { parseCachedManiaBeatmap } from "../../lib/parsed-beatmap-cache";
import { extractReplayScoreIdFromFilename, scoreMatchesUploadedReplay, stableModBitmaskToMods, type UploadedReplayParseResult } from "../../lib/replay-upload";
import { getUploadedReplayBeatmapResolution, getUploadedReplayOpenData } from "../../lib/uploaded-replay-open";
import { unpackUploadedReplay, type UploadedReplayBeatmapResolution, type UploadedReplayPacked } from "../../lib/uploaded-replay-payload";
import { matchLocalBeatmapFile } from "../../lib/replay-local-beatmap";
import { getCommunityBeatmapAssetUrl, uploadCommunityBeatmapAssets } from "../../lib/community-beatmap-assets";
import type { BeatmapChecksumLookupResult } from "../../lib/osu/replay";
import { startProgressPoll } from "../../lib/progress-poll";
import {
  fetchLiveGlobalRankings,
  fetchLivePlayerCachedProfileSnapshotDirect,
  fetchLivePlayerRecentScoresDirect,
  isLiveBackendConfigured,
  type LiveGlobalRankingEntry,
  type LivePlayerProfileSnapshot,
} from "../../lib/live-backend";
import { GLOBAL_SCOPE_CODE, isGlobalScope } from "../../lib/country";
import { isRegionScope } from "../../lib/regions";
import { readGlobalTopPlayersCache, readGlobalTopPlayersMemoryCache, writeGlobalTopPlayersCache } from "../../lib/global-top-players-cache";
import {
  clearRecentReplays,
  readRecentReplays,
  recordRecentReplay,
  recentReplayScoreKey,
  recentReplayUploadKey,
  removeRecentReplay,
  type RecentReplayEntry,
} from "../../lib/replay-recent";
import { deleteUploadedReplay, fetchUploadedReplayPermissions } from "../../lib/uploaded-replays";
import { fetchRestrictedPpReplay, pickRestrictedPpReplayChart } from "../../lib/restricted-pp-replay";
import type { ManiaBeatmap } from "../../lib/beatmap-parser";
import type { BeatmapScoreLookupStatus, OsuMod, OsuScore, OsuBeatmapset, OsuBeatmap } from "../../lib/types";
import type { ServerReplay } from "../../lib/replay-types";
import { REPLAY_LANDING_SEO_TITLE, isReplayBrowseTab } from "../../lib/replay-route";
import { ReplayViewer } from "./ReplayViewer";

function browseModeFromTab(tab: unknown): ReplayBrowseMode {
  return isReplayBrowseTab(tab) ? tab : "player";
}

type PlayerScoreGroups = { best: OsuScore[]; firsts: OsuScore[]; pinned: OsuScore[]; recent: OsuScore[] };
type PlayerScoreGroupLoading = Record<keyof PlayerScoreGroups, boolean>;
type ReplayBeatmapFileStatus = "unknown" | "cached" | "fetched" | "unavailable";
const MAX_UPLOAD_REPLAY_BYTES = 25 * 1024 * 1024;
const REPLAY_PLAYER_LIVE_CACHE_TIMEOUT_MS = 900;
const REPLAY_PLAYER_INITIAL_SCORE_TARGET_MS = 2000;
const REPLAY_PLAYER_BEST_DISPLAY_LIMIT = 100;
const REPLAY_PLAYER_BEST_FALLBACK_LIMIT = 50;
const REPLAY_PLAYER_RECENT_LIMIT = 25;
const REPLAY_PLAYER_PINNED_LIMIT = 25;
const REPLAY_PLAYER_FIRSTS_LIMIT = 50;

type ReplayUploadResponse = {
  id: string;
  url: string;
  storage?: "r2" | "local";
  ownerUserId?: number | null;
  filename?: string | null;
  // The server parsed the file to validate it, so the viewer opens from this
  // instead of decoding the .osr again in the browser.
  replay?: UploadedReplayPacked;
  // Null when osu! could not be reached during the upload; retried separately.
  beatmap?: UploadedReplayBeatmapResolution | null;
  error?: string;
};

type ReplayLoadingStep = "score" | "assets" | "viewer" | "upload" | "shared-upload";

type UploadedReplayOpenOptions = {
  uploadId: string;
  shareUrl: string;
  source: "owner" | "shared";
  filename?: string | null;
};

// An uploaded .osr whose beatmap couldn't be fetched (unsubmitted/deleted map,
// or all download sources failed). Kept around so the viewer can finish
// loading once the user supplies the map as a local .osz/.osu.
type PendingBeatmapUpload = {
  checksum: string;
  reason: "unlisted" | "file-unavailable";
  beatmapMeta: BeatmapChecksumLookupResult | null;
  uploaded: UploadedReplayParseResult;
  scoreId: number | null;
  options: UploadedReplayOpenOptions;
};

// Song and background for a map osu! can't supply: blob object URLs pulled
// out of the .osz the viewer just dropped, or same-origin URLs to the copies a
// previous contributor left in the community store (`remote`, which the video
// exporter's backend can fetch where a blob: URL is unreachable).
type LocalBeatmapAssets = {
  audioUrl: string | null;
  backgroundUrl: string | null;
  remote: boolean;
};

const EMPTY_LOCAL_BEATMAP_ASSETS: LocalBeatmapAssets = { audioUrl: null, backgroundUrl: null, remote: false };

async function postUploadedReplay(buffer: ArrayBuffer, filename?: string): Promise<ReplayUploadResponse> {
  const response = await fetch("/api/replay-upload", {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
      ...(filename ? { "X-Replay-Filename": encodeURIComponent(filename) } : {}),
    },
    body: buffer,
  });
  const payload = await response.json().catch(() => null) as ReplayUploadResponse | null;
  if (!response.ok || !payload?.id || !payload.url) {
    throw new Error(payload?.error || "Failed to save replay upload.");
  }
  return payload;
}


function formatMissingBeatmapLabel(beatmapMeta: BeatmapChecksumLookupResult): string {
  const set = beatmapMeta.beatmapset;
  const title = [set?.artist, set?.title].filter(Boolean).join(" - ");
  const version = beatmapMeta.version ? ` [${beatmapMeta.version}]` : "";
  return `${title || `beatmap #${beatmapMeta.id}`}${version}`;
}

// Returns descriptors rather than strings: this runs outside a component, so
// the caller resolves them against its own i18n instance.
function getReplayLoadingCopy(step: ReplayLoadingStep, elapsedMs: number, beatmapFileStatus: ReplayBeatmapFileStatus, scoreJustSet: boolean): { title: MessageDescriptor; detail: MessageDescriptor } {
  const elapsedSeconds = Math.floor(elapsedMs / 1000);
  const elapsedLabel = elapsedSeconds >= 4 ? ` (${elapsedSeconds}s)` : "";
  const chartReady = beatmapFileStatus === "cached" || beatmapFileStatus === "fetched";

  if (elapsedMs >= 8_000) {
    const isUpload = step === "upload" || step === "shared-upload";
    return {
      title: msg`Still loading${elapsedLabel}`,
      detail: isUpload
        ? msg`Matching the replay to its beatmap.`
        : scoreJustSet
          ? msg`This score is brand new. osu! takes a moment before the replay can be downloaded.`
          : chartReady
            ? msg`Chart loaded. Still fetching the replay.`
            : msg`Still fetching the replay and chart.`,
    };
  }

  switch (step) {
    case "score":
      return {
        title: msg`Looking up the score${elapsedLabel}`,
        detail: msg`Making sure a replay is available.`,
      };
    case "assets":
      if (beatmapFileStatus === "unavailable") {
        return {
          title: msg`Downloading replay${elapsedLabel}`,
          detail: msg`The chart file isn't available, so only the replay will load.`,
        };
      }
      if (chartReady) {
        return {
          title: msg`Downloading replay${elapsedLabel}`,
          detail: msg`Chart loaded. Fetching the replay.`,
        };
      }
      return {
        title: msg`Downloading replay and beatmap${elapsedLabel}`,
        detail: msg`Fetching the replay and the chart file.`,
      };
    case "viewer":
      return {
        title: msg`Almost there${elapsedLabel}`,
        detail: msg`Setting up the viewer.`,
      };
    case "upload":
      return {
        title: msg`Reading the replay file${elapsedLabel}`,
        detail: msg`Parsing the file and finding its beatmap.`,
      };
    case "shared-upload":
      return {
        title: msg`Opening shared replay${elapsedLabel}`,
        detail: msg`Fetching the replay and finding its beatmap.`,
      };
  }
}

function mergeScoresById(...groups: OsuScore[][]): OsuScore[] {
  const byId = new Map<number, OsuScore>();
  for (const group of groups) {
    for (const score of group) byId.set(score.id, score);
  }
  return Array.from(byId.values());
}

function createEmptyPlayerScoreGroups(): PlayerScoreGroups {
  return { best: [], firsts: [], pinned: [], recent: [] };
}

function createPlayerScoreGroupLoading(isLoading: boolean): PlayerScoreGroupLoading {
  return { best: isLoading, firsts: isLoading, pinned: isLoading, recent: isLoading };
}

function hasAnyPlayerScore(groups: PlayerScoreGroups): boolean {
  return groups.best.length > 0 || groups.firsts.length > 0 || groups.pinned.length > 0 || groups.recent.length > 0;
}

function buildPlayerScoreGroups(raw: PlayerScoreGroups): PlayerScoreGroups {
  const filterReplayable = (scores: OsuScore[]) => scores.filter((s) => scoreHasReplay(s));
  const pinned = filterReplayable(raw.pinned);
  const pinnedIds = new Set(pinned.map((score) => score.id));
  const best = filterReplayable(raw.best).filter((score) => !pinnedIds.has(score.id));
  const bestIds = new Set(best.map((score) => score.id));
  const firsts = filterReplayable(raw.firsts).filter((score) => !pinnedIds.has(score.id) && !bestIds.has(score.id));
  // Recent is intentionally not deduped against the others: a recent play that
  // is also a best score is exactly what you want to see as "new".
  const recent = filterReplayable(raw.recent);
  return { best, firsts, pinned, recent };
}

function getSnapshotUserId(snapshot: LivePlayerProfileSnapshot | null): number | null {
  const userId = Number(snapshot?.user?.id);
  return Number.isInteger(userId) && userId > 0 ? userId : null;
}

function getSnapshotBestScores(snapshot: LivePlayerProfileSnapshot | null): OsuScore[] {
  return Array.isArray(snapshot?.bestScores)
    ? snapshot.bestScores.slice(0, REPLAY_PLAYER_BEST_DISPLAY_LIMIT)
    : [];
}

async function fetchReplayCachedProfileSnapshot(key: string): Promise<LivePlayerProfileSnapshot | null> {
  if (!isLiveBackendConfigured()) return null;
  try {
    return await withTimeout(
      fetchLivePlayerCachedProfileSnapshotDirect(key),
      REPLAY_PLAYER_LIVE_CACHE_TIMEOUT_MS,
      "Timed out loading cached profile snapshot",
    );
  } catch {
    return null;
  }
}

const replayRoute = getRouteApi("/replay");

export function ReplayPage() {
  const { t, i18n } = useLingui();
  // The search param `t` (start timestamp) is renamed on the way in so it
  // doesn't shadow the translation macro above.
  const { scoreId, beatmapsetId, uploadId, importId, t: initialTime, tab, player: playerParam, compareA, compareB } = replayRoute.useSearch();
  const sideBySide = compareA != null && compareB != null ? { left: compareA, right: compareB } : null;
  const loaderData = replayRoute.useLoaderData();
  const navigate = useNavigate();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const rawSelectedCountry = useSelectedCountry();
  // Replay browse scopes osu! scoreboards by country; regions have no osu!
  // scoreboard scope, so they browse as Global here.
  const selectedCountry = isRegionScope(rawSelectedCountry) ? GLOBAL_SCOPE_CODE : rawSelectedCountry;
  const hiddenUserIds = useHiddenUserIds();
  const cachedRankings = useAppStore((s) => s.rankingsByCountry[selectedCountry] ?? null);
  const rankingsFetchedAt = useAppStore((s) => s.rankingsFetchedAtByCountry[selectedCountry] ?? null);
  const setRankings = useAppStore((s) => s.setRankings);
  const selectedIsGlobal = isGlobalScope(selectedCountry);
  const [globalSuggestions, setGlobalSuggestions] = useState<LiveGlobalRankingEntry[] | null>(
    () => readGlobalTopPlayersMemoryCache()?.data ?? null,
  );
  const [replay, setReplay] = useState<ServerReplay | null>(null);
  const [beatmap, setBeatmap] = useState<ManiaBeatmap | null>(null);
  // Raw .osu text backing `beatmap`; the storyboard loader reads the
  // [Events] section and the widescreen flag from it.
  const [beatmapFileContent, setBeatmapFileContent] = useState<string | null>(null);
  const [scoreInfo, setScoreInfo] = useState<OsuScore | null>(null);
  const [uploadedReplayMods, setUploadedReplayMods] = useState<OsuMod[]>([]);
  const [uploadedBeatmapsetId, setUploadedBeatmapsetId] = useState<number | undefined>(undefined);
  const [uploadedReplayShareUrl, setUploadedReplayShareUrl] = useState<string | null>(null);
  const [loadedUploadId, setLoadedUploadId] = useState<string | null>(null);
  // Uploads intentionally use the uploader's replay skin. The .osr can name a
  // different player (and occasionally resolve to that player's API score),
  // but uploading your own play is overwhelmingly the normal case.
  const [uploadedReplayOwner, setUploadedReplayOwner] = useState<{ uploadId: string; userId: number } | null>(null);
  // Whether the viewer may take the loaded upload down. Only the owner index
  // knows whose upload it is, so this is asked once per loaded upload.
  const [canDeleteLoadedUpload, setCanDeleteLoadedUpload] = useState(false);
  const [deletingUpload, setDeletingUpload] = useState(false);
  // Set when the user backs out of an uploadId (clear/cancel) so the
  // shared-load effect doesn't reload it during the render gap between the
  // state reset and the navigation that removes ?uploadId from the URL.
  const dismissedUploadIdRef = useRef<string | null>(null);
  const [pendingBeatmapUpload, setPendingBeatmapUpload] = useState<PendingBeatmapUpload | null>(null);
  const [localBeatmapError, setLocalBeatmapError] = useState<string | null>(null);
  const [localBeatmapLoading, setLocalBeatmapLoading] = useState(false);
  const [localBeatmapAssets, setLocalBeatmapAssets] = useState<LocalBeatmapAssets>(EMPTY_LOCAL_BEATMAP_ASSETS);
  const localBeatmapAssetUrlsRef = useRef<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [replayLoadingStep, setReplayLoadingStep] = useState<ReplayLoadingStep>("score");
  const [replayBeatmapFileStatus, setReplayBeatmapFileStatus] = useState<ReplayBeatmapFileStatus>("unknown");
  const [replayLoadingStartedAt, setReplayLoadingStartedAt] = useState(0);
  const [replayLoadingElapsedMs, setReplayLoadingElapsedMs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [playerSearchQuery, setPlayerSearchQuery] = useState("");
  const [scorePreview, setScorePreview] = useState<OsuScore | null>(null);
  const [scorePreviewLoading, setScorePreviewLoading] = useState(false);
  const [scorePreviewError, setScorePreviewError] = useState<string | null>(null);
  // Locally remembered replays; read after mount so SSR and hydration agree.
  const [recentReplays, setRecentReplays] = useState<RecentReplayEntry[]>([]);
  const recordedRecentReplayKeyRef = useRef<string | null>(null);

  // Player browse state
  const [playerScoreGroups, setPlayerScoreGroups] = useState<PlayerScoreGroups | null>(null);
  const [loadingScores, setLoadingScores] = useState(false);
  const [playerScoreLoadingByGroup, setPlayerScoreLoadingByGroup] = useState<PlayerScoreGroupLoading>(() => createPlayerScoreGroupLoading(false));
  const [playerLookupUserId, setPlayerLookupUserId] = useState<number | null>(null);
  const [loadedPlayerParam, setLoadedPlayerParam] = useState<string | null>(null);
  const loadingPlayerParamRef = useRef<string | null>(null);
  const playerScoreRequestRef = useRef(0);
  const playerIdsByParamRef = useRef<Map<string, number>>(new Map());

  // Browse mode
  const [browseMode, setBrowseMode] = useState<ReplayBrowseMode>(() => browseModeFromTab(tab));

  // Beatmap browse state
  const [beatmapQuery, setBeatmapQuery] = useState("");
  const [beatmapResults, setBeatmapResults] = useState<OsuBeatmapset[]>([]);
  const [beatmapSearchLoading, setBeatmapSearchLoading] = useState(false);
  const [selectedBeatmapset, setSelectedBeatmapset] = useState<OsuBeatmapset | null>(null);
  const [selectedDiffId, setSelectedDiffId] = useState<number | null>(null);
  const [rawBeatmapScores, setRawBeatmapScores] = useState<OsuScore[]>([]);
  const [partialBeatmapScores, setPartialBeatmapScores] = useState<OsuScore[]>([]);
  const [beatmapScoreLookupStatus, setBeatmapScoreLookupStatus] = useState<BeatmapScoreLookupStatus | null>(null);
  const [beatmapScorePage, setBeatmapScorePage] = useState(1);
  const [loadingBeatmapScores, setLoadingBeatmapScores] = useState(false);
  const beatmapTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const beatmapSearchRequestRef = useRef(0);
  const beatmapScoreRequestRef = useRef(0);
  const scorePreviewTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  const visibleRawBeatmapScores = useMemo(() => {
    const scores = loadingBeatmapScores && partialBeatmapScores.length > 0
      ? mergeScoresById(beatmapScorePage > 1 ? rawBeatmapScores : [], partialBeatmapScores)
      : rawBeatmapScores;
    return scores.filter((score) => !hiddenUserIds.has(score.user_id));
  }, [beatmapScorePage, hiddenUserIds, loadingBeatmapScores, partialBeatmapScores, rawBeatmapScores]);

  const beatmapScores = useMemo(
    () => visibleRawBeatmapScores.filter((s) => scoreHasReplay(s)),
    [visibleRawBeatmapScores],
  );
  const normalizedPlayerParam = normalizeReplayPlayerParam(playerParam);
  const playerSearchScoreId = parseReplayScoreInput(playerSearchQuery);
  // Replays for scores set moments ago are usually still being processed by
  // osu!; call that out instead of a generic slow-download message.
  const scoreInfoSetAtMs = Date.parse(scoreInfo?.ended_at ?? scoreInfo?.created_at ?? "");
  const scoreInfoJustSet = Number.isFinite(scoreInfoSetAtMs) && Date.now() - scoreInfoSetAtMs < 5 * 60_000;
  const replayLoadingCopy = getReplayLoadingCopy(replayLoadingStep, replayLoadingElapsedMs, replayBeatmapFileStatus, scoreInfoJustSet);

  // Star rating for the info bar, computed locally with the lazer diffcalc
  // port on the parsed (convert/keymod-applied) chart at the play's actual
  // rate. This matches in-game lazer for any rate, including custom
  // speed_change values the osu! API attributes endpoint ignores.
  const starMods = scoreInfo?.mods ?? uploadedReplayMods;
  const starRating = useMemo(() => {
    if (!beatmap || beatmap.notes.length === 0) return null;
    return calculateManiaStarRating(beatmap.notes, beatmap.keyCount, getScoreRate(starMods));
  }, [beatmap, starMods]);

  // "What if this was played on the other client?": the info bar's Client
  // stat can flip the judging ruleset, which re-simulates both the info bar
  // stats and the playback itself. Null means "judge as the actual client".
  const sourceIsLazer = useMemo(
    () => scoreUsesLazerScoring(scoreInfo, replay?.header?.gameVersion),
    [scoreInfo, replay],
  );
  const [clientJudgeAsLazer, setClientJudgeAsLazer] = useState<boolean | null>(null);
  useEffect(() => {
    setClientJudgeAsLazer(null);
  }, [replay]);
  const judgeAsLazer = clientJudgeAsLazer ?? sourceIsLazer;

  useEffect(() => {
    if (!loading || replayLoadingStartedAt <= 0) {
      setReplayLoadingElapsedMs(0);
      return;
    }

    const updateElapsed = () => setReplayLoadingElapsedMs(Date.now() - replayLoadingStartedAt);
    updateElapsed();
    const interval = window.setInterval(updateElapsed, 1000);
    return () => window.clearInterval(interval);
  }, [loading, replayLoadingStartedAt]);

  // The score already embeds the identity and avatar needed by the replay info
  // bar. Avoid a full osu! profile request solely to decorate it with a banner.
  // An import has no osu! score, but the backend knows whose it is.
  const importOwner = importId && loaderData.importScore?.companella?.importId === importId
    ? loaderData.importScore.user
    : null;
  const scoreUserId = scoreInfo?.user?.id ?? importOwner?.id;
  const scoreUserName = scoreInfo?.user?.username ?? importOwner?.username;
  const scoreUserAvatar = scoreInfo?.user?.avatar_url ?? importOwner?.avatar_url;
  const playerProfile = useMemo<ReplayPlayerProfile | null>(() => {
    if (!replay) return null;
    return {
      id: scoreUserId ?? null,
      username: scoreUserName || replay.header.playerName,
      avatarUrl: scoreUserAvatar,
      coverUrl: undefined,
    };
  }, [replay, scoreUserId, scoreUserName, scoreUserAvatar]);

  const loadReplay = useCallback(async (sid: number, initialScore: OsuScore | null | undefined, signal: AbortSignal) => {
    preloadReplayRenderer();
    const loadStartMs = performance.now();
    let scoreMs = 0;
    let replayFetchMs = 0;
    let beatmapFileMs = 0;
    let beatmapFileFinalStatus: ReplayBeatmapFileStatus = "unknown";
    setError(null);
    setReplayLoadingStep("score");
    setReplayBeatmapFileStatus("unknown");
    setReplayLoadingStartedAt(Date.now());
    setReplayLoadingElapsedMs(0);
    setLoading(true);
    setReplay(null);
    setBeatmap(null);
    setBeatmapFileContent(null);
    setScoreInfo(null);
    setUploadedReplayMods([]);
    setUploadedBeatmapsetId(undefined);
    setUploadedReplayShareUrl(null);
    setLoadedUploadId(null);

    try {
      // Fetch score first to get key count (beatmap.cs) for correct replay parsing
      const score = initialScore?.id === sid
        ? initialScore
        : await getScore({ data: { scoreId: sid, mode: "mania" } }).catch(() => null);
      if (signal.aborted) return;
      scoreMs = performance.now() - loadStartMs;
      if (score) {
        const availability = getReplayScoreAvailability(score);
        if (!availability.available) {
          throw new Error(i18n._(availability.message));
        }

        setScoreInfo(score);
        track("replay_view", {
          replay_score_id: String(sid),
          replay_beatmapset_id: score.beatmapset?.id,
          replay_beatmap_id: score.beatmap?.id,
          replay_title: score.beatmapset?.title,
          replay_artist: score.beatmapset?.artist,
          replay_difficulty: score.beatmap?.version,
          replay_creator: score.beatmapset?.creator,
          replay_player: score.user?.username,
          replay_cover_url: score.beatmapset?.covers?.list,
        });
      }

      setReplayLoadingStep("assets");
      // Fetch replay with the effective key count from score API, and beatmap file in parallel.
      // xK mods only apply to converted beatmaps, matching osu!lazer's ManiaKeyMod converter hook.
      const keyCount = score?.beatmap ? getEffectiveManiaKeyCount(score.beatmap, score.mods) ?? undefined : undefined;
      if (!score?.beatmap?.id) {
        setReplayBeatmapFileStatus("unavailable");
        beatmapFileFinalStatus = "unavailable";
      }
      const assetsStartMs = performance.now();
      const beatmapFilePromise: Promise<Awaited<ReturnType<typeof getBeatmapFile>> | null> = score?.beatmap?.id
        ? getBeatmapFile({ data: { beatmapId: score.beatmap.id, beatmapsetId: score.beatmapset?.id, checksum: score.beatmap.checksum } })
          .then((result) => {
            beatmapFileMs = performance.now() - assetsStartMs;
            beatmapFileFinalStatus = result.cacheStatus === "hit" ? "cached" : "fetched";
            if (!signal.aborted) setReplayBeatmapFileStatus(beatmapFileFinalStatus);
            return result;
          })
          .catch(() => {
            beatmapFileMs = performance.now() - assetsStartMs;
            beatmapFileFinalStatus = "unavailable";
            if (!signal.aborted) setReplayBeatmapFileStatus("unavailable");
            return null;
          })
        : Promise.resolve(null);
      const [parsed, bmResult] = await Promise.all([
        getReplayParsed({ data: { scoreId: sid, mode: "mania", keyCount } })
          .then((result) => {
            replayFetchMs = performance.now() - assetsStartMs;
            return result;
          }),
        beatmapFilePromise,
      ]);
      // Navigation can replace this load while its requests are in flight.
      // An abandoned load neither updates the next viewer nor reports a result.
      if (signal.aborted) return;

      // osu! can stop serving a score whose replay is still cached here (a
      // restricted or deleted play), which leaves no score to name the chart.
      // The .osr's own beatmap checksum still does, as for an uploaded replay.
      let fallbackMeta: Awaited<ReturnType<typeof lookupBeatmapByChecksum>> = null;
      let fallbackMods: OsuMod[] | null = null;
      let chartResult = bmResult;
      if (!score?.beatmap?.id && parsed.header.beatmapHash) {
        setReplayBeatmapFileStatus("unknown");
        fallbackMods = stableModBitmaskToMods(parsed.header.modsUsed ?? 0);
        fallbackMeta = await lookupBeatmapByChecksum({ data: { checksum: parsed.header.beatmapHash } }).catch(() => null);
        if (signal.aborted) return;
        if (fallbackMeta?.id) {
          chartResult = await getBeatmapFile({ data: {
            beatmapId: fallbackMeta.id,
            beatmapsetId: fallbackMeta.beatmapset_id ?? fallbackMeta.beatmapset?.id,
            checksum: parsed.header.beatmapHash,
          } }).catch(() => null);
          if (signal.aborted) return;
        }
        beatmapFileFinalStatus = chartResult ? (chartResult.cacheStatus === "hit" ? "cached" : "fetched") : "unavailable";
        setReplayBeatmapFileStatus(beatmapFileFinalStatus);
      }

      setReplayLoadingStep("viewer");
      // Converts re-run the lazer conversion from the .osu file, so the parsed
      // chart's key count is authoritative (keymods included).
      const parseKeyCount = score?.beatmap
        ? getManiaParseKeyCount(score.beatmap, score.mods) ?? undefined
        : fallbackMeta ? getManiaParseKeyCount(fallbackMeta, fallbackMods ?? []) ?? undefined : undefined;
      const parsedBeatmap = chartResult
        ? parseCachedManiaBeatmap(score?.beatmap?.id ?? fallbackMeta?.id ?? 0, chartResult.content, { keyCount: parseKeyCount })
        : null;
      setReplay({
        header: parsed.header,
        frames: unpackReplayFrames(parsed.framesPacked),
        lifeBarFrames: parsed.lifeBarFrames ?? [],
        keyCount: parsedBeatmap?.keyCount ?? keyCount ?? parsed.keyCount,
        stableScrollSpeedScale: parsed.stableScrollSpeedScale,
      });
      if (parsedBeatmap) {
        setBeatmap(parsedBeatmap);
        setBeatmapFileContent(chartResult?.content ?? null);
      }
      if (fallbackMods) setUploadedReplayMods(fallbackMods);
      const fallbackSetId = fallbackMeta ? fallbackMeta.beatmapset_id ?? fallbackMeta.beatmapset?.id : undefined;
      if (fallbackSetId) setUploadedBeatmapsetId(fallbackSetId);

      // Loads that cross the "Still loading" threshold report where the time
      // went, so slow-load complaints are diagnosable from the analytics feed
      // instead of guesswork (score lookup vs replay fetch vs chart fetch vs parsing).
      const totalMs = performance.now() - loadStartMs;
      track("replay_load_result", {
        $pathname: "/replay",
        replay_score_id: String(sid),
        duration_ms: Math.round(totalMs),
        success: parsedBeatmap != null,
      });
      if (totalMs >= 5_000) {
        track("replay_load_slow", {
          replay_score_id: String(sid),
          total_ms: Math.round(totalMs),
          score_ms: Math.round(scoreMs),
          replay_fetch_ms: Math.round(replayFetchMs),
          beatmap_file_ms: Math.round(beatmapFileMs),
          beatmap_file_status: beatmapFileFinalStatus,
          had_initial_score: initialScore?.id === sid,
        });
      }
    } catch (e) {
      if (signal.aborted) return;
      if (isReplayFileMissingError(e)) setError(i18n._(replayFileMissingMessage));
      else setError(e instanceof Error ? e.message : t`Failed to load replay`);
      track("replay_load_result", {
        $pathname: "/replay",
        replay_score_id: String(sid),
        duration_ms: Math.round(performance.now() - loadStartMs),
        success: false,
      });
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Side by side owns its own loading (and clears scoreId in validateSearch),
    // so it falls through to the reset branch below: no single-replay viewer
    // state lingers behind the comparison.
    if (scoreId) {
      playerScoreRequestRef.current += 1;
      setLoadingScores(false);
      setPlayerScoreLoadingByGroup(createPlayerScoreGroupLoading(false));
      const controller = new AbortController();
      void loadReplay(scoreId, loaderData.score, controller.signal);
      return () => controller.abort();
    }
    if (uploadId || importId) return;

    setLoading(false);
    setReplay(null);
    setBeatmap(null);
    setBeatmapFileContent(null);
    setScoreInfo(null);
    setUploadedReplayMods([]);
    setUploadedBeatmapsetId(undefined);
    setUploadedReplayShareUrl(null);
    setLoadedUploadId(null);
    setError(null);
    setPlayerSearchQuery("");
    setScorePreview(null);
    setScorePreviewLoading(false);
    setScorePreviewError(null);
    setPlayerScoreLoadingByGroup(createPlayerScoreGroupLoading(false));
  }, [scoreId, uploadId, importId, loadReplay, loaderData.score]);

  useEffect(() => {
    if (scoreId) return;
    setBrowseMode(browseModeFromTab(tab));
  }, [scoreId, tab]);

  useEffect(() => {
    setRecentReplays(readRecentReplays());
  }, []);

  // One entry per replay that actually reached the viewer, whether it came from
  // a score id or an uploaded .osr. Clearing the ref when the viewer unmounts
  // lets a re-watch move the same replay back to the front of the list.
  useEffect(() => {
    if (!replay) {
      recordedRecentReplayKeyRef.current = null;
      return;
    }
    const key = scoreId != null
      ? recentReplayScoreKey(scoreId)
      : loadedUploadId
        ? recentReplayUploadKey(loadedUploadId)
        : null;
    if (!key || recordedRecentReplayKeyRef.current === key) return;
    recordedRecentReplayKeyRef.current = key;

    const mods = getModDisplayList(scoreInfo?.mods ?? uploadedReplayMods)
      .map((mod) => (mod.rate == null ? { acronym: mod.acronym } : { acronym: mod.acronym, rate: mod.rate }));
    setRecentReplays(recordRecentReplay({
      ...(scoreId != null ? { scoreId } : { uploadId: loadedUploadId ?? undefined }),
      beatmapsetId: scoreInfo?.beatmapset?.id ?? uploadedBeatmapsetId ?? beatmapsetId,
      title: scoreInfo?.beatmapset?.title ?? beatmap?.title ?? t`Unknown beatmap`,
      artist: scoreInfo?.beatmapset?.artist ?? beatmap?.artist,
      version: scoreInfo?.beatmap?.version ?? beatmap?.version,
      keyCount: replay.keyCount,
      playerName: scoreInfo?.user?.username ?? replay.header.playerName,
      playerId: scoreInfo?.user?.id,
      coverUrl: scoreInfo?.beatmapset?.covers?.list,
      grade: scoreInfo ? getDisplayedRank(scoreInfo) : undefined,
      accuracy: scoreInfo ? getDisplayedAccuracy(scoreInfo) : undefined,
      pp: scoreInfo?.pp ?? undefined,
      mods,
      viewedAt: Date.now(),
    }));
  }, [replay, scoreId, loadedUploadId, scoreInfo, beatmap, beatmapsetId, uploadedBeatmapsetId, uploadedReplayMods]);

  const handleOpenRecentReplay = useCallback((entry: RecentReplayEntry) => {
    if (entry.scoreId != null) {
      navigate({ to: "/replay", search: { scoreId: entry.scoreId, beatmapsetId: entry.beatmapsetId } });
      return;
    }
    if (!entry.uploadId) return;
    // The upload was dismissed earlier in this session only to leave the
    // viewer; reopening it from the list is a fresh request.
    dismissedUploadIdRef.current = null;
    navigate({ to: "/replay", search: { uploadId: entry.uploadId } });
  }, [navigate]);

  // Debounced beatmap search
  useEffect(() => {
    const normalizedQuery = beatmapQuery.trim().replace(/\s+/g, " ");
    if (browseMode !== "beatmap" || normalizedQuery.length < 2) {
      beatmapSearchRequestRef.current += 1;
      clearTimeout(beatmapTimerRef.current);
      setBeatmapResults([]);
      setBeatmapSearchLoading(false);
      return;
    }
    const requestId = beatmapSearchRequestRef.current + 1;
    beatmapSearchRequestRef.current = requestId;
    setBeatmapSearchLoading(true);
    clearTimeout(beatmapTimerRef.current);
    beatmapTimerRef.current = setTimeout(async () => {
      try {
        const res = await searchBeatmaps({ data: { query: normalizedQuery, sort: "relevance_desc" } });
        if (beatmapSearchRequestRef.current !== requestId) return;
        setBeatmapResults(filterBeatmapSearchResults(res.beatmapsets, normalizedQuery).slice(0, 12));
      } catch {
        if (beatmapSearchRequestRef.current !== requestId) return;
        setBeatmapResults([]);
      } finally {
        if (beatmapSearchRequestRef.current === requestId) setBeatmapSearchLoading(false);
      }
    }, 350);
    return () => clearTimeout(beatmapTimerRef.current);
  }, [beatmapQuery, browseMode]);

  const handlePlayerSearch = async (q: string) => {
    if (parseReplayScoreInput(q)) return [];
    // Stored players first, so typing a name costs no osu! API call.
    return searchPlayers(q);
  };

  const loadPlayerScores = useCallback(async (
    userId: number,
    options: { profileKey?: string; cachedSnapshot?: LivePlayerProfileSnapshot | null } = {},
  ) => {
    const requestId = playerScoreRequestRef.current + 1;
    playerScoreRequestRef.current = requestId;
    const isCurrentRequest = () => playerScoreRequestRef.current === requestId;
    let rawGroups = createEmptyPlayerScoreGroups();
    let visibleGroups = createEmptyPlayerScoreGroups();
    let initialResolved = false;
    let initialTimeout: number | null = null;
    let resolveInitial: () => void = () => {};

    const finishInitial = () => {
      if (initialResolved) return;
      initialResolved = true;
      if (initialTimeout) window.clearTimeout(initialTimeout);
      if (isCurrentRequest()) setLoadingScores(false);
      resolveInitial();
    };

    const setScoreGroupLoading = (key: keyof PlayerScoreGroups, isLoading: boolean) => {
      if (!isCurrentRequest()) return;
      setPlayerScoreLoadingByGroup((current) => ({ ...current, [key]: isLoading }));
    };

    const applyGroups = () => {
      if (!isCurrentRequest()) return;
      visibleGroups = buildPlayerScoreGroups(rawGroups);
      setPlayerScoreGroups(visibleGroups);
      if (hasAnyPlayerScore(visibleGroups)) finishInitial();
    };

    const runScoreTask = (
      key: keyof PlayerScoreGroups,
      promise: Promise<OsuScore[]>,
      options: { initialTimeoutMs?: number } = {},
    ): Promise<void> => {
      const updatePromise = promise
        .then((scores) => {
          rawGroups = { ...rawGroups, [key]: scores };
          applyGroups();
        })
        .catch(() => {})
        .finally(() => setScoreGroupLoading(key, false));

      if (!options.initialTimeoutMs) return updatePromise;
      return Promise.race([
        updatePromise,
        new Promise<void>((resolve) => {
          window.setTimeout(resolve, options.initialTimeoutMs);
        }),
      ]);
    };

    const fetchRecentScores = async (): Promise<OsuScore[]> => {
      if (isLiveBackendConfigured()) {
        try {
          const section = await withTimeout(
            fetchLivePlayerRecentScoresDirect(userId),
            REPLAY_PLAYER_LIVE_CACHE_TIMEOUT_MS,
            "Timed out loading cached recent scores",
          );
          return Array.isArray(section.payload) ? section.payload.slice(0, REPLAY_PLAYER_RECENT_LIMIT) : [];
        } catch {
          // Fall back to the existing osu! score-list cache below.
        }
      }
      return getUserScoresRecent({ data: { userId, limit: REPLAY_PLAYER_RECENT_LIMIT, include_fails: true } }).catch(() => [] as OsuScore[]);
    };

    const profileKey = options.profileKey?.trim() || String(userId);
    const snapshotPromise = options.cachedSnapshot !== undefined
      ? Promise.resolve(options.cachedSnapshot)
      : fetchReplayCachedProfileSnapshot(profileKey);
    const bestPromise = snapshotPromise.then(async (snapshot) => {
      const snapshotBest = getSnapshotBestScores(snapshot);
      if (snapshotBest.length > 0) return snapshotBest;
      return getUserScoresBest({ data: { userId, limit: REPLAY_PLAYER_BEST_FALLBACK_LIMIT } }).catch(() => [] as OsuScore[]);
    });

    setLoadingScores(true);
    setPlayerScoreLoadingByGroup(createPlayerScoreGroupLoading(true));
    setPlayerScoreGroups(createEmptyPlayerScoreGroups());

    const initialReady = new Promise<void>((resolve) => {
      resolveInitial = resolve;
      initialTimeout = window.setTimeout(() => {
        if (hasAnyPlayerScore(visibleGroups)) finishInitial();
      }, REPLAY_PLAYER_INITIAL_SCORE_TARGET_MS);
    });

    const primaryTasks = [
      runScoreTask("best", bestPromise, { initialTimeoutMs: REPLAY_PLAYER_INITIAL_SCORE_TARGET_MS }),
      runScoreTask("recent", fetchRecentScores(), { initialTimeoutMs: REPLAY_PLAYER_INITIAL_SCORE_TARGET_MS }),
      runScoreTask("pinned", getUserScoresPinned({ data: { userId, limit: REPLAY_PLAYER_PINNED_LIMIT } }).catch(() => [] as OsuScore[]), {
        initialTimeoutMs: REPLAY_PLAYER_INITIAL_SCORE_TARGET_MS,
      }),
    ];

    void Promise.allSettled(primaryTasks).then(() => {
      if (!isCurrentRequest()) return;
      finishInitial();
      void runScoreTask("firsts", getUserScoresFirsts({ data: { userId, limit: REPLAY_PLAYER_FIRSTS_LIMIT } }).catch(() => [] as OsuScore[]));
    });

    await initialReady;
  }, []);

  const handleSelectPlayer = async (user: { id: number; username: string }) => {
    const normalizedUsername = normalizeReplayPlayerParam(user.username);
    if (normalizedUsername) playerIdsByParamRef.current.set(normalizedUsername, user.id);
    playerScoreRequestRef.current += 1;
    navigate({ to: "/replay", search: { player: user.username } });
    setPlayerScoreGroups(createEmptyPlayerScoreGroups());
    setPlayerScoreLoadingByGroup(createPlayerScoreGroupLoading(true));
    setLoadingScores(true);
    setPlayerLookupUserId(user.id);
    setLoadedPlayerParam(null);
  };

  const handlePlayerSearchSubmit = (query: string) => {
    const parsedScoreId = parseReplayScoreInput(query);
    if (!parsedScoreId) return;
    navigate({ to: "/replay", search: { scoreId: parsedScoreId } });
  };

  const handleOpenScorePreview = () => {
    const parsedScoreId = parseReplayScoreInput(playerSearchQuery);
    if (!parsedScoreId) return;
    navigate({ to: "/replay", search: { scoreId: parsedScoreId } });
  };

  // Local .osz assets are blob object URLs; revoke the previous batch whenever
  // they are replaced or cleared.
  const applyLocalBeatmapAssets = useCallback((assets: LocalBeatmapAssets) => {
    for (const url of localBeatmapAssetUrlsRef.current) URL.revokeObjectURL(url);
    localBeatmapAssetUrlsRef.current = assets.remote
      ? []
      : [assets.audioUrl, assets.backgroundUrl].filter((url): url is string => !!url);
    setLocalBeatmapAssets(assets);
  }, []);

  useEffect(() => () => {
    for (const url of localBeatmapAssetUrlsRef.current) URL.revokeObjectURL(url);
    localBeatmapAssetUrlsRef.current = [];
  }, []);

  // Finish loading the viewer once the map's .osu is in hand, whatever supplied
  // it (osu!, the community store, or a file the user just dropped). beatmapMeta
  // is null for maps osu! doesn't know, where the key count comes from the keymod
  // alone. The score lookup runs in parallel with the beatmap fetch, so callers
  // pass the already-started promise in.
  const finishBeatmapLoad = useCallback(async (params: {
    content: string;
    beatmapMeta: BeatmapChecksumLookupResult | null;
    uploaded: UploadedReplayParseResult;
    scorePromise: Promise<Awaited<ReturnType<typeof getScore>> | null>;
    localAssets?: LocalBeatmapAssets;
  }) => {
    const { content, beatmapMeta, uploaded, scorePromise, localAssets } = params;
    // The .osr's embedded score id can resolve to an unrelated play (its id
    // namespace overlaps the unified one), so a fetched score only counts
    // when it is verifiably this replay's map. Otherwise the upload renders
    // from its own header, judged as a stable play.
    const fetchedScore = await scorePromise;
    const uploadedScore = scoreMatchesUploadedReplay(fetchedScore, uploaded.replay.header.beatmapHash, beatmapMeta?.id)
      ? fetchedScore
      : null;
    const mods = uploadedScore?.mods ?? uploaded.mods;
    // Prefer the score's beatmap object (mania endpoints mark converts); the
    // checksum lookup reports the map's original mode instead. Without osu!
    // metadata the chart's own CS (plus any xK keymod) decides.
    const keyCount = beatmapMeta
      ? getManiaParseKeyCount(uploadedScore?.beatmap ?? beatmapMeta, mods) ?? undefined
      : getManiaKeyModCount(mods) ?? undefined;
    const parsedBeatmap = parseCachedManiaBeatmap(beatmapMeta?.id ?? 0, content, { keyCount });
    const beatmapsetId = beatmapMeta ? beatmapMeta.beatmapset_id ?? beatmapMeta.beatmapset?.id : undefined;
    applyLocalBeatmapAssets(localAssets ?? EMPTY_LOCAL_BEATMAP_ASSETS);
    setReplay({ ...uploaded.replay, keyCount: parsedBeatmap.keyCount });
    setBeatmap(parsedBeatmap);
    setBeatmapFileContent(content);
    setScoreInfo(uploadedScore);
    setUploadedReplayMods(mods);
    setUploadedBeatmapsetId(beatmapsetId);
    setPendingBeatmapUpload(null);
    return { uploadedScore, mods, beatmapsetId };
  }, [applyLocalBeatmapAssets]);

  // The server already parsed the replay and took the chart as far as it
  // could (osu!'s copy, or a contributed one when osu!'s is missing or is
  // another revision), so opening is a decision, not a fetch: which copy to
  // load, or that the viewer has to be asked for the map.
  const openUploadedReplay = useCallback(async (
    uploaded: UploadedReplayParseResult,
    resolved: UploadedReplayBeatmapResolution,
    options: UploadedReplayOpenOptions,
  ) => {
    const checksum = uploaded.replay.header.beatmapHash;
    if (!checksum) {
      throw new Error(t`This replay does not include a beatmap checksum.`);
    }

    const fallbackScoreId = extractReplayScoreIdFromFilename(options.filename);
    const scoreId = uploaded.scoreId ?? fallbackScoreId;
    const scorePromise = scoreId
      ? getScore({ data: { scoreId, mode: "mania" } }).catch(() => null)
      : Promise.resolve(null);

    // The replay itself is fine; only the chart is missing. Park it and ask the
    // user for the map instead of surfacing a raw fetch error.
    const enterPendingBeatmapUpload = (reason: PendingBeatmapUpload["reason"], beatmapMeta: BeatmapChecksumLookupResult | null) => {
      setPendingBeatmapUpload({ checksum, reason, beatmapMeta, uploaded, scoreId, options });
      setLocalBeatmapError(null);
      setUploadedReplayShareUrl(options.shareUrl);
      setLoadedUploadId(options.uploadId);
      track("replay_upload_beatmap_missing", {
        replay_upload_id: options.uploadId,
        replay_beatmap_checksum: checksum,
        replay_missing_reason: reason,
        replay_player: uploaded.replay.header.playerName,
      });
    };

    // Someone who had this map may have already contributed it; use their copy
    // instead of asking again. Returns true once it has loaded the viewer.
    const tryCommunityBeatmap = async (beatmapMeta: BeatmapChecksumLookupResult | null): Promise<boolean> => {
      const community = resolved.community;
      if (!community?.content) return false;
      setReplayBeatmapFileStatus("fetched");
      // The song and background a contributor dropped with the .osz, when
      // they exist; for a map osu! knows the viewer's own set-id lookups win.
      // A bare .osu contribution borrows them from the indexed map it is a
      // note-for-note copy of, when the server found one.
      const standIn = community.standIn;
      const communityAssets: LocalBeatmapAssets = {
        audioUrl: community.assets.audio
          ? getCommunityBeatmapAssetUrl(checksum, "audio")
          : standIn ? getBeatmapAudioUrl(standIn.beatmapsetId, standIn.audioFilename) : null,
        backgroundUrl: community.assets.background
          ? getCommunityBeatmapAssetUrl(checksum, "background")
          : standIn?.backgroundFilename
            ? `/api/background?beatmapsetId=${encodeURIComponent(String(standIn.beatmapsetId))}&filename=${encodeURIComponent(standIn.backgroundFilename)}`
            : null,
        remote: true,
      };
      const { beatmapsetId } = await finishBeatmapLoad({
        content: community.content,
        beatmapMeta,
        uploaded,
        scorePromise,
        localAssets: communityAssets.audioUrl || communityAssets.backgroundUrl ? communityAssets : undefined,
      });
      setUploadedReplayShareUrl(options.shareUrl);
      setLoadedUploadId(options.uploadId);
      track("replay_upload_community_beatmap", {
        replay_upload_id: options.uploadId,
        replay_beatmap_checksum: checksum,
        replay_beatmap_id: beatmapMeta?.id ?? null,
        replay_beatmapset_id: beatmapsetId ?? null,
        replay_stand_in_beatmap_id: standIn?.beatmapId ?? null,
        replay_player: uploaded.replay.header.playerName,
      });
      return true;
    };

    const beatmapMeta = resolved.meta;
    if (!beatmapMeta) {
      if (await tryCommunityBeatmap(null)) return;
      enterPendingBeatmapUpload("unlisted", null);
      return;
    }

    const bmResult = resolved.file;
    if (!bmResult) {
      if (await tryCommunityBeatmap(beatmapMeta)) return;
      setReplayBeatmapFileStatus("unavailable");
      enterPendingBeatmapUpload("file-unavailable", beatmapMeta);
      return;
    }
    // Wrong revision (a stale cache the backend couldn't refresh yet): a
    // contributed community copy is keyed by this exact checksum, so it is
    // strictly better when it exists. Otherwise the fetched file is still
    // this map, just not this revision - watchable, judged approximately.
    if (bmResult.checksumMatched === false && await tryCommunityBeatmap(beatmapMeta)) return;
    setReplayBeatmapFileStatus(bmResult.cacheStatus === "hit" ? "cached" : "fetched");

    const { beatmapsetId: loadedBeatmapsetId } = await finishBeatmapLoad({
      content: bmResult.content,
      beatmapMeta,
      uploaded,
      scorePromise,
    });
    setUploadedReplayShareUrl(options.shareUrl);
    setLoadedUploadId(options.uploadId);
    track(options.source === "owner" ? "replay_upload_view" : "replay_upload_shared_view", {
      replay_upload_id: options.uploadId,
      replay_score_id: scoreId ? String(scoreId) : null,
      replay_beatmap_id: beatmapMeta.id,
      replay_beatmapset_id: loadedBeatmapsetId,
      replay_player: uploaded.replay.header.playerName,
    });
  }, [finishBeatmapLoad]);

  // Second half of the missing-beatmap flow: the user supplied an .osz/.osu,
  // match it against the replay's checksum and finish loading the viewer.
  const handleLocalBeatmapFile = useCallback(async (file: File) => {
    const pending = pendingBeatmapUpload;
    if (!pending || localBeatmapLoading) return;
    setLocalBeatmapLoading(true);
    setLocalBeatmapError(null);
    try {
      const match = await matchLocalBeatmapFile(file, pending.checksum);
      // The file matched the replay's checksum, so hand the .osu to the community
      // store and spare the next viewer the same prompt. Best-effort: never block
      // the local playback the user is waiting on.
      // The song and background follow the .osu once it is in, so the next
      // viewer's copy plays and looks like the contributor's own.
      void submitCommunityBeatmap({ data: { checksum: pending.checksum, content: match.content } })
        .then((result) => (result.stored ? uploadCommunityBeatmapAssets(pending.checksum, match) : []))
        .catch(() => {});
      const scorePromise = pending.scoreId
        ? getScore({ data: { scoreId: pending.scoreId, mode: "mania" } }).catch(() => null)
        : Promise.resolve(null);
      await finishBeatmapLoad({
        content: match.content,
        beatmapMeta: pending.beatmapMeta,
        uploaded: pending.uploaded,
        scorePromise,
        localAssets: {
          audioUrl: match.audioBlob ? URL.createObjectURL(match.audioBlob) : null,
          backgroundUrl: match.backgroundBlob ? URL.createObjectURL(match.backgroundBlob) : null,
          remote: false,
        },
      });
      track("replay_upload_local_beatmap", {
        replay_upload_id: pending.options.uploadId,
        replay_missing_reason: pending.reason,
        replay_local_beatmap_file: file.name,
        replay_player: pending.uploaded.replay.header.playerName,
      });
    } catch (e) {
      setLocalBeatmapError(e instanceof Error ? e.message : t`Couldn't read that beatmap file.`);
    } finally {
      setLocalBeatmapLoading(false);
    }
  }, [finishBeatmapLoad, localBeatmapLoading, pendingBeatmapUpload]);

  const handleCancelPendingBeatmapUpload = useCallback(() => {
    dismissedUploadIdRef.current = pendingBeatmapUpload?.options.uploadId ?? uploadId ?? null;
    setPendingBeatmapUpload(null);
    setLocalBeatmapError(null);
    setUploadedReplayShareUrl(null);
    setLoadedUploadId(null);
    setBrowseMode("upload");
    navigate({ to: "/replay", search: { tab: "upload" }, replace: true });
  }, [navigate, pendingBeatmapUpload, uploadId]);

  const loadSharedUploadedReplay = useCallback(async (id: string) => {
    preloadReplayRenderer();
    setError(null);
    setReplayLoadingStep("shared-upload");
    setReplayBeatmapFileStatus("unknown");
    setReplayLoadingStartedAt(Date.now());
    setReplayLoadingElapsedMs(0);
    setLoading(true);
    setReplay(null);
    setBeatmap(null);
    setBeatmapFileContent(null);
    setScoreInfo(null);
    setUploadedReplayMods([]);
    setUploadedBeatmapsetId(undefined);
    setUploadedReplayShareUrl(null);
    setPendingBeatmapUpload(null);
    setLocalBeatmapError(null);
    applyLocalBeatmapAssets(EMPTY_LOCAL_BEATMAP_ASSETS);

    try {
      // One round trip: the packed replay and its chart together, the same
      // way an ingested replay loads.
      const data = await getUploadedReplayOpenData({ data: { uploadId: id } });
      if (!data) throw new Error(t`Replay upload not found`);
      const shareUrl = new URL(`/replay?uploadId=${encodeURIComponent(id)}`, window.location.origin).toString();
      await openUploadedReplay(unpackUploadedReplay(data.replay), data.beatmap, { uploadId: id, shareUrl, source: "shared", filename: data.filename });
    } catch (e) {
      setReplay(null);
      setBeatmap(null);
      setBeatmapFileContent(null);
      setScoreInfo(null);
      setUploadedReplayMods([]);
      setUploadedBeatmapsetId(undefined);
      setUploadedReplayShareUrl(null);
      setLoadedUploadId(null);
      setError(e instanceof Error ? e.message : t`Failed to load shared replay`);
    } finally {
      setLoading(false);
    }
  }, [applyLocalBeatmapAssets, openUploadedReplay]);

  const handleUploadReplay = async (file: File) => {
    preloadReplayRenderer();
    setError(null);
    if (!file.name.toLowerCase().endsWith(".osr")) {
      setError(t`Please choose an .osr replay file.`);
      return;
    }
    if (file.size > MAX_UPLOAD_REPLAY_BYTES) {
      setError(t`That replay file is too large to open in the browser.`);
      return;
    }

    setReplayLoadingStep("upload");
    setReplayBeatmapFileStatus("unknown");
    setReplayLoadingStartedAt(Date.now());
    setReplayLoadingElapsedMs(0);
    setLoading(true);
    setReplay(null);
    setBeatmap(null);
    setBeatmapFileContent(null);
    setScoreInfo(null);
    setUploadedReplayMods([]);
    setUploadedBeatmapsetId(undefined);
    setUploadedReplayShareUrl(null);
    setLoadedUploadId(null);
    setPendingBeatmapUpload(null);
    setLocalBeatmapError(null);
    applyLocalBeatmapAssets(EMPTY_LOCAL_BEATMAP_ASSETS);

    try {
      // The POST validates by parsing the file, so its response carries the
      // parsed replay and the resolved chart: the viewer opens straight off
      // it, with no decode in the browser and no further lookups.
      const saved = await postUploadedReplay(await file.arrayBuffer(), file.name);
      if (saved.ownerUserId != null) {
        setUploadedReplayOwner({ uploadId: saved.id, userId: saved.ownerUserId });
      }
      let uploaded: UploadedReplayParseResult;
      let resolved: UploadedReplayBeatmapResolution | null | undefined = saved.beatmap;
      if (saved.replay) {
        uploaded = unpackUploadedReplay(saved.replay);
      } else {
        // An older server build answered without the parse; read it back the
        // way a share link does.
        const data = await getUploadedReplayOpenData({ data: { uploadId: saved.id } });
        if (!data) throw new Error(t`Failed to load uploaded replay`);
        uploaded = unpackUploadedReplay(data.replay);
        resolved = data.beatmap;
      }
      if (!resolved) {
        // osu! could not be reached while the file was being stored; the
        // upload itself is done, only the chart is retried.
        resolved = await getUploadedReplayBeatmapResolution({ data: { checksum: uploaded.replay.header.beatmapHash ?? "" } });
      }
      await openUploadedReplay(uploaded, resolved, { uploadId: saved.id, shareUrl: saved.url, source: "owner", filename: saved.filename ?? file.name });
      navigate({ to: "/replay", search: { uploadId: saved.id }, replace: true });
    } catch (e) {
      setReplay(null);
      setBeatmap(null);
      setBeatmapFileContent(null);
      setScoreInfo(null);
      setUploadedReplayMods([]);
      setUploadedBeatmapsetId(undefined);
      setUploadedReplayShareUrl(null);
      setLoadedUploadId(null);
      setError(e instanceof Error ? e.message : t`Failed to load uploaded replay`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!uploadId) {
      // The dismissal only needs to survive until ?uploadId leaves the URL;
      // clearing it here lets the same share link load again later.
      dismissedUploadIdRef.current = null;
      return;
    }
    if (scoreId) return;
    if (dismissedUploadIdRef.current === uploadId) return;
    if (loadedUploadId === uploadId && (replay || pendingBeatmapUpload)) return;
    void loadSharedUploadedReplay(uploadId);
  }, [loadedUploadId, loadSharedUploadedReplay, pendingBeatmapUpload, replay, scoreId, uploadId]);

  // A public Companella import opens like a local .osr: parsed in the
  // browser and charted by its checksum, never through the upload store. Its
  // link is its own ?importId= URL.
  const loadImportedReplay = useCallback(async (id: string, signal: AbortSignal) => {
    preloadReplayRenderer();
    setError(null);
    setReplayLoadingStep("shared-upload");
    setReplayBeatmapFileStatus("unknown");
    setReplayLoadingStartedAt(Date.now());
    setReplayLoadingElapsedMs(0);
    setLoading(true);
    setReplay(null);
    setBeatmap(null);
    setBeatmapFileContent(null);
    setScoreInfo(null);
    setUploadedReplayMods([]);
    setUploadedBeatmapsetId(undefined);
    setUploadedReplayShareUrl(null);
    setLoadedUploadId(null);
    setPendingBeatmapUpload(null);
    setLocalBeatmapError(null);
    applyLocalBeatmapAssets(EMPTY_LOCAL_BEATMAP_ASSETS);

    try {
      const uploaded = await fetchRestrictedPpReplay(id, signal);
      if (signal.aborted) return;
      if (!uploaded) throw new Error(t`Replay not found`);
      const checksum = uploaded.replay.header.beatmapHash;
      if (!checksum) throw new Error(t`This replay does not include a beatmap checksum.`);
      const resolved = await getUploadedReplayBeatmapResolution({ data: { checksum } });
      if (signal.aborted) return;
      const content = pickRestrictedPpReplayChart(resolved);
      if (!content) throw new Error(t`Failed to load replay`);
      // No osu! score stands behind an import, so the viewer reads the play
      // from the replay's own header.
      await finishBeatmapLoad({ content, beatmapMeta: resolved.meta, uploaded, scorePromise: Promise.resolve(null) });
      setUploadedReplayShareUrl(new URL(`/replay?importId=${encodeURIComponent(id)}`, window.location.origin).toString());
    } catch (e) {
      if (signal.aborted) return;
      setReplay(null);
      setBeatmap(null);
      setBeatmapFileContent(null);
      setScoreInfo(null);
      setUploadedReplayMods([]);
      setUploadedBeatmapsetId(undefined);
      setUploadedReplayShareUrl(null);
      setError(e instanceof Error ? e.message : t`Failed to load replay`);
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [applyLocalBeatmapAssets, finishBeatmapLoad]);

  useEffect(() => {
    if (!importId) return;
    const controller = new AbortController();
    void loadImportedReplay(importId, controller.signal);
    return () => controller.abort();
  }, [importId, loadImportedReplay]);

  // Start this from the URL while the replay bytes and beatmap are still
  // loading. Uploader attribution is public on upload cards, and resolving it
  // early usually lets ReplayViewer hold its first paint for the uploader's
  // skin just like it does for an ordinary osu! score.
  const requestedUploadId = uploadId ?? loadedUploadId;
  useEffect(() => {
    if (!requestedUploadId) {
      setCanDeleteLoadedUpload(false);
      setUploadedReplayOwner(null);
      return;
    }
    let cancelled = false;
    fetchUploadedReplayPermissions({ data: { id: requestedUploadId } })
      .then((permissions) => {
        if (cancelled) return;
        setCanDeleteLoadedUpload(permissions.canDelete);
        setUploadedReplayOwner((current) => permissions.ownerUserId != null
          ? { uploadId: requestedUploadId, userId: permissions.ownerUserId }
          // A just-finished POST already gave us this trusted identity. Keep it
          // if the best-effort owner-index write is briefly unavailable.
          : current?.uploadId === requestedUploadId ? current : null);
      })
      .catch(() => {
        if (cancelled) return;
        setCanDeleteLoadedUpload(false);
        setUploadedReplayOwner((current) => current?.uploadId === requestedUploadId ? current : null);
      });
    return () => {
      cancelled = true;
    };
  }, [requestedUploadId]);

  const handleDeleteLoadedUpload = useCallback(async () => {
    if (!loadedUploadId || deletingUpload) return;
    if (!window.confirm(t`Delete this upload? Its share link stops working and the file is gone for good.`)) return;
    setDeletingUpload(true);
    try {
      const result = await deleteUploadedReplay({ data: { id: loadedUploadId } });
      if (!result.ok) {
        setError(result.error === "not_found"
          ? t`That upload is already gone.`
          : t`Couldn't delete that upload; try again.`);
        return;
      }
      // Nothing is left to watch, so land on the uploads page, where the list
      // is one row shorter.
      dismissedUploadIdRef.current = loadedUploadId;
      setCanDeleteLoadedUpload(false);
      setReplay(null);
      setBeatmap(null);
      setBeatmapFileContent(null);
      setScoreInfo(null);
      setUploadedReplayMods([]);
      setUploadedBeatmapsetId(undefined);
      setUploadedReplayShareUrl(null);
      setLoadedUploadId(null);
      setPendingBeatmapUpload(null);
      applyLocalBeatmapAssets(EMPTY_LOCAL_BEATMAP_ASSETS);
      navigate({ to: "/replay/uploads", replace: true });
    } catch {
      setError(t`Couldn't delete that upload; try again.`);
    } finally {
      setDeletingUpload(false);
    }
  }, [applyLocalBeatmapAssets, deletingUpload, loadedUploadId, navigate]);

  useEffect(() => {
    clearTimeout(scorePreviewTimerRef.current);

    if (!playerSearchScoreId || scoreId || browseMode !== "player") {
      setScorePreview(null);
      setScorePreviewLoading(false);
      setScorePreviewError(null);
      return;
    }

    setScorePreview(null);
    setScorePreviewError(null);
    setScorePreviewLoading(true);

    let cancelled = false;
    scorePreviewTimerRef.current = setTimeout(async () => {
      try {
        const score = await getScore({ data: { scoreId: playerSearchScoreId, mode: "mania" } });
        if (cancelled) return;
        setScorePreview(score);
        setScorePreviewError(null);
      } catch {
        if (cancelled) return;
        setScorePreview(null);
        setScorePreviewError(t`Couldn't find score details`);
      } finally {
        if (!cancelled) setScorePreviewLoading(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(scorePreviewTimerRef.current);
    };
  }, [browseMode, playerSearchScoreId, scoreId]);

  // Fetch country rankings to power the player suggestions grid (cached in store).
  useEffect(() => {
    if (browseMode !== "player" || selectedIsGlobal) return;
    const stale = !cachedRankings || isCacheStale(rankingsFetchedAt, CLIENT_CACHE_TTL.rankings);
    if (!stale) return;
    let cancelled = false;
    getRankings({ data: { type: "performance", page: 1, country: selectedCountry } })
      .then((data) => {
        if (cancelled) return;
        setRankings(selectedCountry, data);
      })
      .catch(() => { /* suggestions are non-critical */ });
    return () => { cancelled = true; };
  }, [browseMode, cachedRankings, rankingsFetchedAt, selectedCountry, setRankings, selectedIsGlobal]);

  // Global: suggestions come from the combined top-players board instead.
  useEffect(() => {
    if (browseMode !== "player" || !selectedIsGlobal || !isLiveBackendConfigured()) return;
    const cached = readGlobalTopPlayersCache();
    const fresh = cached && !isCacheStale(cached.fetchedAt, CLIENT_CACHE_TTL.rankings);
    if (cached) setGlobalSuggestions(cached.data);
    if (fresh) return;

    let cancelled = false;
    fetchLiveGlobalRankings(48)
      .then((snapshot) => {
        writeGlobalTopPlayersCache(snapshot.ranking);
        if (!cancelled) setGlobalSuggestions(snapshot.ranking);
      })
      .catch(() => { if (!cancelled) setGlobalSuggestions((prev) => prev ?? []); });
    return () => { cancelled = true; };
  }, [browseMode, selectedIsGlobal]);

  const suggestionPlayers = useMemo(
    () => {
      if (selectedIsGlobal) {
        // Global: the top 24 tracked players worldwide (by pp).
        return (globalSuggestions ?? [])
          .filter((entry) => !hiddenUserIds.has(entry.user.id))
          .slice(0, 24)
          .map((entry) => ({
            id: entry.user.id,
            username: entry.user.username,
            avatar_url: entry.user.avatar_url,
            cover_url: entry.user.cover_url || undefined,
            global_rank: entry.global_rank ?? undefined,
          }));
      }
      return (cachedRankings?.ranking ?? [])
        .filter((entry) => entry.user.is_active !== false)
        .filter((entry) => !hiddenUserIds.has(entry.user.id))
        .slice(0, 24)
        .map((entry) => ({
          id: entry.user.id,
          username: entry.user.username,
          avatar_url: entry.user.avatar_url,
          cover_url: entry.user.cover_url,
          global_rank: entry.global_rank,
        }));
    },
    [cachedRankings, hiddenUserIds, selectedIsGlobal, globalSuggestions],
  );

  // Auto-load player scores when arriving via URL with ?player=
  useEffect(() => {
    if (scoreId) return;
    if (!normalizedPlayerParam) {
      playerScoreRequestRef.current += 1;
      setPlayerScoreGroups(null);
      setPlayerLookupUserId(null);
      setLoadingScores(false);
      setPlayerScoreLoadingByGroup(createPlayerScoreGroupLoading(false));
      setLoadedPlayerParam(null);
      loadingPlayerParamRef.current = null;
      return;
    }
    if (!shouldStartReplayPlayerLoad({
      normalizedPlayerParam,
      loadedPlayerParam,
      loadingPlayerParam: loadingPlayerParamRef.current,
      hasScoreId: Boolean(scoreId),
    })) return;

    playerScoreRequestRef.current += 1;
    setPlayerScoreGroups(createEmptyPlayerScoreGroups());
    setPlayerScoreLoadingByGroup(createPlayerScoreGroupLoading(true));
    setLoadedPlayerParam(null);
    loadingPlayerParamRef.current = normalizedPlayerParam;
    let cancelled = false;
    (async () => {
      try {
        const loadResolvedUser = async (userId: number, cachedSnapshot?: LivePlayerProfileSnapshot | null) => {
          if (cancelled) return;
          setPlayerLookupUserId(userId);
          await loadPlayerScores(userId, {
            profileKey: cachedSnapshot ? playerParam! : String(userId),
            cachedSnapshot,
          });
          if (!cancelled) setLoadedPlayerParam(normalizedPlayerParam);
        };

        const knownUserId = playerIdsByParamRef.current.get(normalizedPlayerParam);
        if (knownUserId) {
          await loadResolvedUser(knownUserId);
          return;
        }

        const cachedSnapshot = await fetchReplayCachedProfileSnapshot(playerParam!);
        const snapshotUserId = getSnapshotUserId(cachedSnapshot);
        if (cancelled) return;
        if (snapshotUserId) {
          playerIdsByParamRef.current.set(normalizedPlayerParam, snapshotUserId);
          await loadResolvedUser(snapshotUserId, cachedSnapshot);
          return;
        }

        const found = await searchPlayers(playerParam!);
        const match = found.find((user) => user.username.toLowerCase() === normalizedPlayerParam);
        if (cancelled) return;

        if (match) {
          playerIdsByParamRef.current.set(normalizedPlayerParam, match.id);
          await loadResolvedUser(match.id);
          return;
        }

        setPlayerLookupUserId(null);
        setPlayerScoreGroups(createEmptyPlayerScoreGroups());
        setPlayerScoreLoadingByGroup(createPlayerScoreGroupLoading(false));
        setLoadingScores(false);
        setLoadedPlayerParam(normalizedPlayerParam);
      } catch {
        if (!cancelled) {
          setPlayerLookupUserId(null);
          setPlayerScoreGroups(createEmptyPlayerScoreGroups());
          setPlayerScoreLoadingByGroup(createPlayerScoreGroupLoading(false));
          setLoadingScores(false);
          setLoadedPlayerParam(normalizedPlayerParam);
        }
      }
      finally {
        if (loadingPlayerParamRef.current === normalizedPlayerParam) {
          loadingPlayerParamRef.current = null;
        }
      }
    })();
    return () => {
      cancelled = true;
      if (loadingPlayerParamRef.current === normalizedPlayerParam) {
        loadingPlayerParamRef.current = null;
      }
    };
  }, [normalizedPlayerParam, playerParam, scoreId, loadedPlayerParam, loadPlayerScores]);

  const loadBeatmapScorePage = async (bm: OsuBeatmap, nextPage: number) => {
    const scoreCountry = selectedIsGlobal ? undefined : selectedCountry;
    const requestId = beatmapScoreRequestRef.current + 1;
    beatmapScoreRequestRef.current = requestId;
    setSelectedDiffId(bm.id);
    setBeatmapScorePage(nextPage);
    setLoadingBeatmapScores(true);
    if (nextPage === 1) setRawBeatmapScores([]);
    setPartialBeatmapScores([]);
    setBeatmapScoreLookupStatus(null);
    try {
      const res = await getBeatmapScores({ data: { beatmapId: bm.id, country: scoreCountry, page: nextPage } });
      if (beatmapScoreRequestRef.current !== requestId) return;
      setRawBeatmapScores((current) => nextPage > 1 ? mergeScoresById(current, res.scores) : res.scores);
    } catch {
      if (beatmapScoreRequestRef.current !== requestId) return;
      if (nextPage === 1) setRawBeatmapScores([]);
    } finally {
      if (beatmapScoreRequestRef.current === requestId) {
        setLoadingBeatmapScores(false);
        setBeatmapScoreLookupStatus(null);
      }
    }
  };

  const handleSelectDifficulty = async (bm: OsuBeatmap) => {
    await loadBeatmapScorePage(bm, 1);
  };

  const handleLoadMoreBeatmapScores = async () => {
    const beatmap = selectedBeatmapset?.beatmaps?.find((b) => b.id === selectedDiffId);
    if (!beatmap || beatmapScorePage >= 2 || loadingBeatmapScores) return;
    const nextPage = 2;
    await loadBeatmapScorePage(beatmap, nextPage);
  };

  useEffect(() => {
    if (!loadingBeatmapScores || !selectedDiffId) return;

    // Progressive results only exist for country lookups; global lookups have
    // no status/partial store, so polling them would be pure request noise.
    if (selectedIsGlobal) return;

    let cancelled = false;
    const requestId = beatmapScoreRequestRef.current;
    // The status payload is tiny; the partial score list is not (unslimmed
    // OsuScore[]). Only fetch the list when the status counter says the
    // lookup found more scores than we've already applied.
    let appliedFoundCount = 0;
    const poll = async () => {
      const scoreCountry = selectedCountry;
      try {
        const status = await getBeatmapScoreLookupStatus({ data: { beatmapId: selectedDiffId, country: scoreCountry, page: beatmapScorePage } });
        if (cancelled || beatmapScoreRequestRef.current !== requestId) return;
        setBeatmapScoreLookupStatus(status);
        if (!status || status.found <= appliedFoundCount) return;
        const partial = await getPartialBeatmapScores({ data: { beatmapId: selectedDiffId, country: scoreCountry, page: beatmapScorePage } });
        if (cancelled || beatmapScoreRequestRef.current !== requestId) return;
        if (partial.length > 0) {
          appliedFoundCount = Math.max(appliedFoundCount, partial.length, status.found);
          setPartialBeatmapScores(partial);
        }
      } catch {
        // The full lookup is still authoritative; polling is just progressive UI.
      }
    };

    const stopPolling = startProgressPoll(poll);
    return () => {
      cancelled = true;
      stopPolling();
    };
  }, [beatmapScorePage, loadingBeatmapScores, selectedDiffId, selectedCountry, selectedIsGlobal]);

  const handleClearReplay = () => {
    dismissedUploadIdRef.current = uploadId ?? null;
    setReplay(null);
    setBeatmap(null);
    setBeatmapFileContent(null);
    setScoreInfo(null);
    setUploadedReplayMods([]);
    setUploadedBeatmapsetId(undefined);
    setUploadedReplayShareUrl(null);
    setLoadedUploadId(null);
    setReplayBeatmapFileStatus("unknown");
    setPendingBeatmapUpload(null);
    setLocalBeatmapError(null);
    applyLocalBeatmapAssets(EMPTY_LOCAL_BEATMAP_ASSETS);

    const backNavigation = getReplayBackNavigation({ canGoBack, playerParam, tab });
    if (backNavigation.type === "history") {
      router.history.back();
      return;
    }

    navigate({ to: "/replay", search: backNavigation.search });
  };

  // The link the Share controls hand out: an uploaded or imported replay's own
  // URL, or a clean ?scoreId= link for a score (the address bar usually still
  // holds the browse tab and player the viewer was opened from).
  const replayShareUrl = useMemo(() => {
    if (typeof window === "undefined" || !replay) return null;
    const uploaded = loadedUploadId != null || uploadId != null || importId != null;
    return buildReplayShareUrl({
      origin: window.location.origin,
      scoreId: uploaded ? undefined : scoreId,
      uploadShareUrl: uploaded ? uploadedReplayShareUrl : null,
    });
  }, [replay, loadedUploadId, uploadId, importId, uploadedReplayShareUrl, scoreId]);

  // The .osr behind the footer's Download button, named the way osu!
  // names its own exports. Imports and unsaved local files have none.
  const replayDownloadUrl = useMemo(() => {
    if (!replay || importId != null) return null;
    const filename = replayDownloadFilename({
      playerName: replay.header.playerName,
      artist: scoreInfo?.beatmapset?.artist ?? beatmap?.artist,
      title: scoreInfo?.beatmapset?.title ?? beatmap?.title,
      version: scoreInfo?.beatmap?.version ?? beatmap?.version,
      playedAt: scoreInfo?.ended_at ?? scoreInfo?.created_at,
    });
    if (loadedUploadId != null) return buildReplayDownloadUrl({ uploadId: loadedUploadId, filename });
    if (uploadId != null) return null;
    return buildReplayDownloadUrl({ scoreId, filename });
  }, [replay, importId, loadedUploadId, uploadId, scoreId, scoreInfo, beatmap]);

  // Somebody else's play the site can name: an osu! score, or an import. An
  // uploaded file only says who it is by, so there is nobody to report.
  const viewerId = useAuth().viewer?.id;
  const [reportOpen, setReportOpen] = useState(false);
  const reportPlay = useMemo<ReportablePlay | null>(() => {
    if (!replay || loadedUploadId != null || uploadId != null || scoreUserId == null || scoreUserId === viewerId) return null;
    const source = importId ? { importId } : typeof scoreId === "number" ? { scoreId } : null;
    if (!source) return null;
    const played = importId ? loaderData.importScore : scoreInfo;
    const setId = played?.beatmapset?.id && played.beatmapset.id > 0 ? played.beatmapset.id : null;
    return {
      ...source,
      title: played?.beatmapset?.title ?? beatmap?.title ?? t`Unknown beatmap`,
      version: played?.beatmap?.version ?? beatmap?.version ?? null,
      beatmapsetId: setId,
      coverUrl: played?.beatmapset?.covers?.list ?? null,
      rating: null,
    };
  }, [replay, loadedUploadId, uploadId, scoreUserId, viewerId, importId, scoreId, loaderData.importScore, scoreInfo, beatmap, t]);

  // A form left open belongs to the replay it was opened on.
  const reportKey = reportPlay ? `${scoreUserId}:${reportPlay.importId ?? reportPlay.scoreId}` : null;
  useEffect(() => setReportOpen(false), [reportKey]);

  // For uploaded files, uploader identity wins even when the embedded score id
  // happens to resolve to a different osu! player. Ordinary score replays keep
  // using the player returned by the score API.
  const replaySkinOwnerUserId = loadedUploadId != null
    ? uploadedReplayOwner?.uploadId === loadedUploadId
      ? uploadedReplayOwner.userId
      : null
    : playerProfile?.id ?? null;

  // Rendered twice: above the viewer for desktop, and inside the viewer's
  // scrolling area (below the sticky stage) for mobile. ReplayInfo's own
  // responsive variants make sure only one copy is ever visible.
  const replayInfoCard = replay ? (
    <ReplayInfo
      replay={replay}
      score={scoreInfo}
      beatmap={beatmap}
      stars={starRating}
      mods={starMods}
      fallbackBeatmapsetId={uploadedBeatmapsetId ?? beatmapsetId}
      shareUrl={replayShareUrl ?? undefined}
      downloadUrl={replayDownloadUrl}
      onDeleteUpload={canDeleteLoadedUpload ? handleDeleteLoadedUpload : undefined}
      deletingUpload={deletingUpload}
      onReport={reportPlay ? () => setReportOpen(true) : undefined}
      playerProfile={playerProfile}
      judgeAsLazer={judgeAsLazer}
      onSelectClient={setClientJudgeAsLazer}
      onClear={handleClearReplay}
    />
  ) : null;

  const viewerActive = Boolean(replay && !loading);
  // Both stages run edge to edge under the navbar, without the page header.
  const stageActive = viewerActive || Boolean(sideBySide);

  return (
    <div className="flex-1">
      {/* With a replay loaded the stage is the page: edge-to-edge under the
          navbar like the osu! client, header hidden, info card below the fold. */}
      <div className={stageActive ? "hidden" : ""}>
        <PageHeader
          iconSrc="/images/icons/home.svg"
          title={i18n._(REPLAY_LANDING_SEO_TITLE)}
        />
      </div>
      {reportPlay && scoreUserId != null ? (
        <PlayerReportModal
          key={reportKey}
          userId={scoreUserId}
          name={scoreUserName ?? ""}
          avatarUrl={scoreUserAvatar}
          play={reportPlay}
          open={reportOpen}
          onClose={() => setReportOpen(false)}
        />
      ) : null}

      <div className="bg-osu-b5 min-h-[80vh]">
        <div className={`mx-auto ${stageActive ? "max-w-none" : "max-w-[1200px] px-3 py-3 sm:px-5 sm:py-6"}`}>
          {/* No AnimatePresence here on purpose: none of these branches has
              an exit animation, and keeping the old branch mounted for the
              exit pass let the viewer linger a few frames inside the narrow
              non-viewer chrome on browser back. Mount fades don't need it. */}
          {sideBySide ? (
              // No fade wrapper and no orientation branch: the view owns both
              // (a mid-fade opacity would trap its phone overlay under the
              // navbar's stacking context, and swapping branches on rotation
              // used to drop both replays and refetch them on the way back).
              <div key={`side-by-side-${sideBySide.left}-${sideBySide.right}`}>
                <ReplaySideBySideView
                  leftScoreId={sideBySide.left}
                  rightScoreId={sideBySide.right}
                  onExit={() => navigate({ to: "/replay", search: { tab: "side-by-side" } })}
                />
              </div>
            ) : loading ? (
              <motion.div key="loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col items-center justify-center px-4 py-20 text-center">
                <div className="mb-4 h-10 w-10 rounded-full border-2 border-osu-pink/40 border-t-osu-pink animate-spin" />
                <p className="text-sm font-semibold text-osu-l2">{i18n._(replayLoadingCopy.title)}</p>
                <p className="mt-1 max-w-md text-xs leading-relaxed text-osu-f1">{i18n._(replayLoadingCopy.detail)}</p>
              </motion.div>
            ) : replay ? (
              <motion.div key="viewer" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <ReplayViewer replay={replay} beatmap={beatmap} beatmapFileContent={beatmapFileContent} scoreInfo={scoreInfo} replayMods={uploadedReplayMods} starRating={starRating} judgeAsLazer={judgeAsLazer} sourceIsLazer={sourceIsLazer} fallbackBeatmapsetId={uploadedBeatmapsetId ?? beatmapsetId} initialTime={initialTime} localAudioUrl={localBeatmapAssets.audioUrl} localBackgroundUrl={localBeatmapAssets.backgroundUrl} localAssetsAreRemote={localBeatmapAssets.remote} presenceKey={scoreId != null ? `score:${scoreId}` : uploadId ? `upload:${uploadId}` : null} ownerUserId={replaySkinOwnerUserId} shareUrl={replayShareUrl} onClear={handleClearReplay}>
                  {/* Phones scroll the card inside a padded list; on desktop
                      the strip runs edge to edge, flush against the stage. */}
                  <div className="mx-auto w-full max-w-[1200px] px-3 sm:max-w-none sm:px-0">{replayInfoCard}</div>
                </ReplayViewer>
              </motion.div>
            ) : pendingBeatmapUpload ? (
              <motion.div key="missing-beatmap" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <MissingBeatmapPanel
                  reason={pendingBeatmapUpload.reason}
                  beatmapLabel={pendingBeatmapUpload.beatmapMeta ? formatMissingBeatmapLabel(pendingBeatmapUpload.beatmapMeta) : null}
                  playerName={pendingBeatmapUpload.uploaded.replay.header.playerName}
                  error={localBeatmapError}
                  loading={localBeatmapLoading}
                  onPickFile={handleLocalBeatmapFile}
                  onCancel={handleCancelPendingBeatmapUpload}
                />
              </motion.div>
            ) : (
              <ReplayBrowseView
                mode={browseMode}
                error={error}
                selectedCountry={selectedCountry}
                onModeChange={(mode) => {
                  dismissedUploadIdRef.current = uploadId ?? null;
                  setBrowseMode(mode);
                  playerScoreRequestRef.current += 1;
                  setPlayerScoreGroups(null);
                  setLoadingScores(false);
                  setPlayerScoreLoadingByGroup(createPlayerScoreGroupLoading(false));
                  setBeatmapResults([]);
                  setRawBeatmapScores([]);
                  setPartialBeatmapScores([]);
                  setBeatmapScoreLookupStatus(null);
                  setBeatmapScorePage(1);
                  setSelectedBeatmapset(null);
                  setSelectedDiffId(null);
                  setBeatmapQuery("");
                  setBeatmapSearchLoading(false);
                  setUploadedReplayShareUrl(null);
                  setLoadedUploadId(null);
                  setReplayBeatmapFileStatus("unknown");
                  setPendingBeatmapUpload(null);
                  setLocalBeatmapError(null);
                  applyLocalBeatmapAssets(EMPTY_LOCAL_BEATMAP_ASSETS);
                  clearTimeout(beatmapTimerRef.current);
                  beatmapSearchRequestRef.current += 1;
                  setError(null);
                  navigate({ to: "/replay", search: isReplayBrowseTab(mode) ? { tab: mode } : {}, replace: true });
                }}
                onUploadReplay={handleUploadReplay}
                onStartSideBySide={(leftScoreId, rightScoreId) => navigate({
                  to: "/replay",
                  search: { compareA: leftScoreId, compareB: rightScoreId },
                })}
                onPlayerSearch={handlePlayerSearch}
                onSelectPlayer={handleSelectPlayer}
                onPlayerSearchSubmit={handlePlayerSearchSubmit}
                onPlayerQueryChange={setPlayerSearchQuery}
                playerSearchScoreId={playerSearchScoreId}
                scorePreview={scorePreview}
                scorePreviewLoading={scorePreviewLoading}
                scorePreviewError={scorePreviewError}
                onOpenScorePreview={handleOpenScorePreview}
                loadingScores={loadingScores}
                playerScoreGroups={playerScoreGroups}
                playerScoreLoadingByGroup={playerScoreLoadingByGroup}
                playerLookupUserId={playerLookupUserId}
                playerParam={playerParam}
                suggestionPlayers={suggestionPlayers}
                onOpenPlayerScore={(score) => navigate({ to: "/replay", search: { scoreId: score.id, beatmapsetId: score.beatmapset?.id, player: playerParam } })}
                beatmapQuery={beatmapQuery}
                beatmapResults={beatmapResults}
                beatmapSearchLoading={beatmapSearchLoading}
                selectedBeatmapset={selectedBeatmapset}
                selectedDiffId={selectedDiffId}
                beatmapScores={beatmapScores}
                visibleRawBeatmapScores={visibleRawBeatmapScores}
                loadingBeatmapScores={loadingBeatmapScores}
                beatmapScorePage={beatmapScorePage}
                beatmapScoreLookupStatus={beatmapScoreLookupStatus}
                onBeatmapQueryChange={(query) => {
                  setBeatmapQuery(query);
                  setSelectedDiffId(null);
                  setRawBeatmapScores([]);
                  setPartialBeatmapScores([]);
                  setBeatmapScoreLookupStatus(null);
                  setBeatmapScorePage(1);
                }}
                onSelectBeatmapset={setSelectedBeatmapset}
                onSelectDifficulty={handleSelectDifficulty}
                onOpenBeatmapScore={(score) => navigate({ to: "/replay", search: { scoreId: score.id, beatmapsetId: selectedBeatmapset?.id, tab: "beatmap" } })}
                onLoadMoreBeatmapScores={handleLoadMoreBeatmapScores}
                recentReplays={recentReplays}
                onOpenRecentReplay={handleOpenRecentReplay}
                onRemoveRecentReplay={(key) => setRecentReplays(removeRecentReplay(key))}
                onClearRecentReplays={() => setRecentReplays(clearRecentReplays())}
              />
            )}
        </div>
      </div>
    </div>
  );
}
