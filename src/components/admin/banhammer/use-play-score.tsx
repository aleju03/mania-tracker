import { useEffect, useRef, useState, type ReactNode } from "react";

import { companellaRowToOsuScore } from "../../../lib/companella-scores";
import { fetchLivePlayerSharedImportDirect } from "../../../lib/live-backend";
import { getScore } from "../../../lib/osu";
import type { OsuScore } from "../../../lib/types";
import { ScorePlayDetailModal } from "../../player/ScorePlayDetailModal";
import { showAdminToast } from "../AdminToasts";

export interface PlayScoreRef {
  /** "import:<id>" or "osu:<score id>". */
  playKey: string;
  /** The id osu! has the play under, when it is not the key's own. */
  scoreId?: number | null;
}

async function loadScore(userId: number, { playKey, scoreId }: PlayScoreRef): Promise<OsuScore | null> {
  const id = playKey.slice(playKey.indexOf(":") + 1);
  if (playKey.startsWith("import:")) {
    const row = await fetchLivePlayerSharedImportDirect(userId, id);
    return row ? companellaRowToOsuScore(row) : null;
  }
  const score = await getScore({ data: { scoreId: scoreId ?? Number(id), mode: "mania" } });
  // A stable id can be another player's solo score.
  return score && (score.user_id ?? score.user?.id) === userId ? score : null;
}

/** Opens a play's score card over the page it was clicked on. */
export function usePlayScore(userId: number, username: string): {
  /** The play being read, until its card opens. */
  opening: string | null;
  openScore: (play: PlayScoreRef) => void;
  modal: ReactNode;
} {
  const [opening, setOpening] = useState<string | null>(null);
  const [score, setScore] = useState<OsuScore | null>(null);
  // Only the last play clicked opens, and none once the player is left.
  const request = useRef(0);
  useEffect(() => () => { request.current += 1; }, []);

  const openScore = (play: PlayScoreRef) => {
    const mine = ++request.current;
    setOpening(play.playKey);
    loadScore(userId, play)
      .then((found) => {
        if (mine !== request.current) return;
        if (found) setScore(found);
        else showAdminToast("This score is no longer available.", "error");
      })
      .catch((cause: unknown) => {
        if (mine !== request.current) return;
        const missing = cause instanceof Error && cause.message.includes("404");
        showAdminToast(missing ? "This score is no longer available." : "Could not load this score.", "error");
      })
      .finally(() => { if (mine === request.current) setOpening(null); });
  };

  return {
    opening,
    openScore,
    modal: score ? <ScorePlayDetailModal score={score} username={username} onClose={() => setScore(null)} /> : null,
  };
}
