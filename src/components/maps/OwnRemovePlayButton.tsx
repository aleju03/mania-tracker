import { createContext, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLingui } from "@lingui/react/macro";

import { removeMyTrackedScores, type MyDataTrackedPlay } from "../../lib/my-data";
import { RemovePlaysSheet } from "../me/RemovePlaysSheet";

// Lists keep the row until the skill recompute lands, so a card reopened from
// one still says the play is gone.
const removedImports = new Set<string>();

/** What holding the button runs. Only /dev/remove-play-preview swaps it, for one that removes nothing. */
export const RemoveOwnPlayContext = createContext((importId: string): Promise<{ ok: boolean }> =>
  removeMyTrackedScores({ data: { scoreIdentities: [`companella:${importId}`] } }));

/**
 * The score card's Remove, for the player whose play it is: the same removal as
 * My Stats, one play an app sent. The button only opens the sheet; the play
 * goes once the sheet's own button has been held.
 */
export function OwnRemovePlayButton({ importId, title, covers, hidden, onRemoved }: {
  importId: string;
  /** The map, so the sheet says which play is leaving. */
  title: string;
  covers?: { list?: string; cover?: string } | null;
  hidden: boolean;
  onRemoved?: (importId: string) => void;
}) {
  const { t } = useLingui();
  const removePlay = useContext(RemoveOwnPlayContext);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removed, setRemoved] = useState(() => removedImports.has(importId));
  const busyRef = useRef(busy);
  busyRef.current = busy;

  // Escape answers the sheet and stops there; the card under it listens too.
  useEffect(() => {
    if (!asking) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopImmediatePropagation();
      if (!busyRef.current) setAsking(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [asking]);

  const remove = async () => {
    setBusy(true);
    setError(null);
    const result = await removePlay(importId).catch(() => ({ ok: false }));
    setBusy(false);
    if (!result.ok) return setError(t`Couldn't remove this play right now. Try again in a moment.`);
    removedImports.add(importId);
    setRemoved(true);
    setAsking(false);
    onRemoved?.(importId);
  };

  return (
    <>
      <button
        type="button"
        disabled={removed}
        onClick={() => {
          setError(null);
          setAsking(true);
        }}
        className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-osu-red/10 px-3 py-2 text-[12px] font-semibold text-osu-red-light hover:bg-osu-red/20 transition-colors cursor-pointer disabled:cursor-default disabled:opacity-50 disabled:hover:bg-osu-red/10 sm:justify-start sm:px-3 ${hidden ? "invisible" : ""}`}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5" aria-hidden="true">
          <path d="M4 7h16" />
          <path d="M9 7V4h6v3" />
          <path d="m6 7 1 13h10l1-13" />
        </svg>
        {removed ? t`Removed` : t`Remove`}
      </button>
      {/* Out of the card, whose own layer would trap a fixed sheet, and above it. */}
      {asking ? createPortal(
        <div className="relative z-[140]">
          <RemovePlaysSheet
            kind="play"
            plays={[{ beatmapset: { covers } } as unknown as MyDataTrackedPlay]}
            count={1}
            playerName={title}
            busy={busy}
            error={error}
            onRemove={() => void remove()}
            onClose={() => setAsking(false)}
          />
        </div>,
        document.body,
      ) : null}
    </>
  );
}
