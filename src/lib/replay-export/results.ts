// The score screen at the end of an export: when it starts, how long it
// stays, and what the runner needs to draw it. Pure numbers and types; the
// drawing lives in `components/replay/results-video.tsx`, loaded on demand.

import type { ReplayRendererLike } from "../replay-types";
import type { ReplayExportResultsContent } from "../../components/replay/results-video";

export type ReplayExportResultsScreen = "stable" | "lazer";

/**
 * Stable leaves gameplay this long (real time) after the chart's last note
 * ends, measured off an in-game replay.
 */
export const STABLE_OUTRO_AFTER_LAST_NOTE_MS = 330;
/**
 * Player.RESULTS_DISPLAY_DELAY (1000 ms) less the miss-window tail the
 * renderer already runs past the last judgement.
 */
export const LAZER_RESULTS_DISPLAY_DELAY_MS = 700;

/**
 * Output seconds of each score screen: its way in, then about a second of
 * the finished screen. A player holds the last frame, so the video does not
 * have to. Stable's ranking is fully in 2.56 s after gameplay; lazer's last
 * counter stops moving about 3.7 s after the screen opens.
 */
const RESULTS_SECONDS: Record<ReplayExportResultsScreen, number> = { stable: 3.5, lazer: 5 };
/** The song fades out over the end of the score screen. */
export const RESULTS_SONG_FADE_SECONDS = 1.5;

export type ReplayExportResultsSpec = {
  screen: ReplayExportResultsScreen;
  /** Source time gameplay gives way to the score screen. */
  startMs: number;
  /** Output seconds after that. */
  seconds: number;
};

/** The score screen's place in an export, or null when the range stops before the play ends. */
export function planExportResults(input: {
  screen: ReplayExportResultsScreen;
  range: { startMs: number; endMs: number };
  notesEndMs: number;
  durationMs: number;
  /** Effective playback rate: the outro is timed in real time. */
  rate: number;
}): ReplayExportResultsSpec | null {
  const { screen, range, notesEndMs, durationMs, rate } = input;
  const outroMs = Math.min(durationMs, notesEndMs > 0 ? notesEndMs + STABLE_OUTRO_AFTER_LAST_NOTE_MS * rate : durationMs);
  if (range.endMs < outroMs - 1) return null;
  const startMs = screen === "stable" ? outroMs : durationMs;
  if (startMs <= range.startMs) return null;
  return { screen, startMs, seconds: RESULTS_SECONDS[screen] };
}

/** The score screen's contents, read off the export's own renderer. */
export type ReplayExportResultsSource = {
  /**
   * Called with the export renderer sitting at the end of the play. Anything
   * read from it has to be read before the first await: the renderer goes
   * back to the start of the range right after.
   */
  load: (renderer: ReplayRendererLike) => Promise<ReplayExportResultsContent | null>;
};
