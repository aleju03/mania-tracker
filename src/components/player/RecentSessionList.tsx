import { useMemo, useState, type ReactNode } from "react";
import { Plural, useLingui } from "@lingui/react/macro";
import { ChevronDown } from "lucide-react";
import { formatAccuracy, formatNumber, formatPP, formatPlayTime, intlLocaleTag } from "../../lib/format";
import { formatDateTime } from "../../lib/intl-formatters";
import type { AppLocale } from "../../lib/locale";
import { useLocale } from "../../lib/locale-context";
import { getSessionStats, groupSessionLines, sessionDayKey, type PlaySession, type SessionLine } from "../../lib/play-sessions";
import { getScoreIdentity, getScoreTimeMs } from "../../lib/score";
import type { OsuScore } from "../../lib/types";
import { useRecentPlayRatings } from "../../store";
import { PlayerScoreRowSkeleton } from "./ProfileParts";
import { recentPlayRatingKey, useRecentPlayRatingLookup } from "./recent-play-ratings";
import { ScoreRow, getScoreRowLayout } from "./ScoreRows";
import type { RecentSessionsView } from "./use-recent-sessions";

const INITIAL_LINES = 10;
const MORE_LINES = 20;
/** A long sitting opens on this many rows, with a button for the rest. */
const OPEN_ROWS = 25;
const STRIP_COVERS = 13;

function formatClock(ms: number, timeZone: string, locale: AppLocale): string {
  return formatDateTime(new Date(ms), intlLocaleTag(locale), { hour: "numeric", minute: "2-digit", timeZone });
}

function formatSessionDay(ms: number, timeZone: string, locale: AppLocale): string {
  const thisYear = sessionDayKey(ms, timeZone).slice(0, 4) === sessionDayKey(Date.now(), timeZone).slice(0, 4);
  return formatDateTime(new Date(ms), intlLocaleTag(locale), {
    weekday: "short", month: "short", day: "numeric", ...(thisYear ? {} : { year: "numeric" }), timeZone,
  });
}

/** When a line was played: a session's span, or the times of the single plays sharing it. */
function lineTimes(line: SessionLine, timeZone: string, locale: AppLocale): string {
  const [first] = line.sessions;
  if (line.sessions.length === 1) {
    const start = formatClock(first.startMs, timeZone, locale);
    const end = formatClock(first.endMs, timeZone, locale);
    return start === end ? start : `${start} - ${end}`;
  }
  const times = [...line.sessions].reverse().map((session) => formatClock(session.startMs, timeZone, locale));
  return times.length <= 2 ? times.join(", ") : `${times.slice(0, 2).join(", ")}, +${times.length - 2}`;
}

/** The numbers of a line; single plays sharing one are added up. */
function lineFacts(line: SessionLine): { plays: OsuScore[]; playCount: number; cut: boolean; notes: number | null; bestPp: number | null; accuracy: number | null; lengthMs: number } {
  const stats = line.sessions.map(getSessionStats);
  const pps = stats.flatMap((entry) => (entry.bestPp != null ? [entry.bestPp] : []));
  return {
    plays: line.sessions.flatMap((session) => session.plays),
    playCount: line.sessions.reduce((sum, session) => sum + session.playCount, 0),
    cut: line.sessions.some((session) => session.cut),
    notes: stats.every((entry) => entry.notes != null) ? stats.reduce((sum, entry) => sum + entry.notes!, 0) : null,
    bestPp: pps.length > 0 ? Math.max(...pps) : null,
    accuracy: line.sessions.length === 1 ? stats[0].accuracy : null,
    lengthMs: line.sessions.length === 1 ? line.sessions[0].endMs - line.sessions[0].startMs : 0,
  };
}

function SessionStat({ value, label, accent = false }: { value: ReactNode; label: string; accent?: boolean }) {
  return (
    <span className="block sm:text-right">
      <span className={`block text-base font-black leading-none tabular-nums sm:text-xl ${accent ? "text-osu-pink-light" : "text-white"}`}>{value}</span>
      <span className="mt-1.5 block text-[11px] font-semibold leading-none text-osu-f1">{label}</span>
    </span>
  );
}

function StripCover({ score }: { score: OsuScore }) {
  const [failed, setFailed] = useState(false);
  const covers = score.beatmapset?.covers;
  // An import only names the full cover, about five times the list one.
  const url = covers?.list ?? covers?.cover?.replace(/(\/\/assets\.ppy\.sh\/.*\/covers\/)cover\.jpg/, "$1list.jpg") ?? covers?.["cover@2x"];
  if (!url || failed) return <span className="h-5 w-[30px] flex-shrink-0 rounded bg-white/[0.08]" />;
  return <img src={url} alt="" loading="lazy" className="h-5 w-[30px] flex-shrink-0 rounded object-cover" onError={() => setFailed(true)} />;
}

function Chevron({ open }: { open: boolean }) {
  return <ChevronDown aria-hidden="true" size={14} className={`flex-shrink-0 text-osu-f1 transition-transform duration-150 ${open ? "rotate-180" : ""}`} />;
}

function ClosedLine({ line, timeZone, onToggle }: { line: SessionLine; timeZone: string; onToggle: () => void }) {
  const locale = useLocale();
  const facts = lineFacts(line);
  const length = facts.lengthMs >= 60_000 ? formatPlayTime(Math.round(facts.lengthMs / 60_000) * 60, locale) : null;
  return (
    <button
      type="button"
      aria-expanded={false}
      onClick={onToggle}
      className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-3 text-left transition-colors hover:bg-white/[0.04]"
    >
      <span className="min-w-0 flex-shrink-0 sm:flex sm:items-center sm:gap-3">
        <span className="block text-sm font-bold text-white sm:w-[6.5rem]">{formatSessionDay(line.sessions[0].startMs, timeZone, locale)}</span>
        <span className="mt-0.5 block text-xs font-semibold tabular-nums text-osu-l2 sm:mt-0 sm:w-[10.5rem]">{lineTimes(line, timeZone, locale)}</span>
      </span>
      <span className="hidden min-w-0 flex-1 items-center gap-1 overflow-hidden lg:flex">
        {facts.plays.slice(0, STRIP_COVERS).map((score, index) => <StripCover key={`${getScoreIdentity(score)}:${index}`} score={score} />)}
        {facts.playCount > STRIP_COVERS && facts.plays.length >= STRIP_COVERS ? (
          <span className="ml-1 text-[11px] tabular-nums text-osu-f1">+{formatNumber(facts.playCount - STRIP_COVERS, locale)}</span>
        ) : null}
      </span>
      <span className="ml-auto flex flex-shrink-0 items-center gap-3 text-right text-xs tabular-nums">
        <span className="hidden w-16 text-osu-f1 sm:block">{length}</span>
        <span className="text-white sm:w-20">
          <Plural value={facts.playCount} one="# play" other="# plays" />
        </span>
        <span className="hidden w-24 text-osu-f1 md:block">
          {facts.notes != null ? <Plural value={facts.notes} one={`${formatNumber(facts.notes, locale)} note`} other={`${formatNumber(facts.notes, locale)} notes`} /> : null}
        </span>
        <span className="w-14 text-sm font-bold text-osu-pink-light">{facts.bestPp != null ? formatPP(facts.bestPp, locale) : null}</span>
      </span>
      <Chevron open={false} />
    </button>
  );
}

function OpenHeader({ line, timeZone, onToggle }: { line: SessionLine; timeZone: string; onToggle: () => void }) {
  const { t } = useLingui();
  const locale = useLocale();
  const facts = lineFacts(line);
  return (
    <button
      type="button"
      aria-expanded
      onClick={onToggle}
      className="flex w-full cursor-pointer flex-col gap-4 rounded-lg px-3 py-3 text-left transition-colors hover:bg-white/[0.04] sm:flex-row sm:items-center sm:justify-between"
    >
      <span className="flex items-center justify-between gap-3">
        <span className="block">
          <span className="block text-xl font-black leading-none text-white">{formatSessionDay(line.sessions[0].startMs, timeZone, locale)}</span>
          <span className="mt-1.5 block text-xs font-semibold leading-none tabular-nums text-osu-l2">{lineTimes(line, timeZone, locale)}</span>
        </span>
        <span className="sm:hidden"><Chevron open /></span>
      </span>
      <span className="flex flex-wrap items-center gap-x-4 gap-y-3 sm:gap-x-8">
        <SessionStat value={`${formatNumber(facts.playCount, locale)}${facts.cut ? "+" : ""}`} label={t`Plays`} />
        {!facts.cut && facts.lengthMs >= 60_000 ? <SessionStat value={formatPlayTime(Math.round(facts.lengthMs / 60_000) * 60, locale)} label={t`Length`} /> : null}
        {facts.notes != null ? <SessionStat value={formatNumber(facts.notes, locale)} label={t`Notes hit`} /> : null}
        {facts.accuracy != null ? <SessionStat value={formatAccuracy(facts.accuracy)} label={t`Average`} /> : null}
        {facts.bestPp != null ? <SessionStat value={formatPP(facts.bestPp, locale)} label={t`Best play`} accent /> : null}
        <span className="hidden sm:block"><Chevron open /></span>
      </span>
    </button>
  );
}

/** The Recent tab: the newest session open with its totals, the older ones a line each. */
export function RecentSessionList({ view, userId, onOpenDetails }: {
  view: RecentSessionsView;
  userId: number;
  onOpenDetails: (score: OsuScore) => void;
}) {
  const { t } = useLingui();
  const locale = useLocale();
  const { sessions, timeZone, day } = view;
  const [visibleLines, setVisibleLines] = useState(INITIAL_LINES);
  /* Only what was clicked; a line nobody touched follows the default, the
     newest open. Keyed by the session's first play, so a play landing in it
     keeps it as it was. */
  const [toggled, setToggled] = useState<Map<string, boolean>>(new Map());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const lines = useMemo(() => groupSessionLines(sessions, timeZone), [sessions, timeZone]);
  const shown = lines.slice(0, visibleLines);
  const isOpen = (line: SessionLine, index: number) => toggled.get(line.key) ?? index === 0;
  const rowsOf = (line: SessionLine) => {
    const plays = line.sessions.flatMap((session: PlaySession) => session.plays);
    return expanded.has(line.key) ? plays : plays.slice(0, OPEN_ROWS);
  };
  const openRows = shown.flatMap((line, index) => (isOpen(line, index) ? rowsOf(line) : []));
  const layout = getScoreRowLayout(openRows.map((score) => ({ kind: "score", score })));
  const showRating = useRecentPlayRatings();
  // Read with the column off too: one batch the play cards then open with.
  const ratings = useRecentPlayRatingLookup(userId, openRows, true, { follow: showRating });

  if (view.loadingDay && lines.length === 0) {
    return <div className="space-y-1.5">{Array.from({ length: 5 }, (_, index) => <PlayerScoreRowSkeleton key={index} />)}</div>;
  }

  const canShowMore = lines.length > shown.length || view.canLoadOlder;
  const showMore = () => {
    setVisibleLines((count) => count + MORE_LINES);
    if (lines.length <= visibleLines + MORE_LINES && view.canLoadOlder) view.loadOlder();
  };

  return (
    <div>
      {lines.length === 0 ? (
        <div className="py-8 text-center text-sm text-osu-f1">
          {view.failed ? t`Couldn't load these plays right now.` : day ? t`No plays on this day` : t`No recent plays`}
        </div>
      ) : null}
      {shown.map((line, index) => {
        const open = isOpen(line, index);
        const plays = line.sessions.reduce((sum, session) => sum + session.plays.length, 0);
        const rows = open ? rowsOf(line) : [];
        const toggle = () => setToggled((current) => new Map(current).set(line.key, !open));
        return (
          <section key={line.key} className={`${index > 0 ? "border-t border-white/[0.07]" : ""} ${open ? "pb-5" : ""} ${open && index > 0 ? "pt-2" : ""}`}>
            {open ? <OpenHeader line={line} timeZone={timeZone} onToggle={toggle} /> : <ClosedLine line={line} timeZone={timeZone} onToggle={toggle} />}
            {open ? (
              <div className="space-y-1.5 pt-1">
                {rows.map((score, position) => (
                  <ScoreRow
                    key={`${getScoreIdentity(score)}:${getScoreTimeMs(score)}`}
                    score={score}
                    position={position + 1}
                    layout={layout}
                    onOpenDetails={onOpenDetails}
                    showRating={showRating}
                    rating={showRating ? ratings.get(recentPlayRatingKey(score)) : undefined}
                    showAppMark
                  />
                ))}
                {plays > rows.length ? (
                  <button
                    type="button"
                    onClick={() => setExpanded((current) => new Set(current).add(line.key))}
                    className="w-full cursor-pointer rounded-lg py-2.5 text-center text-xs font-semibold text-osu-l2 transition-colors hover:bg-white/[0.04]"
                  >
                    {t`Show all ${formatNumber(plays, locale)} plays`}
                  </button>
                ) : null}
              </div>
            ) : null}
          </section>
        );
      })}
      {view.failed && lines.length > 0 ? (
        <div role="alert" className="pt-3 text-center text-xs text-osu-f1">{t`Couldn't load these plays right now.`}</div>
      ) : null}
      {canShowMore ? (
        <div className="flex justify-center pt-3">
          <button
            type="button"
            onClick={showMore}
            disabled={view.loadingOlder}
            className="cursor-pointer rounded-lg border border-osu-b3/30 bg-osu-b4 px-4 py-2 text-[12px] font-semibold text-osu-l2 transition-colors hover:bg-osu-b3 disabled:cursor-default disabled:opacity-60"
          >
            {view.loadingOlder ? t`Loading...` : t`Show more`}
          </button>
        </div>
      ) : null}
    </div>
  );
}
