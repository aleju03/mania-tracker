import { useEffect, useState } from "react";
import { Trans, useLingui } from "@lingui/react/macro";

import { Skeleton } from "#/components/ui/LoadingSkeleton";
import { fetchBacklog, saveBacklog } from "#/lib/changelog-backlog";

export type BacklogState = string[] | null | "failed";

/** The Backlog, read each time the changelog opens: null while loading, "failed" when it could not be read. */
export function useBacklog(open: boolean): { items: BacklogState; setItems: (items: string[]) => void; retry: () => void } {
  const [items, setItems] = useState<BacklogState>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!open) return;
    let live = true;
    // What an earlier read got stays up while this one runs, and if it fails.
    const settle = (list: string[] | null) => {
      if (live) setItems((current) => list ?? (Array.isArray(current) ? current : "failed"));
    };
    setItems((current) => (current === "failed" ? null : current));
    fetchBacklog().then(settle, () => settle(null));
    return () => {
      live = false;
    };
  }, [open, attempt]);
  return { items, setItems, retry: () => setAttempt((value) => value + 1) };
}

const BUTTON = "cursor-pointer rounded-full px-3.5 py-1.5 text-[12px] font-bold transition-[filter] hover:brightness-110 disabled:cursor-default disabled:opacity-50";

/** The Backlog in the changelog's reader. The owner can edit it as text, a line per item. */
export function ChangelogBacklog({ items, onSaved, onRetry, canEdit }: { items: BacklogState; onSaved: (items: string[]) => void; onRetry: () => void; canEdit: boolean }) {
  const { t } = useLingui();
  const [draft, setDraft] = useState<string | null>(null);
  const [phase, setPhase] = useState<"idle" | "saving" | "failed">("idle");
  const loaded = Array.isArray(items);

  const save = async () => {
    if (draft === null || phase === "saving") return;
    setPhase("saving");
    try {
      onSaved(await saveBacklog({ data: { items: draft.split("\n") } }));
      setDraft(null);
      setPhase("idle");
    } catch {
      setPhase("failed");
    }
  };

  return (
    <section className="scroll-slim absolute inset-0 overflow-y-auto overscroll-contain bg-osu-b4 px-4 py-5 md:px-8 md:py-7">
      <div className="flex items-center gap-2">
        <h2 className="mr-auto text-[21px] font-bold leading-tight text-white md:text-[26px]"><Trans context="changelog">Backlog</Trans></h2>
        {canEdit && loaded && draft === null ? (
          <button type="button" onClick={() => setDraft(items.join("\n"))} className={`${BUTTON} bg-osu-b3 text-osu-c2`}><Trans>Edit</Trans></button>
        ) : null}
        {draft !== null ? (
          <>
            <button
              type="button"
              onClick={() => {
                setDraft(null);
                setPhase("idle");
              }}
              className={`${BUTTON} bg-osu-b3 text-osu-c2`}
            >
              <Trans>Cancel</Trans>
            </button>
            <button type="button" disabled={phase === "saving"} onClick={() => void save()} className={`${BUTTON} bg-osu-pink text-white`}><Trans>Save</Trans></button>
          </>
        ) : null}
      </div>
      {draft !== null ? (
        <>
          <textarea
            autoFocus
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            aria-label={t`One item per line`}
            placeholder={t`One item per line`}
            rows={Math.max(8, draft.split("\n").length + 1)}
            className="mt-4 w-full resize-none rounded-lg bg-osu-b6/60 px-3 py-2.5 text-[15px] leading-loose text-white outline-none placeholder:text-osu-f1 max-md:text-[16px]"
          />
          {phase === "failed" ? (
            <p className="mt-2 text-[13px] text-osu-red-light"><Trans>Couldn't save. The limit is 30 lines of 120 characters.</Trans></p>
          ) : null}
        </>
      ) : loaded ? (
        <ul className="mt-2 text-[14.5px] leading-relaxed text-osu-c2/90 md:text-[15px]">
          {items.map((item) => <li key={item} className="py-1.5">{item}</li>)}
        </ul>
      ) : items === "failed" ? (
        <div className="mt-3 text-[13px] text-osu-f1">
          <p><Trans>The backlog couldn't load.</Trans></p>
          <button type="button" onClick={onRetry} className="mt-2 cursor-pointer font-semibold text-osu-pink hover:text-osu-pink-light"><Trans>Try again</Trans></button>
        </div>
      ) : (
        <div className="mt-4 space-y-3" aria-hidden="true">
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-4 w-2/5" />
        </div>
      )}
    </section>
  );
}
