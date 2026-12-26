import type { I18n } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import type { LivePlayerSkillPlay } from "../../lib/live-backend";
import type { MapDetailPlayContext } from "../maps/MapDetailModal";
import { sentThrough as sentThroughOf } from "../ui/CompanellaMark";

type ReplayTarget = { scoreId: number } | { importId: string };

/** Where a skill play's replay opens: an osu! play by its score id, an import by its import id. Null when there is none to watch. */
export function skillPlayReplayTarget(play: Pick<LivePlayerSkillPlay, "scoreId" | "score" | "companella">): ReplayTarget | null {
  if (play.companella?.replay) return { importId: play.companella.importId };
  return play.scoreId != null && play.score?.hasReplay === true ? { scoreId: play.scoreId } : null;
}

/** An import's source line on its card, as the Recent tab's card shows it: the client it was played on and the app that sent it. */
export function skillPlayImportSource(i18n: I18n, play: Pick<LivePlayerSkillPlay, "companella">): Pick<MapDetailPlayContext, "sourceLabel" | "sentThrough" | "replayImportId"> {
  const mark = play.companella;
  if (!mark) return {};
  const app = sentThroughOf(mark.app, true);
  return {
    sourceLabel: mark.client === "etterna"
      ? i18n._(msg`played on Etterna`)
      : mark.client === "stable" ? i18n._(msg`played on Stable`) : i18n._(msg`played on Lazer`),
    sentThrough: app && mark.imported ? { ...app, later: true } : app,
    ...(mark.replay ? { replayImportId: mark.importId } : {}),
  };
}
