import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import {
  getBanhammerCase,
  type BanhammerAction,
  type BanhammerCase,
  type BanhammerCaseKey,
  type BanhammerDetail,
  type BanhammerPlay,
} from "../../../lib/banhammer";
import { DAN_DISPLAY_OFFSET } from "../../../lib/dan-images";
import { formatAccuracy, formatTimeAgo } from "../../../lib/format";
import { CountryFlag } from "../../ui/CountryFlag";
import { Skeleton } from "../../ui/LoadingSkeleton";
import { ModBadge } from "../../ui/ModBadge";
import { BanDialog } from "./BanDialog";
import { HistoryChart } from "./HistoryChart";
import { usePlayScore } from "./use-play-score";

const PLAYS_SHOWN = 10;
export const ACTION = "flex-1 cursor-pointer whitespace-nowrap rounded-[10px] px-2 py-3.5 text-[15px] font-semibold transition-[filter] duration-[120ms] hover:brightness-110 disabled:cursor-default disabled:opacity-50 sm:py-4 sm:text-[16px]";
export const STEP = "grid h-9 w-9 cursor-pointer place-items-center rounded-full text-osu-c2 hover:bg-white/10 disabled:cursor-default disabled:opacity-30";

const showDan = (value: number) => value + DAN_DISPLAY_OFFSET;

/* A case's plays take the backend a moment to read, so the next player's are
   read while this one is open. Kept briefly: a decision elsewhere can change them. */
const DETAIL_TTL_MS = 2 * 60_000;
const details = new Map<string, { at: number; promise: Promise<BanhammerDetail> }>();
const detailKey = ({ userId, source, keyCount, side }: BanhammerCaseKey) => `${userId}:${source}:${keyCount}:${side}`;
function loadDetail(key: BanhammerCaseKey, fresh = false): Promise<BanhammerDetail> {
  const id = detailKey(key);
  const held = details.get(id);
  if (held && !fresh && Date.now() - held.at < DETAIL_TTL_MS) return held.promise;
  const { userId, source, keyCount, side } = key;
  const promise = getBanhammerCase({ data: { userId, source, keyCount, side } });
  details.set(id, { at: Date.now(), promise });
  promise.catch(() => details.delete(id));
  return promise;
}
const showRating = (value: number) => value;

/* One player at a time: what was flagged, against everything else they have
   played there, over the three things to do about it. */
export function CaseView({ entry, position, total, next, busy, onStep, onList, onDecide }: {
  entry: BanhammerCase;
  position: number;
  total: number;
  /** The player after this one, read ahead. */
  next?: BanhammerCaseKey;
  busy: boolean;
  onStep: (by: 1 | -1) => void;
  onList: () => void;
  onDecide: (action: BanhammerAction, playKeys?: string[]) => void;
}) {
  const [detail, setDetail] = useState<BanhammerDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unpicked, setUnpicked] = useState<Set<string>>(new Set());
  const [showAll, setShowAll] = useState(false);
  const [banning, setBanning] = useState(false);
  const { userId, source, keyCount, side } = entry;
  const { opening, openScore, modal } = usePlayScore(userId, entry.username);

  const load = useCallback(() => {
    let cancelled = false;
    setError(null);
    loadDetail({ userId, source, keyCount, side })
      .then((next) => { if (!cancelled) setDetail(next); })
      .catch((cause) => { if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause)); });
    return () => { cancelled = true; };
  }, [userId, source, keyCount, side]);
  useEffect(() => load(), [load]);
  useEffect(() => {
    if (!detail || !next) return;
    void loadDetail(next).catch(() => undefined);
  }, [detail, next]);
  // Decided: what was read for it is spent.
  useEffect(() => () => { details.delete(detailKey({ userId, source, keyCount, side })); }, [userId, source, keyCount, side]);

  const isImport = source === "import";
  const show = isImport ? showDan : showRating;
  const flagged = useMemo(() => (detail?.plays ?? []).flatMap((play) => {
    const at = Date.parse(play.playedAt ?? "");
    return Number.isFinite(at) ? [{ key: play.playKey, at, value: play.value }] : [];
  }), [detail]);
  const picked = (detail?.plays ?? []).filter((play) => !unpicked.has(play.playKey)).map((play) => play.playKey);
  const cover = detail?.plays.find((play) => play.beatmapsetId)?.beatmapsetId;
  const plays = showAll ? detail?.plays : detail?.plays.slice(0, PLAYS_SHOWN);

  const toggle = (playKey: string) => setUnpicked((current) => {
    const next = new Set(current);
    if (!next.delete(playKey)) next.add(playKey);
    return next;
  });

  return (
    <div className="flex flex-1 flex-col">
      <div className="relative overflow-hidden">
        {cover ? (
          <img src={`https://assets.ppy.sh/beatmaps/${cover}/covers/cover@2x.jpg`} alt="" className="absolute inset-0 h-full w-full object-cover opacity-40" />
        ) : null}
        <div className="absolute inset-x-0 -bottom-px top-0 bg-gradient-to-b from-osu-b6/40 to-osu-b5" />
        <div className="relative mx-auto max-w-[1000px] px-4 pb-2 pt-3 sm:px-5 sm:pt-4">
          <button type="button" onClick={onList} className="-ml-1.5 mb-2 inline-flex cursor-pointer items-center gap-0.5 py-1.5 pr-2 text-[13px] font-semibold text-osu-c2 hover:text-white">
            <ChevronLeft size={16} />
            All {total}
          </button>
          <div className="flex items-center gap-3">
            {entry.avatarUrl ? <img src={entry.avatarUrl} alt="" className="h-12 w-12 rounded-full object-cover" /> : <span className="h-12 w-12 rounded-full bg-osu-b4" />}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <Link to="/player/$username" params={{ username: entry.username }} className="truncate text-[19px] font-semibold text-white hover:underline">
                  {entry.username}
                </Link>
                {entry.countryCode ? <CountryFlag code={entry.countryCode} size="xs" decorative /> : null}
              </div>
              <div className="text-[13px] text-osu-c2">
                {keyCount}K{side === "ln" ? " LN" : side === "rc" ? " rice" : ""}, flagged {formatTimeAgo(entry.flaggedAt)}
              </div>
            </div>
            <div className="flex flex-shrink-0 items-center text-[14px] font-semibold tabular-nums text-osu-c2">
              <button type="button" aria-label="Previous player" disabled={position <= 1} onClick={() => onStep(-1)} className={STEP}><ChevronLeft size={18} /></button>
              {position} of {total}
              <button type="button" aria-label="Next player" disabled={position >= total} onClick={() => onStep(1)} className={STEP}><ChevronRight size={18} /></button>
            </div>
          </div>

          <div className="mt-6 flex items-end gap-6 sm:gap-9">
            <BigNumber
              title={isImport ? (entry.plays === 1 ? "1 imported play" : `${entry.plays} imported plays`) : (entry.plays === 1 ? "This play" : `Best of ${entry.plays} plays`)}
              value={show(entry.value)}
              label={entry.valueLabel}
              large
            />
            <BigNumber title={isImport ? "Their top level" : "Best before"} value={show(entry.level)} label={entry.levelLabel} />
            {entry.lift != null && entry.lift >= 0.1 ? (
              <BigNumber title="Profile shows" value={show(entry.level + entry.lift)} label={null} />
            ) : null}
          </div>
        </div>
      </div>

      <div className="mx-auto w-full max-w-[1000px] flex-1 px-4 py-5 sm:px-5">
        {error ? (
          <div className="flex items-center gap-3 text-[13px] text-osu-red-light">
            {error}
            <button type="button" onClick={() => load()} className="cursor-pointer font-semibold text-osu-l2 hover:text-white">Retry</button>
          </div>
        ) : !detail ? (
          <div className="space-y-3">
            <Skeleton className="h-[200px] w-full rounded-lg sm:h-[250px]" />
            <Skeleton className="h-12 w-full rounded-lg" />
          </div>
        ) : (
          <>
            <HistoryChart history={detail.history} flagged={flagged} level={entry.level} format={show} />
            <div className="mt-5">
              {plays?.map((play) => (
                <PlayRow
                  key={play.playKey}
                  play={play}
                  username={entry.username}
                  value={show(play.value)}
                  checked={!unpicked.has(play.playKey)}
                  selectable={detail.plays.length > 1}
                  onToggle={() => toggle(play.playKey)}
                  opening={opening === play.playKey}
                  onOpen={() => openScore(play)}
                />
              ))}
              {!showAll && detail.plays.length > PLAYS_SHOWN ? (
                <button type="button" onClick={() => setShowAll(true)} className="w-full cursor-pointer border-t border-white/[0.07] py-3 text-[13px] font-semibold text-osu-l2 hover:text-white">
                  Show all {detail.plays.length}
                </button>
              ) : null}
            </div>
          </>
        )}
      </div>

      <div className="sticky bottom-0 z-10 border-t border-white/[0.07] bg-osu-b5 px-4 pb-[calc(0.875rem+env(safe-area-inset-bottom))] pt-3 sm:px-5">
        <div className="mx-auto flex max-w-[960px] gap-2.5">
          <button type="button" disabled={busy} onClick={() => onDecide("fine")} className={`${ACTION} bg-osu-b3 text-white`}>Fine</button>
          <button type="button" disabled={busy || picked.length === 0} onClick={() => onDecide("remove", picked)} className={`${ACTION} bg-osu-red/20 text-[#ff9aa5]`}>
            {entry.plays === 1 ? "Remove play" : `Remove ${picked.length}`}
          </button>
          <button type="button" disabled={busy} onClick={() => setBanning(true)} className={`${ACTION} bg-[#d3202d] text-white`}>Ban</button>
        </div>
      </div>

      {modal}
      {banning ? (
        <BanDialog
          username={entry.username}
          // An osu! play stays when only the imports are banned.
          canBanImports={isImport}
          canBanPlayer={entry.active}
          onPick={(action) => { setBanning(false); onDecide(action); }}
          onClose={() => setBanning(false)}
        />
      ) : null}
    </div>
  );
}

function BigNumber({ title, value, label, large = false }: { title: string; value: number; label: string | null; large?: boolean }) {
  return (
    <div>
      <div className="mb-1.5 text-[13px] text-osu-c2">{title}</div>
      <div className={`font-extrabold tabular-nums ${large ? "text-[66px] leading-[0.95] tracking-[-0.02em] text-white sm:text-[84px]" : "text-[34px] leading-none text-osu-l2 sm:text-[42px]"}`}>
        {value.toFixed(1)}
      </div>
      {label ? <div className="mt-1.5 text-[14px] text-osu-c2">{label}</div> : null}
    </div>
  );
}

/** As the backend compares names: case, underscores and spacing aside. */
const nameKey = (name: string) => name.trim().replace(/_/g, " ").replace(/\s+/g, " ").toLowerCase();

function PlayRow({ play, username, value, checked, selectable, opening, onToggle, onOpen }: {
  play: BanhammerPlay;
  username: string;
  value: number;
  checked: boolean;
  selectable: boolean;
  opening: boolean;
  onToggle: () => void;
  onOpen: () => void;
}) {
  const title = play.title ?? "Unknown map";
  const mods = play.mods.filter((mod) => mod !== "CL");
  const replay = play.importId ? { importId: play.importId } : play.scoreId ? { scoreId: play.scoreId } : null;
  return (
    <div className="flex items-center gap-3 border-t border-white/[0.07] py-2.5">
      {selectable ? (
        <input type="checkbox" checked={checked} onChange={onToggle} aria-label={`Remove ${title}`} className="h-[18px] w-[18px] flex-shrink-0 cursor-pointer accent-[#ed7887]" />
      ) : null}
      <button type="button" onClick={onOpen} disabled={opening} className={`group flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left disabled:cursor-default ${opening ? "animate-pulse" : ""}`}>
        <span className="block h-10 w-16 flex-shrink-0 overflow-hidden rounded-[5px] bg-osu-b3/40">
          {play.beatmapsetId ? (
            <img src={`https://assets.ppy.sh/beatmaps/${play.beatmapsetId}/covers/list.jpg`} alt="" loading="lazy" className="h-full w-full object-cover" />
          ) : null}
        </span>
        <span className="block min-w-0 flex-1">
          <span className="block truncate text-[14px] font-semibold text-white group-hover:underline">{title}</span>
          {play.version ? <span className="block truncate text-[12px] text-osu-f1">{play.version}</span> : null}
          <span className="flex flex-wrap items-center gap-x-2 text-[12px] tabular-nums text-osu-l2">
            {play.accuracy != null ? <span>{formatAccuracy(play.accuracy)}</span> : null}
            {mods.map((mod) => <ModBadge key={mod} mod={mod} size={0.6} />)}
            {play.playedAt ? <span className="text-osu-f1">{formatTimeAgo(play.playedAt)}</span> : null}
            {play.playerName ? (
              <span className="min-w-0 truncate text-osu-f1">
                as <span className={nameKey(play.playerName) === nameKey(username) ? "" : "font-semibold text-white"}>{play.playerName}</span>
              </span>
            ) : null}
          </span>
        </span>
      </button>
      {replay ? (
        <Link to="/replay" search={replay} target="_blank" rel="noreferrer" className="flex-shrink-0 px-1 py-2 text-[13px] font-semibold text-osu-pink-light hover:underline">Watch</Link>
      ) : null}
      <span className="w-[46px] flex-shrink-0 text-right text-[20px] font-extrabold tabular-nums text-white">{value.toFixed(1)}</span>
    </div>
  );
}
