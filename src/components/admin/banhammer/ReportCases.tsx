import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";

import type { BanhammerAction, BanhammerReportCase, BanhammerReportPlay } from "../../../lib/banhammer";
import { formatAccuracy, formatTimeAgo } from "../../../lib/format";
import { CountryFlag } from "../../ui/CountryFlag";
import { BanDialog } from "./BanDialog";
import { ACTION, STEP } from "./CaseView";
import { usePlayScore } from "./use-play-score";

/* What players reported about other players: everyone with reports waiting, and
   one of them at a time with the same decisions as a flagged case. */

const PLAYS_SHOWN = 10;
const reasonsOf = (entry: BanhammerReportCase) =>
  entry.cheating === 0 ? "Not their plays" : entry.notTheirs === 0 ? "Cheating" : "Cheating, not their plays";

export function ReportList({ cases, onOpen }: { cases: BanhammerReportCase[]; onOpen: (entry: BanhammerReportCase) => void }) {
  if (cases.length === 0) return <p className="py-16 text-center text-[14px] text-osu-f1">No reports.</p>;
  return (
    <div className="mx-auto w-full max-w-[1000px] px-4 py-2 sm:px-5">
      {cases.map((entry, index) => (
        <button
          key={entry.userId}
          type="button"
          onClick={() => onOpen(entry)}
          className={`flex w-full cursor-pointer items-center gap-3 py-3 text-left hover:bg-white/[0.03] ${index > 0 ? "border-t border-white/[0.07]" : ""}`}
        >
          {entry.avatarUrl
            ? <img src={entry.avatarUrl} alt="" loading="lazy" className="h-11 w-11 flex-shrink-0 rounded-full object-cover" />
            : <span className="h-11 w-11 flex-shrink-0 rounded-full bg-osu-b4" />}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate text-[16px] font-semibold text-white">{entry.username}</span>
              {entry.countryCode ? <CountryFlag code={entry.countryCode} size="xs" decorative /> : null}
            </div>
            <div className="truncate text-[13px] text-osu-c2">
              {reasonsOf(entry)}, {formatTimeAgo(entry.reportedAt)}
            </div>
          </div>
          <div className="flex-shrink-0 text-right tabular-nums">
            <div className="text-[22px] font-extrabold leading-none text-white">{entry.reporters}</div>
            <div className="mt-1 text-[12px] text-osu-l2">{entry.reporters === 1 ? "report" : "reports"}</div>
          </div>
        </button>
      ))}
    </div>
  );
}

export function ReportView({ entry, position, total, busy, onStep, onList, onDecide }: {
  entry: BanhammerReportCase;
  position: number;
  total: number;
  busy: boolean;
  onStep: (by: 1 | -1) => void;
  onList: () => void;
  onDecide: (action: BanhammerAction, playKeys?: string[]) => void;
}) {
  const [unpicked, setUnpicked] = useState<Set<string>>(new Set());
  const [showAll, setShowAll] = useState(false);
  const [banning, setBanning] = useState(false);
  const { opening, openScore, modal } = usePlayScore(entry.userId, entry.username);
  const picked = entry.plays.filter((play) => !play.gone && !play.unchecked && !unpicked.has(play.playKey)).map((play) => play.playKey);
  const cover = entry.plays.find((play) => play.beatmapsetId)?.beatmapsetId;
  const notes = entry.notes.filter((report) => report.note);
  const toggle = (playKey: string) => setUnpicked((current) => {
    const next = new Set(current);
    if (!next.delete(playKey)) next.add(playKey);
    return next;
  });

  return (
    <div className="flex flex-1 flex-col">
      <div className="relative overflow-hidden">
        {cover ? <img src={`https://assets.ppy.sh/beatmaps/${cover}/covers/cover@2x.jpg`} alt="" className="absolute inset-0 h-full w-full object-cover opacity-40" /> : null}
        <div className="absolute inset-x-0 -bottom-px top-0 bg-gradient-to-b from-osu-b6/40 to-osu-b5" />
        <div className="relative mx-auto max-w-[1000px] px-4 pb-4 pt-3 sm:px-5 sm:pt-4">
          <button type="button" onClick={onList} className="-ml-1.5 mb-2 inline-flex cursor-pointer items-center gap-0.5 py-1.5 pr-2 text-[13px] font-semibold text-osu-c2 hover:text-white">
            <ChevronLeft size={16} />
            All {total}
          </button>
          <div className="flex items-center gap-3">
            {entry.avatarUrl ? <img src={entry.avatarUrl} alt="" className="h-12 w-12 rounded-full object-cover" /> : <span className="h-12 w-12 rounded-full bg-osu-b4" />}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <Link to="/player/$username" params={{ username: String(entry.userId) }} className="truncate text-[19px] font-semibold text-white hover:underline">
                  {entry.username}
                </Link>
                {entry.countryCode ? <CountryFlag code={entry.countryCode} size="xs" decorative /> : null}
              </div>
              <div className="text-[13px] text-osu-c2">Last report {formatTimeAgo(entry.reportedAt)}</div>
            </div>
            <div className="flex flex-shrink-0 items-center text-[14px] font-semibold tabular-nums text-osu-c2">
              <button type="button" aria-label="Previous player" disabled={position <= 1} onClick={() => onStep(-1)} className={STEP}><ChevronLeft size={18} /></button>
              {position} of {total}
              <button type="button" aria-label="Next player" disabled={position >= total} onClick={() => onStep(1)} className={STEP}><ChevronRight size={18} /></button>
            </div>
          </div>
          <div className="mt-6 flex items-end gap-6 sm:gap-9">
            <Count title="Reports" value={entry.reporters} large />
            {entry.cheating > 0 ? <Count title="Cheating" value={entry.cheating} /> : null}
            {entry.notTheirs > 0 ? <Count title="Not their plays" value={entry.notTheirs} /> : null}
          </div>
        </div>
      </div>

      <div className="mx-auto w-full max-w-[1000px] flex-1 px-4 pb-5 pt-1 sm:px-5">
        {(showAll ? entry.plays : entry.plays.slice(0, PLAYS_SHOWN)).map((play) => (
          <PlayRow key={play.playKey} play={play} checked={!play.gone && !play.unchecked && !unpicked.has(play.playKey)} onToggle={() => toggle(play.playKey)} opening={opening === play.playKey} onOpen={() => openScore({ playKey: play.playKey, scoreId: play.watchId })} />
        ))}
        {!showAll && entry.plays.length > PLAYS_SHOWN ? (
          <button type="button" onClick={() => setShowAll(true)} className="w-full cursor-pointer border-t border-white/[0.07] py-3 text-[13px] font-semibold text-osu-l2 hover:text-white">
            Show all {entry.plays.length}
          </button>
        ) : null}
        {notes.map((report) => (
          <div key={report.id} className="border-t border-white/[0.07] py-3">
            <div className="flex items-baseline justify-between gap-3">
              {report.username ? (
                <Link to="/player/$username" params={{ username: String(report.reporterId) }} className="truncate text-[13px] font-semibold text-osu-l1 hover:underline">{report.username}</Link>
              ) : <span className="text-[13px] font-semibold text-osu-f1">{report.reporterId > 0 ? `User ${report.reporterId}` : "Deleted account"}</span>}
              <span className="flex-shrink-0 text-[12px] text-osu-f1">{formatTimeAgo(report.at)}</span>
            </div>
            <p className="mt-0.5 whitespace-pre-wrap text-[14px] text-white [overflow-wrap:anywhere]">{report.note}</p>
          </div>
        ))}
      </div>

      <div className="sticky bottom-0 z-10 border-t border-white/[0.07] bg-osu-b5 px-4 pb-[calc(0.875rem+env(safe-area-inset-bottom))] pt-3 sm:px-5">
        <div className="mx-auto flex max-w-[960px] gap-2.5">
          <button type="button" disabled={busy} onClick={() => onDecide("fine")} className={`${ACTION} bg-osu-b3 text-white`}>Fine</button>
          <button type="button" disabled={busy || picked.length === 0} onClick={() => onDecide("remove", picked)} className={`${ACTION} bg-osu-red/20 text-[#ff9aa5]`}>
            Remove {picked.length}
          </button>
          <button type="button" disabled={busy || (!entry.active && !entry.hasImports)} onClick={() => setBanning(true)} className={`${ACTION} bg-[#d3202d] text-white`}>Ban</button>
        </div>
      </div>

      {modal}
      {banning ? (
        <BanDialog
          username={entry.username}
          canBanImports={entry.hasImports}
          canBanPlayer={entry.active}
          onPick={(action) => { setBanning(false); onDecide(action); }}
          onClose={() => setBanning(false)}
        />
      ) : null}
    </div>
  );
}

function Count({ title, value, large = false }: { title: string; value: number; large?: boolean }) {
  return (
    <div>
      <div className="mb-1.5 text-[13px] text-osu-c2">{title}</div>
      <div className={`font-extrabold tabular-nums ${large ? "text-[66px] leading-[0.95] tracking-[-0.02em] text-white sm:text-[84px]" : "text-[34px] leading-none text-osu-l2 sm:text-[42px]"}`}>{value}</div>
    </div>
  );
}

function PlayRow({ play, checked, opening, onToggle, onOpen }: {
  play: BanhammerReportPlay;
  checked: boolean;
  opening: boolean;
  onToggle: () => void;
  onOpen: () => void;
}) {
  const title = play.title ?? "Unknown map";
  const id = play.playKey.slice(play.playKey.indexOf(":") + 1);
  const replay = play.playKey.startsWith("import:") ? { importId: id } : { scoreId: play.watchId ?? Number(id) };
  return (
    <div className={`flex items-center gap-3 border-t border-white/[0.07] py-2.5 ${play.gone ? "opacity-50" : ""}`}>
      <input type="checkbox" checked={checked} disabled={play.gone || play.unchecked} onChange={onToggle} aria-label={`Remove ${title}`} className="h-[18px] w-[18px] flex-shrink-0 cursor-pointer accent-[#ed7887] disabled:cursor-default" />
      <button type="button" onClick={onOpen} disabled={opening} className={`group flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left disabled:cursor-default ${opening ? "animate-pulse" : ""}`}>
        <span className="block h-10 w-16 flex-shrink-0 overflow-hidden rounded-[5px] bg-osu-b3/40">
          {play.beatmapsetId ? <img src={`https://assets.ppy.sh/beatmaps/${play.beatmapsetId}/covers/list.jpg`} alt="" loading="lazy" className="h-full w-full object-cover" /> : null}
        </span>
        <span className="block min-w-0 flex-1">
          <span className="block truncate text-[14px] font-semibold text-white group-hover:underline">{title}</span>
          {play.version ? <span className="block truncate text-[12px] text-osu-f1">{play.version}</span> : null}
          <span className="flex flex-wrap items-center gap-x-2 text-[12px] tabular-nums text-osu-l2">
            {play.gone ? <span>Already removed</span> : <span>{play.reports === 1 ? "1 report" : `${play.reports} reports`}</span>}
            {play.unchecked ? <span className="text-osu-red-light">Not checked whose play it is</span> : null}
            {play.keyCount ? <span>{play.keyCount}K</span> : null}
            {play.accuracy != null ? <span>{formatAccuracy(play.accuracy)}</span> : null}
          </span>
        </span>
      </button>
      {play.replay && !play.gone ? (
        <Link to="/replay" search={replay} target="_blank" rel="noreferrer" className="flex-shrink-0 px-1 py-2 text-[13px] font-semibold text-osu-pink-light hover:underline">Watch</Link>
      ) : null}
      {play.rating != null ? <span className="w-[46px] flex-shrink-0 text-right text-[20px] font-extrabold tabular-nums text-white">{play.rating.toFixed(1)}</span> : null}
    </div>
  );
}
