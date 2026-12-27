import { useEffect, useState } from "react";
import { useLingui } from "@lingui/react/macro";

import { useAuth } from "../../lib/auth-context";
import { getMySkillChoices, type MyDanMinimum } from "../../lib/skill-privacy";
import { DanMinimumGrid } from "./DanMinimumGrid";

/* Waits before each retry of the first read, ms. */
const LOAD_RETRIES_MS = [1_500, 4_000, 10_000];

/* The lowest accuracy that counts toward each of the signed-in player's dans. */
export function SkillChoicesSetting({ keyCounts }: {
  /** The keymodes the player is rated in, null until known. */
  keyCounts: number[] | null;
}) {
  const { t } = useLingui();
  const viewerId = useAuth().viewer?.id ?? null;
  const [dans, setDans] = useState<MyDanMinimum[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    if (viewerId == null) return;
    let cancelled = false;
    let timer = 0;
    const attempt = (tries: number) => {
      void getMySkillChoices()
        .catch(() => ({ ok: false as const }))
        .then((result) => {
          if (cancelled) return;
          if (result.ok) setDans(result.dans);
          else if (tries < LOAD_RETRIES_MS.length) timer = window.setTimeout(() => attempt(tries + 1), LOAD_RETRIES_MS[tries]);
          else setLoadFailed(true);
        });
    };
    attempt(0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [viewerId]);

  if (viewerId == null) return null;

  // A keymode they are not rated in shows only while it has a minimum to undo.
  const shown = (dans ?? []).filter(({ keyCount }) => keyCounts == null || keyCounts.includes(keyCount)
    || dans?.some((dan) => dan.keyCount === keyCount && dan.minAccuracy != null));
  if (dans != null && shown.length === 0) return null;
  // Under the control, so nothing moves when it shows.
  const note = failed
    ? t`Could not save that. Try again in a bit.`
    : dans != null
      ? null
      : loadFailed
        ? t`Could not load this. Close and reopen settings to try again.`
        : t`Loading…`;

  return (
    <div>
      <div className="text-[12px] font-semibold text-osu-l1">{t`Minimum accuracy for dans`}</div>
      {dans != null ? <DanMinimumGrid dans={shown} onFailed={setFailed} /> : null}
      {note ? (
        <div className={`mt-1.5 text-[11px] ${failed || loadFailed ? "text-osu-red" : "text-osu-f1"}`}>{note}</div>
      ) : null}
    </div>
  );
}
