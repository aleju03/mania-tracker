import type { LiveKeymodePpPlay } from "#/lib/live-backend";
import { buildTrackedPlayScore, type TrackedPlayViewer } from "#/lib/tracked-play-score";
import { getBeatmapKeyCount } from "#/lib/score";
import type { OsuBeatmap, OsuScore } from "#/lib/types";
import { matchesBestKeyFilter, type KeyFilter } from "../BestScoresControls";
import type { ManiaCardPanelProps } from "./types";

/* Fewer pp plays than this say too little about a keymode to rate it. */
export const MIN_KEYMODE_CARD_PLAYS = 20;

const RATE_MODS = new Set(["DT", "NC", "HT", "DC"]);

/** The keymodes the profile card can be narrowed to: every one with enough
 *  plays, or none at all when only one has, since its card is then the overall
 *  one. A side keymode often sits wholly below the top 200, so the plays this
 *  site tracked count too. */
export function getCardKeyModes(
  windowScores: OsuScore[],
  trackedCounts: { keyCount: number; count: number }[] = [],
): string[] {
  const counts = new Map(trackedCounts.map((entry) => [entry.keyCount, entry.count]));
  const inWindow = new Map<number, number>();
  for (const score of windowScores) {
    const keyCount = getBeatmapKeyCount(score.beatmap);
    if (keyCount != null && !score.beatmap?.convert) inWindow.set(keyCount, (inWindow.get(keyCount) ?? 0) + 1);
  }
  for (const [keyCount, count] of inWindow) counts.set(keyCount, Math.max(count, counts.get(keyCount) ?? 0));
  const keyCounts = [...counts].filter(([, count]) => count >= MIN_KEYMODE_CARD_PLAYS).map(([keyCount]) => keyCount);
  return keyCounts.length > 1 ? keyCounts.sort((a, b) => a - b).map((keyCount) => `${keyCount}k`) : [];
}

/* The rating applies the play's rate to the map's own numbers itself, so unlike
   the details card it wants them at 1.0x on a rate-modded play too. */
function trackedPlayAsCardScore(play: LiveKeymodePpPlay, viewer: TrackedPlayViewer): OsuScore | null {
  const { chart, stars, bpm, rate } = play;
  if (!chart || stars == null || bpm == null) return null;
  const score = buildTrackedPlayScore(play, viewer);
  const beatmap: OsuBeatmap = {
    ...score.beatmap,
    difficulty_rating: stars,
    bpm,
    total_length: chart.length,
    accuracy: chart.od,
    drain: chart.drain,
    count_circles: chart.notes,
    count_sliders: chart.holds,
    max_combo: chart.maxCombo ?? undefined,
  };
  return {
    ...score,
    beatmap,
    // A combo the row never kept is unknown, not a combo of 0.
    max_combo: play.maxCombo ?? chart.maxCombo ?? chart.notes + chart.holds,
    mods: rate == null
      ? score.mods
      : score.mods.map((mod) => RATE_MODS.has(mod.acronym) ? { ...mod, settings: { speed_change: rate } } : mod),
  };
}

/** One keymode's card: its plays from the top 200 plus the tracked ones below
 *  it, rated against osu!'s pp for that keymode. osu! only has that total for
 *  4K and 7K; without one the pp is left at 0, and the rating falls back to the
 *  weighted sum of the plays. */
export function buildKeymodeCardInput({ user, viewer, windowScores, trackedPlays, keyMode, variants }: {
  user: ManiaCardPanelProps["user"];
  viewer: TrackedPlayViewer;
  windowScores: OsuScore[];
  trackedPlays: LiveKeymodePpPlay[];
  keyMode: KeyFilter;
  variants: { variant: string; pp: number }[];
}): Pick<ManiaCardPanelProps, "user" | "scores"> {
  const fromWindow = windowScores.filter((score) => matchesBestKeyFilter(score, keyMode));
  const inWindow = new Set(fromWindow.map((score) => Number(score.beatmap?.id)));
  const fromTracked = trackedPlays
    .filter((play) => `${play.keyCount}k` === keyMode && !inWindow.has(play.beatmapId))
    .map((play) => trackedPlayAsCardScore(play, viewer))
    .filter((score): score is OsuScore => score != null);
  return {
    user: {
      ...user,
      statistics: {
        global_rank: user.statistics?.global_rank ?? null,
        pp: variants.find((entry) => entry.variant === keyMode)?.pp ?? 0,
      },
    },
    // The rating weighs plays by their place in the list.
    scores: [...fromWindow, ...fromTracked].sort((a, b) => (b.pp ?? 0) - (a.pp ?? 0)),
  };
}
