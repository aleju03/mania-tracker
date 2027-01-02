import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useLingui } from "@lingui/react/macro";
import { isLocalChartId, loadLiveMapSearchEntry, peekLiveMapSearchEntry, type LiveMapSearchEntry, type LiveRecentPlayRating, type LiveCalculatedPlayRating } from "../../lib/live-backend";
import {
  getBeatmapKeyCount,
  getModDisplayList,
  getScoreDisplayValues,
  getScoreDisplayVersion,
  getScoreRate,
  getScoreTimestamp,
  getScoreUrl,
  scoreHasReplay,
  sharedScorePath,
} from "../../lib/score";
import { companellaReplayImportId, sharedImportPath } from "../../lib/companella-scores";
import { usePlayVideo } from "../../lib/score-videos";
import type { OsuScore } from "../../lib/types";
import { MapDetailModal, type MapDetailPlayContext } from "../maps/MapDetailModal";
import { rateModFor } from "./SkillPlaysModal";
import { sentThrough as sentThroughOf } from "../ui/CompanellaMark";
import { canAskPlayRating, loadRecentPlayRating, loadCalculatedRating, peekRecentPlayRating, peekCalculatedRating, playHeadlineRating, recentPlayRatingKey } from "./recent-play-ratings";
import { LN_AXIS_META, OVERALL_AXIS_META } from "../../lib/skill-axes";

type MapStatus = "ready" | "pending" | "missing" | "error";

const ACTION_CLASS =
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-osu-b3/70 px-3 py-2 text-[12px] font-semibold text-osu-l2 hover:bg-osu-b3 hover:text-white transition-colors sm:justify-start sm:px-3";

/** What the score already knows about its map, so the card opens on the click
 *  and fills in once the catalog entry lands. */
function scoreMapStub(score: OsuScore, beatmapId: number): LiveMapSearchEntry {
  return {
    beatmapId,
    // A local chart's declared set is only where its cover comes from.
    beatmapsetId: isLocalChartId(beatmapId) ? 0 : score.beatmapset?.id ?? 0,
    title: score.beatmapset?.title ?? "",
    artist: score.beatmapset?.artist ?? "",
    creator: score.beatmapset?.creator ?? "",
    version: getScoreDisplayVersion(score) ?? "",
    status: "",
    keyCount: getBeatmapKeyCount(score.beatmap) ?? 0,
    stars: 0,
    bpm: 0,
    length: 0,
    playCount: 0,
    lnCount: 0,
    primaryPattern: "",
    patterns: {},
    covers: score.beatmapset?.covers ? { ...score.beatmapset.covers } : null,
  };
}

function localChartId(id: number | undefined): number {
  return isLocalChartId(id) ? Math.floor(id as number) : 0;
}

function difficultyAdjustOd(score: OsuScore): number | null {
  for (const mod of score.mods ?? []) {
    if (typeof mod !== "object" || mod?.acronym !== "DA") continue;
    const od = Number((mod as { settings?: { overall_difficulty?: unknown } }).settings?.overall_difficulty);
    return Number.isFinite(od) ? od : null;
  }
  return null;
}

// The play's skill breakdown, from the same per-play rating read the Recent
// tab's MSD column uses. A profile list reads its rows in one batch while it
// renders, so a card opened from it usually finds the answer already here;
// anywhere else the card asks for its one play. Undefined while it is on its
// way, null when there is none.
function usePlayRating(score: OsuScore, enabled: boolean): LiveRecentPlayRating | null | undefined {
  const userId = score.user_id ?? score.user?.id ?? 0;
  const key = `${userId}:${recentPlayRatingKey(score)}`;
  // Read on the first render, so a card whose list already holds the answer
  // opens with its numbers instead of empty bars.
  const peek = () => (enabled ? peekRecentPlayRating(userId, score) : undefined);
  const [found, setFound] = useState<{ key: string; rating: LiveRecentPlayRating | null } | null>(() => {
    const rating = peek();
    return rating ? { key, rating } : null;
  });
  // The score object can be rebuilt on every parent render (snipes builds it
  // from the event); only a different play should start another read.
  const scoreRef = useRef(score);
  scoreRef.current = score;

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    loadRecentPlayRating(userId, scoreRef.current, controller.signal)
      .catch(() => null)
      .then((rating) => { if (!controller.signal.aborted) setFound((current) => current?.key === key && current.rating === rating ? current : { key, rating }); });
    return () => controller.abort();
  }, [enabled, key, userId]);

  if (!enabled) return null;
  return found?.key === key ? found.rating : peek();
}

// A play set moments ago, or outranked by a better one on its chart and rate,
// has no stored rating, so its card asks for one. Undefined while it is on its way, null when there is none.
function useCalculatedRating(score: OsuScore, enabled: boolean): LiveCalculatedPlayRating | null | undefined {
  const userId = score.user_id ?? score.user?.id ?? 0;
  const key = `${userId}:${recentPlayRatingKey(score)}`;
  const [found, setFound] = useState<{ key: string; rating: LiveCalculatedPlayRating | null } | null>(null);
  const scoreRef = useRef(score);
  scoreRef.current = score;

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    loadCalculatedRating(userId, scoreRef.current, controller.signal)
      .catch(() => null)
      .then((rating) => { if (!controller.signal.aborted) setFound({ key, rating }); });
    return () => controller.abort();
  }, [enabled, key, userId]);

  if (!enabled) return undefined;
  return found?.key === key ? found.rating : peekCalculatedRating(userId, score);
}

// Why a play the pool keeps has no MSD, in the side panel's own terms. Other
// misses (a chart not analyzed yet, a score no longer stored) read as unavailable.
const PANEL_EXCLUSIONS: Partial<Record<string, MapDetailPlayContext["ratingExclusionReason"]>> = {
  below_floor: "msd_floor",
  chart_disabled: "chart_disabled",
  chart_changed: "unverifiable_revision",
};

/** A profile play opened as the map card's Score tab, with the map behind the
 *  second tab, the way the skill play lists open theirs. */
export function ScorePlayDetailModal({
  score,
  username,
  onClose,
  scoreOnly = false,
  onPlayRemoved,
}: {
  score: OsuScore;
  username: string;
  onClose: () => void;
  /** Opened from the map's own Scores tab, which is still open underneath. */
  scoreOnly?: boolean;
  /** The player removed this play, one an app sent, from the card. */
  onPlayRemoved?: (importId: string) => void;
}) {
  const { t, i18n } = useLingui();
  // An import of a local copy (a rate edit) has no id of its own; the card
  // opens the official chart the backend matched it to, at the copy's rate.
  const reference = !(score.beatmap?.id) ? score.companella?.reference : undefined;
  // A chart osu! does not have, matched to nothing official, carries its own
  // negative id; its Map info tab reads the chart's analysis.
  const localBeatmapId = !(score.beatmap?.id) && !reference ? localChartId(score.companella?.localBeatmapId) : 0;
  const beatmapId = score.beatmap?.id || reference?.beatmapId || localBeatmapId || 0;
  const [map, setMap] = useState<{ entry: LiveMapSearchEntry; status: MapStatus }>(() => ({
    entry: scoreMapStub(score, beatmapId),
    status: "pending",
  }));

  useEffect(() => {
    const stub = scoreMapStub(score, beatmapId);
    const cached = peekLiveMapSearchEntry(beatmapId);
    if (cached !== undefined) {
      setMap({ entry: cached ?? stub, status: cached ? "ready" : "missing" });
      return;
    }
    setMap({ entry: stub, status: "pending" });
    let cancelled = false;
    loadLiveMapSearchEntry(beatmapId)
      .then((entry) => {
        if (!cancelled) setMap({ entry: entry ?? stub, status: entry ? "ready" : "missing" });
      })
      .catch(() => {
        if (!cancelled) setMap({ entry: stub, status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [score, beatmapId]);

  const display = getScoreDisplayValues(score);
  const mods = getModDisplayList(score.mods).map((mod) => mod.acronym);
  const speedMod = mods.find((mod) => mod === "DT" || mod === "NC" || mod === "HT" || mod === "DC");
  const importId = companellaReplayImportId(score);
  const canReplay = importId != null || scoreHasReplay(score);
  const video = usePlayVideo(score);
  const playedAt = getScoreTimestamp(score);
  const imported = score.companella ?? score.companellaTimed;
  const app = sentThroughOf(imported?.app, imported != null);
  const sentThrough = app && score.companella?.imported ? { ...app, later: true } : app;
  // Decided before anything loads, so the panel is there from the first frame
  // and the card never changes size under the cursor.
  const rated = (score.user_id ?? score.user?.id ?? 0) > 0 && canAskPlayRating(score);
  const rating = usePlayRating(score, rated);
  const exclusion = rating?.msd == null ? PANEL_EXCLUSIONS[rating?.missing?.msd ?? ""] : undefined;
  const onRequest = rating?.msd == null && rating?.onRequest != null;
  const calculated = useCalculatedRating(score, onRequest);

  const headline = playHeadlineRating(rating, Math.round(Number(score.beatmap?.cs)) || 4, onRequest ? calculated : null);
  const headlineMeta = headline?.ln ? LN_AXIS_META : OVERALL_AXIS_META;

  const play: MapDetailPlayContext = {
    beatmapId,
    username: score.user?.username ?? username,
    accuracy: display.accuracy,
    pp: score.pp ?? null,
    rateMod: rateModFor(getScoreRate(score.mods), speedMod),
    chartRate: reference?.rate,
    playedAt: playedAt || null,
    source: "top",
    sourceLabel: score.companella?.client === "etterna" ? t`played on Etterna` : display.isLazer ? t`played on Lazer` : t`played on Stable`,
    etterna: score.companella?.client === "etterna" ? score.companella.etterna ?? { judge: 4, osuAccuracy: null } : null,
    sentThrough,
    mods,
    daOd: difficultyAdjustOd(score),
    scoreId: score.id > 0 ? score.id : score.legacy_score_id ?? score.id,
    userId: score.user_id ?? score.user?.id,
    importId: score.companella?.importId,
    // An import's link opens this card on the Recent tab, an osu! play's on the profile.
    sharePath: score.companella
      ? sharedImportPath(score.user?.username ?? username, score.companella.importId)
      : sharedScorePath(score.user?.username ?? username, score),
    score: {
      statistics: score.statistics ?? null,
      // A tracked play stored without its combo carries 0, which is unknown rather than a combo.
      maxCombo: score.max_combo || null,
      totalScore: display.totalScore,
      rank: display.rank,
      scoreUrl: getScoreUrl(score),
    },
    ...(rated ? {
      skillRatings: onRequest ? calculated?.skills : rating?.skills,
      rating: headline?.value ?? 0,
      ...(exclusion ? { ratingExcluded: true, ratingExclusionReason: exclusion } : {}),
      ratingLoading: rating === undefined || (onRequest && calculated === undefined),
      ...(onRequest ? { uncounted: rating?.onRequest === "retry" } : {}),
    } : {}),
    ratingLabel: rated ? i18n._(headlineMeta.labelMsg) : "",
    ratingColor: rated ? headlineMeta.color : "",
  };

  return (
    <MapDetailModal
      entry={map.entry}
      status={map.status}
      onClose={onClose}
      play={play}
      scoreOnly={scoreOnly}
      onPlayRemoved={onPlayRemoved}
      actions={canReplay || video ? (
        <>
          {canReplay ? (
            <Link
              to="/replay"
              search={importId != null ? { importId } : { scoreId: score.id, beatmapsetId: score.beatmapset?.id }}
              className={ACTION_CLASS}
            >
              {t`Watch replay`}
            </Link>
          ) : null}
          {/* A play an admin entered from a video, or an official play with a proof video. */}
          {video ? (
            <a href={video} target="_blank" rel="noreferrer" className={ACTION_CLASS}>
              {t`Watch video`}
            </a>
          ) : null}
        </>
      ) : null}
    />
  );
}
