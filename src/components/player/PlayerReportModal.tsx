import { AnimatePresence, motion } from "framer-motion";
import { Check, Search, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Trans, useLingui } from "@lingui/react/macro";

import { useAuth } from "../../lib/auth-context";
import { companellaRowToOsuScore } from "../../lib/companella-scores";
import {
  fetchLivePlayerSharedImportDirect, fetchLivePlayerSkillPlaysDirect, fetchLivePlayerSkillsDirect, type LivePlayerSkillPlay,
} from "../../lib/live-backend";
import { SongTitle } from "../../lib/original-titles";
import { getScore } from "../../lib/osu";
import { looksLikeLink, parsePlayLink, type LinkedPlay } from "../../lib/player-report-link";
import {
  PLAYER_REPORT_NOTE_MAX, PLAYER_REPORT_PLAYS_MAX, submitPlayerReport, type PlayerReportPlayRef, type PlayerReportReason,
} from "../../lib/player-reports";
import type { OsuScore } from "../../lib/types";
import { useBodyScrollLock } from "../../lib/use-body-scroll-lock";
import { avatarImageSrc } from "../ui/Avatar";
import { useShownNames } from "../ui/UsernameText";

/* Reporting a player, from their profile or from one of their replays: why,
   which plays, and a note. About plays only; what osu! shows of an account is
   osu!'s to moderate. */

const FIRST_PLAYS = 3;
const MORE_PLAYS = 10;
/** The backend lists this many of a keymode at most, best first. */
const PLAYS_READ = 200;

export interface ReportablePlay extends PlayerReportPlayRef {
  title: string;
  version: string | null;
  beatmapsetId: number | null;
  coverUrl: string | null;
  /** Its skill rating, when it is known. */
  rating: number | null;
  /** What the search looks through: title, artist, difficulty, mapper. */
  names?: string;
}

const keyOf = (play: PlayerReportPlayRef) => (play.importId ? `import:${play.importId}` : `osu:${play.scoreId}`);

function toReportable(play: LivePlayerSkillPlay): ReportablePlay[] {
  const importId = play.importId ?? play.companella?.importId;
  if (!importId && play.scoreId == null) return [];
  return [{
    ...(importId ? { importId } : { scoreId: play.scoreId! }),
    title: play.title, version: play.version, beatmapsetId: play.beatmapsetId, coverUrl: play.coverUrl,
    rating: play.overallRating > 0 ? play.overallRating : null,
    names: `${play.artist} ${play.title} ${play.version} ${play.creator ?? ""}`.toLowerCase(),
  }];
}

function scoreToReportable(score: OsuScore, source: PlayerReportPlayRef): ReportablePlay {
  return {
    ...source, title: score.beatmapset?.title ?? "", version: score.beatmap?.version ?? null,
    beatmapsetId: score.beatmapset?.id || null, coverUrl: score.beatmapset?.covers?.cover ?? null, rating: null,
  };
}

/** The play a link opens, or null when it is not one of this player's. */
async function readLinkedPlay(userId: number, { scoreId, importId, keyCount }: LinkedPlay): Promise<ReportablePlay | null> {
  if (keyCount) {
    // A link from the skills page: the rated play, which brings its rating.
    const page = await fetchLivePlayerSkillPlaysDirect(userId, keyCount, "Overall", { scoreId, importId, includeRejected: true }).catch(() => null);
    const play = [...(page?.items ?? []), ...(page?.rejected ?? [])].flatMap(toReportable)
      .find((entry) => (importId ? entry.importId === importId : entry.scoreId === scoreId));
    if (play) return play;
  }
  if (importId) {
    const row = await fetchLivePlayerSharedImportDirect(userId, importId);
    return row ? scoreToReportable(companellaRowToOsuScore(row), { importId }) : null;
  }
  const score = await getScore({ data: { scoreId: scoreId!, mode: "mania" } }).catch((error: unknown) => {
    if (error instanceof Error && error.message.includes("] 404 ")) return null;
    throw error;
  });
  if (!score || (score.user_id ?? score.user?.id) !== userId) return null;
  return scoreToReportable(score, { scoreId: score.id > 0 ? score.id : scoreId });
}

interface PlayerReportModalProps {
  userId: number;
  name: string;
  avatarUrl?: string;
  /** The play whose replay the report was opened from: listed first, picked. */
  play?: ReportablePlay | null;
  open: boolean;
  onClose: () => void;
}

export function PlayerReportModal({ open, onClose, ...props }: PlayerReportModalProps) {
  const { t } = useLingui();
  const rest = { ...props, name: useShownNames()(props.userId, props.name) };
  const [bodyLockActive, setBodyLockActive] = useState(false);
  const [busy, setBusy] = useState(false);

  const dismiss = useCallback(() => {
    if (!busy) onClose();
  }, [busy, onClose]);
  useEffect(() => {
    if (!open) return;
    // Above React's own listener and below the page's: the replay viewer under
    // the form takes Tab, Space and Escape from window.
    const onKey = (event: KeyboardEvent) => {
      event.stopPropagation();
      if (event.key === "Escape") dismiss();
    };
    const root = document.documentElement;
    root.addEventListener("keydown", onKey);
    return () => root.removeEventListener("keydown", onKey);
  }, [open, dismiss]);
  // So Tab starts inside the form.
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open) dialogRef.current?.focus({ preventScroll: true });
  }, [open]);
  useLayoutEffect(() => {
    if (open) setBodyLockActive(true);
  }, [open]);
  useBodyScrollLock(bodyLockActive);

  if (typeof document === "undefined") return null;
  return createPortal(
    <AnimatePresence onExitComplete={() => setBodyLockActive(false)}>
      {open && (
        <motion.div
          key="player-report"
          className="fixed inset-0 z-[120] flex items-center justify-center py-3 pl-3 sm:py-6 sm:pl-6 pr-[calc(0.75rem+var(--modal-scrollbar-compensation,0px))] sm:pr-[calc(1.5rem+var(--modal-scrollbar-compensation,0px))]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.12 }}
        >
          <div className="absolute inset-0 bg-black/85" onClick={dismiss} />
          <div
            ref={dialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label={t`Report ${rest.name}`}
            className="modal-card-mobile-safe relative isolate z-10 flex max-h-[calc(100dvh-1.5rem)] w-full max-w-[440px] flex-col overflow-hidden rounded-2xl bg-osu-b5 shadow-2xl outline-none sm:max-h-[calc(100dvh-3rem)]"
          >
            <ReportForm {...rest} busy={busy} setBusy={setBusy} onClose={onClose} onDismiss={dismiss} />
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

function ReportForm({ userId, name, avatarUrl, play: opened, busy, setBusy, onClose, onDismiss }: Omit<PlayerReportModalProps, "open"> & {
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onDismiss: () => void;
}) {
  const { t } = useLingui();
  const auth = useAuth();
  const [reason, setReason] = useState<PlayerReportReason | null>(null);
  const [picked, setPicked] = useState<Map<string, ReportablePlay>>(() => new Map(opened ? [[keyOf(opened), opened]] : []));
  // Plays found by a search, a link or the replay stay at the top of the list.
  const [pinned, setPinned] = useState<ReportablePlay[]>(() => (opened ? [opened] : []));
  const [note, setNote] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const signedIn = auth.viewer != null;

  const send = async () => {
    if (!reason || busy || (picked.size === 0 && !note.trim())) return;
    setBusy(true);
    setError(null);
    const result = await submitPlayerReport({
      data: {
        userId, reason, note: note.trim(),
        plays: [...picked.values()].map((entry) => (entry.importId ? { importId: entry.importId } : { scoreId: entry.scoreId })),
      },
    }).catch(() => ({ ok: false as const, reason: "failed" as const }));
    setBusy(false);
    if (result.ok) setSent(true);
    else {
      setError(result.reason === "signed_out" ? t`Your session ended. Sign in again to send this.`
        : t`The report could not be sent. Try again.`);
    }
  };
  const toggle = (entry: ReportablePlay) => setPicked((current) => {
    const next = new Map(current);
    if (!next.delete(keyOf(entry)) && next.size < PLAYER_REPORT_PLAYS_MAX) next.set(keyOf(entry), entry);
    return next;
  });
  const pin = useCallback((entry: ReportablePlay) => {
    setPinned((current) => (current.some((play) => keyOf(play) === keyOf(entry)) ? current : [entry, ...current]));
  }, []);
  const addLinked = useCallback((entry: ReportablePlay) => {
    pin(entry);
    setPicked((current) => (current.has(keyOf(entry)) || current.size >= PLAYER_REPORT_PLAYS_MAX ? current : new Map(current).set(keyOf(entry), entry)));
  }, [pin]);

  return (
    <>
      <div className="flex shrink-0 items-center gap-3 px-4 pb-3.5 pt-4 sm:px-5">
        <img src={avatarImageSrc(avatarUrl, userId)} alt="" className="h-11 w-11 shrink-0 rounded-xl bg-osu-b4 object-cover" />
        <h2 className="min-w-0 flex-1 truncate text-[19px] font-extrabold text-white"><Trans>Report {name}</Trans></h2>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t`Close`}
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-osu-f1 transition-colors cursor-pointer hover:bg-osu-b3/50 hover:text-white"
        >
          <X className="h-[18px] w-[18px]" strokeWidth={2.4} />
        </button>
      </div>

      {sent ? (
        <div className="px-4 pb-5 sm:px-5">
          <p className="text-[14px] text-osu-l2"><Trans>Report sent.</Trans></p>
          <button type="button" autoFocus onClick={onClose} className={`mt-4 ${SEND}`}><Trans>Done</Trans></button>
        </div>
      ) : !signedIn ? (
        <div className="px-4 pb-5 sm:px-5">
          <p className="text-[14px] text-osu-l2"><Trans>Sign in with osu! to report a player.</Trans></p>
          <a
            href={`/api/auth/osu?next=${encodeURIComponent(`${window.location.pathname}${window.location.search}`)}`}
            className={`mt-4 ${SEND}`}
          >
            <Trans>Sign in</Trans>
          </a>
        </div>
      ) : (
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <div className="min-h-0 flex-1 overflow-y-auto px-4 sm:px-5">
            <div role="radiogroup" aria-label={t`Reason`}>
              <ReasonRow label={t`Cheating`} checked={reason === "cheating"} onPick={() => setReason("cheating")} />
              <ReasonRow label={t`Plays that aren't theirs`} checked={reason === "not_theirs"} onPick={() => setReason("not_theirs")} />
            </div>
            {reason || opened ? (
              <PlayPicker
                userId={userId}
                name={name}
                listed={reason === "not_theirs"}
                fromReplay={opened != null}
                pinned={pinned}
                picked={picked}
                onToggle={toggle}
                onPin={pin}
                onLinked={addLinked}
              />
            ) : <div className="border-t border-white/[0.07]" />}
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value.slice(0, PLAYER_REPORT_NOTE_MAX))}
              disabled={busy}
              rows={3}
              aria-label={t`Why are you reporting this player?`}
              placeholder={t`Why are you reporting this player?`}
              className="mt-3 block w-full resize-none rounded-[10px] bg-osu-b4 px-3.5 py-2.5 text-[16px] text-osu-l1 outline-none placeholder:text-osu-f1 focus:ring-1 focus:ring-osu-pink/50 disabled:opacity-50 sm:text-[14px]"
            />
          </div>
          <div className="shrink-0 px-4 pb-4 pt-3 sm:px-5 sm:pb-5">
            {error ? <p role="alert" className="mb-2.5 text-[13px] font-semibold text-osu-red-light">{error}</p> : null}
            <button type="submit" disabled={!reason || busy || (picked.size === 0 && !note.trim())} className={SEND}>
              {busy ? <Trans>Sending…</Trans> : <Trans>Send report</Trans>}
            </button>
          </div>
        </form>
      )}
    </>
  );
}

const SEND = "flex h-11 w-full items-center justify-center rounded-full bg-osu-pink text-[15px] font-bold text-white transition cursor-pointer hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50";
const TEXT_BUTTON = "cursor-pointer text-[13px] font-semibold text-osu-pink-light hover:text-white";

function ReasonRow({ label, checked, onPick }: { label: string; checked: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onPick}
      className={`flex h-12 w-full cursor-pointer items-center justify-between gap-3 border-t border-white/[0.07] text-left text-[15px] font-semibold ${checked ? "text-white" : "text-osu-l1 hover:text-white"}`}
    >
      {label}
      <span className={`h-[22px] w-[22px] shrink-0 rounded-full ${checked ? "border-[7px] border-osu-pink bg-white" : "border-2 border-osu-f1"}`} />
    </button>
  );
}

/* A search through the best plays of every keymode, where a pasted link adds the play it
   opens. A report about the plays themselves also lists the highest rated, a
   few at a time, by keymode. */
function PlayPicker({ userId, name, listed, fromReplay, pinned, picked, onToggle, onPin, onLinked }: {
  userId: number;
  name: string;
  /** Whether the player's plays are listed before any search. */
  listed: boolean;
  /** Its play is known, so the list waits to be asked for. */
  fromReplay: boolean;
  pinned: ReportablePlay[];
  picked: Map<string, ReportablePlay>;
  onToggle: (play: ReportablePlay) => void;
  onPin: (play: ReportablePlay) => void;
  onLinked: (play: ReportablePlay) => void;
}) {
  const { t } = useLingui();
  const [keymodes, setKeymodes] = useState<number[] | null>(null);
  const [keyCount, setKeyCount] = useState<number | null>(null);
  const [plays, setPlays] = useState<Record<number, ReportablePlay[]>>({});
  const [shown, setShown] = useState(FIRST_PLAYS);
  const [wantsList, setWantsList] = useState(!fromReplay);
  const browsing = listed && wantsList;
  const [query, setQuery] = useState("");
  const [every, setEvery] = useState<{ plays: ReportablePlay[]; done: boolean }>({ plays: [], done: false });
  const [link, setLink] = useState<"idle" | "loading" | "none" | "missing" | "failed">("idle");

  const isLink = looksLikeLink(query);
  const words = useMemo(() => (isLink ? [] : query.trim().toLowerCase().split(/\s+/).filter(Boolean)), [isLink, query]);
  const searching = words.length > 0;
  const [readAll, setReadAll] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  if (searching && !readAll) setReadAll(true);
  const needsKeymodes = browsing || readAll;

  useEffect(() => {
    if (!needsKeymodes || keymodes) return;
    let cancelled = false;
    fetchLivePlayerSkillsDirect(userId)
      .then((skills) => {
        if (cancelled) return;
        const modes = [...skills.modes].sort((a, b) => b.analyzedPlays - a.analyzedPlays).map((mode) => mode.keyCount);
        const main = skills.mainKeyCount != null && modes.includes(skills.mainKeyCount) ? skills.mainKeyCount : modes[0] ?? null;
        setKeymodes(modes);
        setKeyCount(main);
      })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [needsKeymodes, keymodes, userId, attempt]);

  const loaded = keyCount == null ? undefined : plays[keyCount];
  useEffect(() => {
    if (!browsing || keyCount == null || loaded) return;
    const controller = new AbortController();
    fetchLivePlayerSkillPlaysDirect(userId, keyCount, "Overall", { limit: PLAYS_READ, signal: controller.signal })
      .then((page) => setPlays((current) => ({ ...current, [keyCount]: page.items.flatMap(toReportable) })))
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [browsing, userId, keyCount, loaded, attempt]);

  // Every keymode, read once on the first search and shown as it arrives.
  useEffect(() => {
    if (!readAll || !keymodes) return;
    const controller = new AbortController();
    const read = async () => {
      for (const mode of keymodes) {
        const page = await fetchLivePlayerSkillPlaysDirect(userId, mode, "Overall", {
          limit: PLAYS_READ, includeRejected: true, signal: controller.signal,
        }).catch(() => null);
        if (controller.signal.aborted) return;
        if (!page) return setFailed(true);
        const found = [...page.items, ...(page.rejected ?? [])].flatMap(toReportable);
        setEvery((current) => ({ plays: [...current.plays, ...found], done: false }));
      }
      setEvery((current) => ({ ...current, done: true }));
    };
    setEvery({ plays: [], done: false });
    void read();
    return () => controller.abort();
  }, [readAll, keymodes, userId, attempt]);

  useEffect(() => {
    setLink("idle");
    if (!isLink) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const linked = parsePlayLink(query);
      if (!linked) return setLink("none");
      setLink("loading");
      readLinkedPlay(userId, linked)
        .then((play) => {
          if (cancelled) return;
          if (!play) return setLink("missing");
          onLinked(play);
          setQuery("");
        })
        .catch(() => { if (!cancelled) setLink("failed"); });
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [isLink, query, userId, onLinked]);

  const matches = useMemo(() => {
    if (!searching) return [];
    const seen = new Set<string>();
    return every.plays.filter((play) => {
      if (seen.has(keyOf(play)) || !words.every((word) => play.names?.includes(word))) return false;
      seen.add(keyOf(play));
      return true;
    }).sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  }, [every.plays, searching, words]);

  const pinnedKeys = new Set(pinned.map(keyOf));
  // With no list under it, everything picked stays in view.
  const top = browsing ? pinned : [...pinned, ...[...picked.values()].filter((play) => !pinnedKeys.has(keyOf(play)))];
  const rows = searching ? matches : browsing ? (loaded ?? []).filter((play) => !pinnedKeys.has(keyOf(play))) : [];
  const waiting = searching ? matches.length === 0 && !every.done : browsing && (keymodes == null || (keyCount != null && !loaded));
  const loading = waiting && !failed;
  const pick = (play: ReportablePlay) => {
    if (searching ? !picked.has(keyOf(play)) : !browsing) onPin(play);
    onToggle(play);
  };
  const message = link === "none" ? t`This link doesn't open a play.`
    : link === "missing" ? t`This play isn't on ${name}'s profile.`
    : link === "failed" ? t`Could not load this score.`
    : searching && every.done && matches.length === 0 ? t`No plays found. Try pasting the score's link.` : null;

  return (
    <fieldset className="min-w-0 border-t border-white/[0.07] pt-3.5">
      <div className="flex items-baseline justify-between gap-3 pb-1 text-[13px] font-semibold text-osu-f1">
        <legend className="contents">{t`Any specific play(s)?`}</legend>
        {picked.size > 0 ? <span className="tabular-nums text-osu-pink-light"><Trans>{picked.size} picked</Trans></span> : null}
      </div>
      <div className="relative mb-1.5 mt-1">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-osu-f1" strokeWidth={2.4} aria-hidden="true" />
        <input
          type="text"
          value={query}
          onChange={(event) => { setQuery(event.target.value); setShown(FIRST_PLAYS); }}
          // Enter would send the report.
          onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }}
          autoComplete="off"
          aria-label={t`Search or paste a score link`}
          placeholder={t`Search or paste a score link`}
          className="block h-10 w-full rounded-[10px] bg-osu-b4 pl-10 pr-10 text-[16px] text-osu-l1 outline-none placeholder:text-osu-f1 focus:ring-1 focus:ring-osu-pink/50 sm:text-[14px]"
        />
        {query ? (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label={t`Clear search`}
            className="absolute right-1.5 top-1/2 grid h-7 w-7 -translate-y-1/2 cursor-pointer place-items-center rounded-full text-osu-f1 hover:text-white"
          >
            <X className="h-4 w-4" strokeWidth={2.4} />
          </button>
        ) : null}
      </div>
      {browsing && !searching && !isLink && keymodes && keymodes.length > 1 ? (
        <div className="flex flex-wrap gap-1 pb-1.5 pt-1">
          {keymodes.map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={mode === keyCount}
              onClick={() => { setKeyCount(mode); setShown(FIRST_PLAYS); }}
              className={`cursor-pointer rounded-full px-3 py-1 text-[13px] font-semibold ${mode === keyCount ? "bg-osu-b3 text-white" : "text-osu-f1 hover:text-white"}`}
            >
              {mode}K
            </button>
          ))}
        </div>
      ) : null}
      {message ? <p role="status" className="py-2 text-[13px] text-osu-l2">{message}</p> : null}
      {waiting && failed && !isLink ? (
        <p role="alert" className="flex gap-2.5 py-2 text-[13px] text-osu-l2">
          <Trans>Could not load the plays.</Trans>
          <button type="button" onClick={() => { setFailed(false); setAttempt((current) => current + 1); }} className={TEXT_BUTTON}><Trans>Retry</Trans></button>
        </p>
      ) : null}
      {searching || isLink ? null : top.map((play) => (
        <PlayRow key={keyOf(play)} play={play} checked={picked.has(keyOf(play))} onToggle={() => pick(play)} />
      ))}
      {isLink ? (link === "loading" ? <PlaySkeleton /> : null)
        : loading ? Array.from({ length: FIRST_PLAYS }, (_, index) => <PlaySkeleton key={index} />)
        : rows.slice(0, shown).map((play) => (
          <PlayRow key={keyOf(play)} play={play} checked={picked.has(keyOf(play))} onToggle={() => pick(play)} />
        ))}
      {!isLink && (rows.length > shown || (listed && !wantsList && !searching)) ? (
        <button
          type="button"
          onClick={() => (rows.length > shown ? setShown((current) => current + MORE_PLAYS) : setWantsList(true))}
          className={`py-2 ${TEXT_BUTTON}`}
        >
          <Trans>Show more plays</Trans>
        </button>
      ) : null}
    </fieldset>
  );
}

function PlaySkeleton() {
  return (
    <div className="flex items-center gap-3 py-1.5">
      <span className="h-[22px] w-[22px] shrink-0" />
      <span className="skeleton-pulse h-10 w-16 shrink-0 rounded-md" />
      <span className="skeleton-pulse h-4 w-2/5 rounded" />
    </div>
  );
}

function PlayRow({ play, checked, onToggle }: { play: ReportablePlay; checked: boolean; onToggle: () => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 py-1.5">
      <input type="checkbox" checked={checked} onChange={onToggle} className="peer sr-only" />
      <span className={`grid h-[22px] w-[22px] shrink-0 place-items-center rounded-md border-2 peer-focus-visible:ring-2 peer-focus-visible:ring-white/70 ${checked ? "border-osu-pink bg-osu-pink" : "border-osu-f1"}`}>
        {checked ? <Check className="h-3.5 w-3.5 text-white" strokeWidth={4} aria-hidden="true" /> : null}
      </span>
      <span className="h-10 w-16 shrink-0 overflow-hidden rounded-md bg-osu-b3/40">
        {play.coverUrl ? <img src={play.coverUrl} alt="" loading="lazy" className="h-full w-full object-cover" onError={(event) => { event.currentTarget.style.display = "none"; }} /> : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-semibold text-white"><SongTitle beatmapsetId={play.beatmapsetId} title={play.title} /></span>
        {play.version ? <span className="block truncate text-[12px] text-osu-f1">{play.version}</span> : null}
      </span>
      {play.rating != null ? <span className="shrink-0 text-[17px] font-extrabold tabular-nums text-white">{play.rating.toFixed(2)}</span> : null}
    </label>
  );
}
