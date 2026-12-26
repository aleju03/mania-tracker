import { createFileRoute } from "@tanstack/react-router";
import { msg } from "@lingui/core/macro";
import { getI18n } from "../lib/i18n";
import { getScore } from "../lib/osu";
import { buildReplaySeoTitle, type ReplaySeoScore } from "../lib/replay-seo";
import { fetchPublicCompanellaImport } from "../lib/live-backend";
import type { LeanTrackerScore, OsuScore } from "../lib/types";
import { importReplayOgImagePath, pageSeo, replayOgImagePath, uploadedReplayOgImagePath } from "../lib/seo";
import { withSearchParams } from "../lib/country-search";
import { loadTitlePlayerName } from "../lib/shown-names-server";
import { REPLAY_LANDING_OG_TITLE, REPLAY_LANDING_SEO_DESCRIPTION, REPLAY_LANDING_SEO_TITLE, isReplayBrowseTab, type ReplayBrowseTab } from "../lib/replay-route";
import { ReplayPage } from "../components/replay/ReplayPage";

interface ReplaySearch {
  scoreId?: number;
  beatmapsetId?: number;
  uploadId?: string;
  /** A Companella import that counts toward simulated pp (restricted-pp.ts); its replay is public. */
  importId?: string;
  t?: number; // timestamp in seconds to seek to on load
  tab?: ReplayBrowseTab;
  player?: string; // selected player username (for URL state)
  // The two runs of the Side by Side tab; both present or neither.
  compareA?: number;
  compareB?: number;
}
const UPLOADED_REPLAY_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

export const Route = createFileRoute("/replay")({
  loaderDeps: ({ search }) => ({ scoreId: search.scoreId, importId: search.importId }),
  loader: async ({ deps }): Promise<{ seoScore: ReplaySeoScore | null; score: OsuScore | null; importScore: LeanTrackerScore | null }> => {
    if (deps.importId) {
      // The import's owner is known (their own client sent it), so the link
      // names them and the viewer shows their avatar.
      const importScore = await fetchPublicCompanellaImport(deps.importId).catch(() => null);
      return {
        score: null,
        importScore,
        seoScore: importScore ? {
          username: await loadTitlePlayerName(importScore.user?.id, importScore.user?.username ?? ""),
          title: importScore.beatmapset?.title ?? "",
          version: importScore.beatmap?.version ?? "",
        } : null,
      };
    }
    if (typeof deps.scoreId !== "number") return { seoScore: null, score: null, importScore: null };

    try {
      // Server renders read the score from cache only: anyone can request this
      // page with a fresh id, and each uncached one would cost an osu! call.
      // On a miss the page renders with a generic title and the browser fetches
      // the score.
      const score = await getScore({ data: { scoreId: deps.scoreId, cacheOnly: typeof document === "undefined" } });
      return {
        score,
        importScore: null,
        seoScore: {
          username: await loadTitlePlayerName(score.user?.id, score.user?.username ?? ""),
          title: score.beatmapset?.title ?? "",
          version: score.beatmap?.version ?? "",
        },
      };
    } catch {
      return { seoScore: null, score: null, importScore: null };
    }
  },
  head: ({ match, loaderData }) => {
    const { scoreId, beatmapsetId, uploadId, importId, player } = match.search;
    const hasSharedScore = typeof scoreId === "number";
    const hasSharedUpload = typeof uploadId === "string" && uploadId.length > 0;
    const playerName = typeof player === "string" ? player.trim() : "";
    const sharedImport = importId && loaderData?.importScore ? loaderData.importScore : null;
    const isReplayLanding = !hasSharedScore
      && !hasSharedUpload
      && !importId
      && typeof beatmapsetId !== "number"
      && !playerName
      && !match.search.tab
      && typeof match.search.compareA !== "number"
      && typeof match.search.t !== "number";
    const i18n = getI18n(match.context.locale);
    const title = hasSharedScore
      ? buildReplaySeoTitle(scoreId, loaderData?.seoScore, playerName)
      : sharedImport
        ? buildReplaySeoTitle(0, loaderData?.seoScore, sharedImport.user?.username ?? "")
      : hasSharedUpload
        ? i18n._(msg`Shared replay`)
        : i18n._(REPLAY_LANDING_SEO_TITLE);

    return pageSeo({
      title,
      description: hasSharedScore || sharedImport
        ? ""
        : i18n._(REPLAY_LANDING_SEO_DESCRIPTION),
      path: withSearchParams("/replay", {
        scoreId,
        beatmapsetId,
        uploadId,
        importId,
        player: playerName || undefined,
      }),
      origin: match.context.origin,
      image: hasSharedScore
        ? replayOgImagePath(scoreId)
        : sharedImport && importId
          ? importReplayOgImagePath(importId)
        : hasSharedUpload
          ? uploadedReplayOgImagePath(uploadId)
          : undefined,
      // Localized title, so the OG image key rides the English original.
      imageTitle: hasSharedUpload ? "Shared replay" : REPLAY_LANDING_OG_TITLE,
      social: true,
      noindex: !isReplayLanding,
      appendSiteName: !hasSharedScore && !sharedImport,
    });
  },
  component: ReplayPage,
  validateSearch: (s: Record<string, unknown>): ReplaySearch => {
    const scoreId = Number(s.scoreId) || undefined;
    // Side by side used to be entered from the score card, as
    // ?scoreId=A&compareId=B. Those links still open the comparison.
    const legacyCompareId = Number(s.compareId) || undefined;
    const compareA = Number(s.compareA) || (legacyCompareId ? scoreId : undefined);
    const compareB = Number(s.compareB) || legacyCompareId;
    const comparing = Boolean(compareA && compareB);
    const search: ReplaySearch = {
      scoreId: comparing ? undefined : scoreId,
      beatmapsetId: Number(s.beatmapsetId) || undefined,
      uploadId: typeof s.uploadId === "string" && UPLOADED_REPLAY_ID_PATTERN.test(s.uploadId) ? s.uploadId : undefined,
      importId: typeof s.importId === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(s.importId) ? s.importId : undefined,
      t: Number(s.t) || undefined,
      tab: isReplayBrowseTab(s.tab) ? s.tab : undefined,
      player: (s.player as string) || undefined,
      compareA: comparing ? compareA : undefined,
      compareB: comparing ? compareB : undefined,
    };
    // A score, an upload or a comparison in the same link wins over an import.
    if (scoreId || search.uploadId || comparing) search.importId = undefined;
    return search;
  },
});
