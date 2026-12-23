import { useCallback, useEffect, useRef, useState } from "react";
import { Pause, Play, X } from "lucide-react";
import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";

import { changeMyImport, fetchMyImportProgress, type MyImportProgress } from "../../lib/my-data";
import { CompanellaMark } from "../ui/CompanellaMark";
import { ConfirmModal } from "../ui/ConfirmModal";
import { FALLBACK_COVER_URL } from "../player/ScoreRows";

const POLL_MS = 10_000;
/** With nothing under way, how often to look for an import that started meanwhile. */
const IDLE_POLL_MS = 60_000;

/** The viewer's import while the server works through it. `onAdded` runs when plays joined the list for the first time, and at the end. */
export function useImportProgress(onAdded: () => void) {
  const [progress, setProgress] = useState<MyImportProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const last = useRef<MyImportProgress | null>(null);
  const request = useRef(0);
  const added = useRef(onAdded);
  added.current = onAdded;

  const take = useCallback((next: MyImportProgress | null) => {
    const before = last.current;
    last.current = next;
    setProgress(next);
    if (before && (!next || (before.done === 0 && next.done > 0))) added.current();
  }, []);

  const active = progress != null;
  useEffect(() => {
    let live = true;
    const read = async () => {
      if (document.visibilityState === "hidden") return;
      const mine = ++request.current;
      const next = await fetchMyImportProgress().catch(() => undefined);
      // A pause pressed meanwhile has the newer answer.
      if (live && mine === request.current && next !== undefined) take(next);
    };
    void read();
    const timer = window.setInterval(() => void read(), active ? POLL_MS : IDLE_POLL_MS);
    const onVisible = () => void read();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      live = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [active, take]);

  const change = useCallback(async (action: "pause" | "resume" | "cancel") => {
    const mine = ++request.current;
    setBusy(true);
    setFailed(false);
    const next = await changeMyImport({ data: { action } }).catch(() => undefined);
    setBusy(false);
    setFailed(next === undefined);
    if (next !== undefined && mine === request.current) take(next);
    return next !== undefined;
  }, [take]);

  return { progress, busy, failed, change };
}

/** The first row of the imported plays while more are on their way: it fills up as they are added. */
export function ImportProgressRow({ progress, covers, busy, failed, onChange }: {
  progress: MyImportProgress;
  /** Up to three covers of plays in the list, the newest first. */
  covers: string[];
  busy: boolean;
  failed: boolean;
  onChange: (action: "pause" | "resume" | "cancel") => Promise<boolean>;
}) {
  const { t } = useLingui();
  const [asking, setAsking] = useState(false);
  const { done, total, paused, minutesLeft } = progress;
  const percent = Math.min(99, Math.floor((done / Math.max(1, total)) * 100));
  const doneText = done.toLocaleString("en-US");
  const totalText = total.toLocaleString("en-US");
  const hours = minutesLeft == null ? 0 : Math.round(minutesLeft / 60);
  const left = paused ? t`paused` : minutesLeft == null ? null : minutesLeft < 60 ? t`${minutesLeft} min left` : t`${hours} h left`;
  const button = "flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors cursor-pointer hover:bg-white/[0.07] hover:text-white disabled:cursor-default disabled:opacity-50";
  return (
    <>
      <div className="relative flex items-center gap-2 overflow-hidden rounded-xl bg-osu-b4 px-2 py-2 sm:gap-3 sm:px-3">
        <div
          role="progressbar"
          aria-label={t`Importing your plays`}
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          className={`absolute inset-y-0 left-0 bg-osu-pink/20 transition-[width,opacity] duration-700 ${paused ? "opacity-50" : ""}`}
          style={{ width: `${percent}%` }}
        />
        <div className="relative h-10 w-16 shrink-0 sm:h-12 sm:w-20" aria-hidden>
          {covers.length === 3 ? covers.map((cover, index) => (
            <img
              key={index}
              src={cover}
              alt=""
              onError={(event) => {
                if (!event.currentTarget.src.endsWith(FALLBACK_COVER_URL)) event.currentTarget.src = FALLBACK_COVER_URL;
              }}
              className="absolute rounded-md object-cover ring-2 ring-osu-b4"
              style={{ zIndex: 3 - index, right: `${index * 17}%`, top: `${index * 9}%`, height: `${100 - index * 18}%`, width: "66%" }}
            />
          )) : (
            <span className="flex h-full w-full items-center justify-center rounded-md bg-osu-b3/45"><CompanellaMark app="mania-bridge" imported className="h-6 w-6" /></span>
          )}
        </div>
        <div className="relative min-w-0 flex-1">
          <div className="truncate text-xs font-semibold text-white sm:text-sm">{paused ? t`Import paused` : t`Importing your plays`}</div>
          <div className="mt-0.5 truncate text-[11px] tabular-nums text-osu-l2 sm:text-[12px]">
            {failed ? <span className="text-osu-red-light">{t`That didn't go through. Try again in a moment.`}</span> : t`${doneText} of ${totalText}`}
          </div>
        </div>
        <div className="relative shrink-0 text-right">
          <div className="text-lg font-black leading-none tabular-nums text-osu-pink-light sm:text-xl">{percent}%</div>
          {left ? <div className="mt-1 text-[11px] uppercase leading-none tabular-nums text-osu-f1">{left}</div> : null}
        </div>
        <div className="relative flex shrink-0 items-center text-osu-l2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void onChange(paused ? "resume" : "pause")}
            aria-label={paused ? t`Resume the import` : t`Pause the import`}
            title={paused ? t`Resume the import` : t`Pause the import`}
            className={button}
          >
            {paused ? <Play className="h-4 w-4 fill-current" /> : <Pause className="h-4 w-4 fill-current" strokeWidth={0} />}
          </button>
          <button type="button" disabled={busy} onClick={() => setAsking(true)} aria-label={t`Cancel the import`} title={t`Cancel the import`} className={button}>
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
      {asking ? (
        <ConfirmModal
          title={t`Cancel the import?`}
          body={t`${plural(total - done, { one: "# play is", other: "# plays are" })} still waiting and won't be imported. The ones already imported stay. You can send the rest again from Hashi.`}
          confirmLabel={t`Cancel the import`}
          cancelLabel={t`Go back`}
          danger
          onConfirm={() => {
            setAsking(false);
            void onChange("cancel");
          }}
          onClose={() => setAsking(false)}
        />
      ) : null}
    </>
  );
}
