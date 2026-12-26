import { msg } from "@lingui/core/macro";

/** Browse tabs that survive in the URL ("player" is the default, so it doesn't). */
export type ReplayBrowseTab = "beatmap" | "side-by-side" | "upload";

export function isReplayBrowseTab(value: unknown): value is ReplayBrowseTab {
  return value === "beatmap" || value === "side-by-side" || value === "upload";
}
export const REPLAY_LANDING_SEO_TITLE = msg`osu!mania replay viewer`;
// The English original of the title above: the landing card's R2 key is
// derived from it, so every locale shares the one English card.
export const REPLAY_LANDING_OG_TITLE = "osu!mania replay viewer";
export const REPLAY_LANDING_SEO_DESCRIPTION =
  msg`Watch osu!mania replays in your browser.`;
