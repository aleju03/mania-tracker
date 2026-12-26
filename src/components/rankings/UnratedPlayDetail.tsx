import { useEffect, useState } from "react";
import { useLingui } from "@lingui/react/macro";
import {
  fetchLivePlayerUnratedPlaysDirect,
  loadLiveMapSearchEntry,
  peekLiveMapSearchEntry,
  type LiveMapSearchEntry,
  type LivePlayerUnratedPlay,
} from "../../lib/live-backend";
import { OVERALL_AXIS_META } from "../../lib/skill-axes";
import { skillPlayShareLink } from "../../lib/skill-play-share";
import { skillPlayImportSource } from "../player/skill-play-import";
import type { UnratedPlayEntry, UnratedPlaysSort } from "../../lib/unrated-plays";
import { MapDetailModal } from "../maps/MapDetailModal";
import { DanRejectionExplanation, unratedRejection } from "../player/SkillPlaysExplorer";
import { playModAcronyms, rateModFor, stubEntry } from "../player/SkillPlaysModal";

const PAGE_SIZE = 200;

/** The board row in the profile list's shape: all of it but the judgements, combo and score. */
function boardPlay(entry: UnratedPlayEntry): LivePlayerUnratedPlay {
  return {
    play: {
      beatmapId: entry.beatmapId,
      beatmapsetId: entry.beatmapsetId,
      title: entry.title,
      artist: entry.artist,
      creator: entry.creator,
      version: entry.version,
      coverUrl: entry.coverUrl,
      beatmapStatus: entry.beatmapStatus,
      keyCount: entry.keyCount,
      rating: entry.msd ?? 0,
      overallRating: entry.msd ?? 0,
      pp: entry.pp,
      accuracy: entry.accuracy,
      rate: entry.rate,
      rateMod: entry.rateMod,
      ...(entry.mods ? { mods: entry.mods } : {}),
      playedAt: entry.playedAt,
      source: "tracked",
      scoreId: entry.scoreId,
    },
    reason: entry.reason,
    pp: entry.pp,
    msd: entry.msd,
    dan: entry.dan,
  };
}

export function matchesBoardEntry(item: LivePlayerUnratedPlay, entry: UnratedPlayEntry): boolean {
  return item.play.beatmapId === entry.beatmapId
    && Math.abs(item.play.rate - entry.rate) < 0.001
    && item.play.scoreId === entry.scoreId
    && item.play.playedAt === entry.playedAt;
}

/** The same play off the player's own list, which carries its stored score. */
async function findStoredPlay(entry: UnratedPlayEntry, sort: UnratedPlaysSort, signal: AbortSignal): Promise<LivePlayerUnratedPlay | null> {
  for (let offset = 0; ;) {
    const page = await fetchLivePlayerUnratedPlaysDirect(entry.user.id, entry.keyCount, { sort, limit: PAGE_SIZE, offset, signal });
    const found = page.items.find((item) => matchesBoardEntry(item, entry));
    if (found) return found;
    offset += page.items.length;
    // A backend that cannot page sends no offset and would repeat page one.
    if (page.items.length === 0 || page.offset == null || offset >= page.total) return null;
  }
}

/** A board row's play as the score card the profile's Unrated list opens. It
 *  opens on what the row holds and fills in the stored score as it lands. */
export function UnratedPlayDetail({ entry, sort, onClose }: { entry: UnratedPlayEntry; sort: UnratedPlaysSort; onClose: () => void }) {
  const { i18n } = useLingui();
  const [item, setItem] = useState(() => boardPlay(entry));
  const [map, setMap] = useState<{ entry: LiveMapSearchEntry; status: "ready" | "pending" | "missing" | "error" }>(() => {
    const cached = peekLiveMapSearchEntry(entry.beatmapId);
    return {
      entry: cached ?? stubEntry(boardPlay(entry).play),
      status: cached ? "ready" : cached === null ? "missing" : "pending",
    };
  });

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    loadLiveMapSearchEntry(entry.beatmapId)
      .then((found) => {
        if (!signal.aborted) setMap((current) => ({ entry: found ?? current.entry, status: found ? "ready" : "missing" }));
      })
      .catch(() => {
        if (!signal.aborted) setMap((current) => ({ ...current, status: "error" }));
      });
    findStoredPlay(entry, sort, signal)
      .then((found) => {
        if (found && !signal.aborted) setItem(found);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [entry, sort]);

  const { play, dan } = item;
  const username = entry.user.username;
  return (
    <MapDetailModal
      entry={map.entry}
      status={map.status}
      onClose={onClose}
      play={{
        ...play,
        userId: entry.user.id,
        username,
        mods: playModAcronyms(play),
        rateMod: rateModFor(play.rate, play.rateMod),
        ...skillPlayImportSource(i18n, play),
        sharePath: skillPlayShareLink(username, play, "Overall"),
        ratingLabel: i18n._(OVERALL_AXIS_META.labelMsg),
        ratingColor: OVERALL_AXIS_META.color,
        dan: {
          chartRating: dan?.rawDan ?? null,
          chartLabel: dan?.label ?? null,
          accuracy: play.accuracy,
          family: dan?.side ?? null,
          rejection: <DanRejectionExplanation rejected={unratedRejection(item)} />,
        },
      }}
    />
  );
}
