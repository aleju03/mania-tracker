import { Link } from "@tanstack/react-router";
import { ChevronRight, RefreshCw, Search, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { Avatar } from "../../ui/Avatar";
import { ConfirmModal } from "../../ui/ConfirmModal";
import { CountryFlag } from "../../ui/CountryFlag";
import { Skeleton } from "../../ui/LoadingSkeleton";
import { Pagination } from "../../ui/Pagination";
import {
  decideHeldImports, listHeldPlayers, listHeldPlays, listOtherNames, listRefusedImports,
  type HeldName, type HeldPlay, type HeldPlayer, type HeldPlayersPage, type HoldReason, type OtherNames, type RefusedImport, type RefusedImportsPage,
} from "../../../lib/companella-import-holds";
import { formatAccuracy, formatNumber, formatTimeAgo } from "../../../lib/format";

const PAGE_SIZE = 25;
const PLAYS_SIZE = 25;
/** Names an open row starts with; one player can have dozens. */
const NAMES_SHOWN = 5;
const BUTTON = "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-osu-b3/30 bg-osu-b4/60 px-2.5 py-1.5 text-[12px] text-osu-l2 transition-colors duration-[120ms] hover:bg-osu-b3/60 hover:text-white disabled:opacity-50 disabled:cursor-default cursor-pointer";
const QUIET = "whitespace-nowrap rounded-md px-2 py-1.5 text-[12px] text-osu-f1 transition-colors duration-[120ms] hover:bg-osu-b4/60 hover:text-white disabled:opacity-50 disabled:cursor-default cursor-pointer";

const REASONS: Record<HoldReason, string> = {
  other_player_name: "Another player's name",
  above_level: "Above their level",
  no_level: "No level to compare",
  refused_name: "Hidden name",
  copied_inputs: "Copied key presses",
  generated_inputs: "Made-up key presses",
  slowed_play: "Played slower than claimed",
  machine_presses: "Key presses like a program's",
};

/** A flagged play counts and is most often fine, so what caught it is said without accusing anyone. */
const FLAGGED_REASONS: Partial<Record<HoldReason, string>> = {
  copied_inputs: "Timing similar to another player's",
};

const reasonLabel = (reason: HoldReason, flagged: boolean) => (flagged ? FLAGGED_REASONS[reason] : undefined) ?? REASONS[reason];

type Decision = { nameKey?: string; scoreId?: string; wholeName?: boolean };
type Decide = (player: HeldPlayer, count: boolean, target?: Decision) => void;

const plays = (count: number) => (count === 1 ? "1 play" : `${formatNumber(count)} plays`);

/** How far a rating is past the level; one with no level to compare with comes first. */
const pastLevel = (best: NonNullable<HeldName["best"]>) => (best.level ? best.overall / best.level : 1000 + best.overall);

/** The held rating furthest past the player's level, beside that level. */
function Best({ best }: { best: HeldName["best"] }) {
  if (!best) return null;
  return (
    <span className="tabular-nums">
      <span className="text-osu-l2">{best.keyCount}K</span> <span className="font-semibold text-white">{best.overall.toFixed(1)}</span>
      <span className="text-osu-f1">{best.level == null ? " with no level yet" : ` at level ${best.level.toFixed(1)}`}</span>
    </span>
  );
}

/**
 * A flagged play already counts, so rejecting it is the action and dismissing
 * the flag the quiet one. A held play is the other way round.
 */
function Actions({ busy, flagged, all = false, onCount, onHide }: {
  busy: boolean; flagged: boolean; all?: boolean; onCount: () => void; onHide: () => void;
}) {
  const suffix = all ? " all" : "";
  return (
    <div className="ml-auto flex flex-shrink-0 items-center gap-1">
      {flagged ? (
        <>
          <button disabled={busy} onClick={onCount} className={QUIET}>Dismiss</button>
          <button disabled={busy} onClick={onHide} className={`${BUTTON} min-w-[78px]`}>Reject{suffix}</button>
        </>
      ) : (
        <>
          <button disabled={busy} onClick={onHide} className={QUIET}>Keep hidden</button>
          <button disabled={busy} onClick={onCount} className={`${BUTTON} min-w-[78px]`}>Count{suffix}</button>
        </>
      )}
    </div>
  );
}

function PlayerPlays({ player, busy, onDecide }: { player: HeldPlayer; busy: boolean; onDecide: Decide }) {
  const [list, setList] = useState<HeldPlay[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [limit, setLimit] = useState(PLAYS_SIZE);
  // The count changes with every decision, so the list follows it.
  useEffect(() => {
    let live = true;
    listHeldPlays({ data: { userId: player.userId, limit } })
      .then((next) => { if (live) { setList(next); setFailed(false); } })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [player.userId, player.plays, limit]);

  if (failed) return <p className="py-2 text-[12px] text-osu-red-light">Could not load the plays.</p>;
  if (!list) return <Skeleton className="my-2 h-[88px] w-full rounded-md" />;
  return (
    <>
      {list.map((play) => (
        <div key={play.scoreId} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/[0.05] py-2">
          <div className="min-w-0 flex-1 basis-[240px]">
            <div className="truncate text-[13px] text-osu-l2">
              {play.chart.title ?? "Unknown chart"}{play.chart.version ? <span className="text-osu-f1"> [{play.chart.version}]</span> : null}
            </div>
            <div className="truncate text-[12px] text-osu-f1">
              {player.names.length > 1 ? <>as {play.playerName || "no name"}, </> : null}
              {play.counting ? "flagged, " : null}
              {play.counting && play.other
                ? <>timing similar to {play.other.username || `#${play.other.userId}`}'s ({Math.round(play.other.correlation * 100)}%)</>
                : <>{reasonLabel(play.reason, play.counting).toLowerCase()}{play.other ? <> from {play.other.username || `#${play.other.userId}`} ({Math.round(play.other.correlation * 100)}%)</> : null}</>}
              {play.playedAt ? `, ${formatTimeAgo(play.playedAt)}` : null}
            </div>
          </div>
          <div className="flex w-full items-center gap-x-4 text-[12px] tabular-nums text-osu-l2 sm:w-auto">
            <span className="sm:w-[64px] sm:text-right">
              {play.keyCount ? `${play.keyCount}K ` : ""}<span className="font-semibold text-white">{play.overall == null ? "" : play.overall.toFixed(1)}</span>
            </span>
            <span className="sm:w-[60px] sm:text-right">{play.accuracy == null ? "" : formatAccuracy(play.accuracy)}</span>
            <Actions
              busy={busy}
              flagged={play.counting}
              onCount={() => onDecide(player, true, { scoreId: play.scoreId })}
              onHide={() => onDecide(player, false, { scoreId: play.scoreId })}
            />
          </div>
        </div>
      ))}
      {list.length < player.plays ? (
        <div className="border-t border-white/[0.05] py-2">
          {limit < 100 ? (
            <button onClick={() => setLimit((current) => Math.min(100, current + PLAYS_SIZE))} className={BUTTON}>Show more</button>
          ) : <p className="text-[12px] text-osu-f1">The {formatNumber(list.length)} highest rated of {formatNumber(player.plays)}.</p>}
        </div>
      ) : null}
    </>
  );
}

function PlayerNames({ player, busy, onDecide }: { player: HeldPlayer; busy: boolean; onDecide: Decide }) {
  const [all, setAll] = useState(false);
  const shown = all ? player.names : player.names.slice(0, NAMES_SHOWN);
  return (
    <>
      <SubHeading>Names</SubHeading>
      {shown.map((name) => (
        <div key={name.nameKey} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/[0.05] py-2 text-[12px] text-osu-f1">
          <div className="min-w-0 flex-1 basis-[240px]">
            <div className="truncate text-[13px] font-semibold text-white">{name.playerName || "no name"}</div>
            <div className="truncate">{plays(name.plays)}{name.counting === name.plays ? " flagged" : ""}, {name.reasons.map((reason) => REASONS[reason].toLowerCase()).join(", ")}</div>
          </div>
          <div className="flex w-full items-center gap-x-4 sm:w-auto">
            <Best best={name.best} />
            <Actions
              busy={busy}
              flagged={name.counting === name.plays}
              onCount={() => onDecide(player, true, { nameKey: name.nameKey })}
              onHide={() => onDecide(player, false, { nameKey: name.nameKey })}
            />
          </div>
        </div>
      ))}
      {shown.length < player.names.length ? (
        <div className="border-t border-white/[0.05] py-2">
          <button onClick={() => setAll(true)} className={BUTTON}>Show all {player.names.length} names</button>
        </div>
      ) : null}
      <SubHeading>Plays</SubHeading>
    </>
  );
}

function SubHeading({ children }: { children: ReactNode }) {
  return <h3 className="pb-1.5 pt-3 text-[12px] font-semibold text-osu-l2">{children}</h3>;
}

function PlayerRow({ player, open, busy, onToggle, onDecide }: {
  player: HeldPlayer; open: boolean; busy: boolean; onToggle: () => void; onDecide: Decide;
}) {
  const reasons = [...new Set([
    ...player.names.flatMap((name) => name.reasons.map((reason) => REASONS[reason])),
    ...player.replays.map((entry) => reasonLabel(entry.reason, entry.counting != null ? entry.counting === entry.plays : player.counting === player.plays)),
  ])];
  const best = player.names.flatMap((name) => name.best ?? []).sort((a, b) => pastLevel(b) - pastLevel(a))[0] ?? null;
  const reasonText = `${reasons.slice(0, 2).join(", ")}${reasons.length > 2 ? ` and ${reasons.length - 2} more` : ""}`;
  const [first] = player.names;
  let played: ReactNode = null;
  if (player.names.length === 1 && first) played = <>as <span className="text-osu-l2">{first.playerName || "no name"}</span></>;
  else if (player.names.length > 1) played = `under ${player.names.length} names`;
  return (
    <div className="border-t border-white/[0.07] first:border-t-0">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
        <div
          role="button"
          tabIndex={0}
          aria-expanded={open}
          onClick={onToggle}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
            event.preventDefault();
            onToggle();
          }}
          className="grid min-w-0 flex-1 basis-full cursor-pointer grid-cols-[14px_36px_minmax(0,1fr)_auto] items-center gap-x-3 sm:basis-0 sm:grid-cols-[14px_36px_minmax(0,1.1fr)_minmax(0,1fr)_88px]"
        >
          <ChevronRight className={`h-3.5 w-3.5 text-osu-f1 transition-transform duration-[120ms] ${open ? "rotate-90" : ""}`} />
          <Avatar url={player.avatarUrl ?? `https://a.ppy.sh/${player.userId}`} size={36} />
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-1.5">
              {player.countryCode ? <CountryFlag code={player.countryCode} size="xs" decorative /> : null}
              <Link
                to="/player/$username"
                params={{ username: String(player.userId) }}
                onClick={(event) => event.stopPropagation()}
                className="truncate text-[14px] font-semibold text-white hover:text-osu-pink-light"
              >
                {player.username || `#${player.userId}`}
              </Link>
            </div>
            <div className="truncate text-[12px] text-osu-f1">{played ?? "under their own name"}</div>
          </div>
          <div className="hidden min-w-0 text-[12px] sm:block">
            <div className="truncate text-osu-l2" title={reasons.join(", ")}>{reasonText}</div>
            <div className="truncate"><Best best={best} /></div>
          </div>
          <div className="text-right leading-tight">
            <div className="text-[17px] font-bold tabular-nums text-white">{formatNumber(player.plays)}</div>
            <div className="text-[11px] text-osu-f1">{player.counting === player.plays ? "flagged" : player.counting === 0 ? "held" : player.plays === 1 ? "play" : "plays"}</div>
          </div>
        </div>
        <div className="flex w-full items-center gap-3 sm:w-auto">
          <div className="min-w-0 pl-[26px] text-[12px] sm:hidden">
            <div className="truncate text-osu-l2">{reasonText}</div>
            <div className="truncate"><Best best={best} /></div>
          </div>
          <Actions
            busy={busy}
            flagged={player.counting === player.plays}
            all={player.plays > 1}
            onCount={() => onDecide(player, true)}
            onHide={() => onDecide(player, false)}
          />
        </div>
      </div>
      {open ? (
        <div className="pb-3 sm:pl-[74px]">
          {player.names.length > 1 || (first && player.replays.length > 0) ? <PlayerNames player={player} busy={busy} onDecide={onDecide} /> : null}
          <PlayerPlays player={player} busy={busy} onDecide={onDecide} />
        </div>
      ) : null}
    </div>
  );
}

const CHECKS: Record<RefusedImport["check"], string> = {
  osu_same_time: "Same score at the same time as",
  osu_same_result: "Same result as",
  timing: "Same key presses as",
};

function PlayerLink({ userId, username }: { userId: number; username: string }) {
  return (
    <Link to="/player/$username" params={{ username: String(userId) }} className="font-semibold text-white hover:text-osu-pink-light">
      {username || `#${userId}`}
    </Link>
  );
}

type OtherName = OtherNames["names"][number];

/** The searched player's names that nothing flagged: their plays count, and rejecting one holds them all. */
function OtherNamesList({ player, busy, onReject }: { player: OtherNames; busy: boolean; onReject: (name: OtherName) => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? player.names : player.names.slice(0, NAMES_SHOWN);
  return (
    <section className="pt-5">
      <h2 className="pb-2 text-[13px] text-osu-f1"><PlayerLink userId={player.userId} username={player.username} />'s other names</h2>
      {shown.map((name) => (
        <div key={name.nameKey} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/[0.07] py-2 text-[12px] text-osu-f1">
          <div className="min-w-0 flex-1 basis-[240px]">
            <div className="truncate text-[13px] font-semibold text-white">{name.playerName || "no name"}</div>
            <div className="truncate">{plays(name.plays)}</div>
          </div>
          <div className="flex w-full items-center gap-x-4 sm:w-auto">
            <Best best={name.best} />
            <button disabled={busy} onClick={() => onReject(name)} className={`${BUTTON} ml-auto min-w-[78px]`}>Reject</button>
          </div>
        </div>
      ))}
      {shown.length < player.names.length ? (
        <div className="border-t border-white/[0.07] py-2">
          <button onClick={() => setAll(true)} className={BUTTON}>Show all {player.names.length} names</button>
        </div>
      ) : null}
    </section>
  );
}

/** Plays refused as another player's, with whose they matched. Nothing waits on them. */
function RefusedImports({ query }: { query: string }) {
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [list, setList] = useState<RefusedImportsPage | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    listRefusedImports({ data: { limit, query } })
      .then((next) => { if (live) { setList(next); setFailed(false); } })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [limit, query]);

  if (failed) return <p className="text-[12px] text-osu-red-light">Could not load refused imports.</p>;
  if (!list || list.total === 0) return null;
  return (
    <section className="pt-5">
      <h2 className="pb-2 text-[13px] text-osu-f1"><span className="font-semibold text-white">{plays(list.total)}</span> refused as another player's</h2>
      {list.refusals.map((play) => (
        <div key={play.submissionId} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t border-white/[0.07] py-2 text-[12px] text-osu-f1">
          <div className="min-w-0 flex-1 basis-[260px]">
            <div className="truncate text-[13px] text-osu-l2">
              {play.chart.title ?? "Unknown chart"}{play.chart.version ? <span className="text-osu-f1"> [{play.chart.version}]</span> : null}
            </div>
            <div className="truncate">
              <PlayerLink userId={play.userId} username={play.username} /> as {play.playerName || "no name"}{play.playedAt ? `, played ${formatTimeAgo(play.playedAt)}` : null}
            </div>
          </div>
          <div className="min-w-0 flex-1 basis-[260px]">
            <div className="truncate">
              {CHECKS[play.check]} <PlayerLink userId={play.other.userId} username={play.other.username} />
              {play.other.correlation == null ? null : ` (${Math.round(play.other.correlation * 100)}%)`}
            </div>
            <div className="truncate">
              {play.check === "timing" ? `import ${play.other.scoreId}` : (
                <a href={`https://osu.ppy.sh/scores/${play.other.scoreId}`} target="_blank" rel="noreferrer" className="hover:text-white">score {play.other.scoreId}</a>
              )}
              , refused {formatTimeAgo(play.refusedAt)}
            </div>
          </div>
        </div>
      ))}
      {list.refusals.length < Math.min(list.total, 100) ? (
        <div className="border-t border-white/[0.07] py-2">
          <button onClick={() => setLimit((current) => Math.min(100, current + PAGE_SIZE))} className={BUTTON}>Show more</button>
        </div>
      ) : null}
    </section>
  );
}

export function ImportHoldsPanel({ page, query, onPageChange, onQueryChange }: {
  page: number;
  query: string;
  onPageChange: (page: number) => void;
  onQueryChange: (query: string) => void;
}) {
  const [searchInput, setSearchInput] = useState(query);
  useEffect(() => {
    if (searchInput.trim() === query) return;
    const timer = setTimeout(() => onQueryChange(searchInput.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchInput, query, onQueryChange]);
  const [held, setHeld] = useState<HeldPlayersPage | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [countAsk, setCountAsk] = useState<HeldPlayer | null>(null);
  const [rejectAsk, setRejectAsk] = useState<HeldPlayer | null>(null);
  const [others, setOthers] = useState<OtherNames | null>(null);
  const [nameAsk, setNameAsk] = useState<OtherName | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const request = ++requestRef.current;
    try {
      const [next, names] = await Promise.all([
        listHeldPlayers({ data: { limit: PAGE_SIZE, offset: page * PAGE_SIZE, query } }),
        // The list above is what the page is for; this one may fail without taking it along.
        query ? listOtherNames({ data: { query } }).catch(() => null) : null,
      ]);
      if (request !== requestRef.current) return;
      setHeld(next);
      setOthers(names);
      setError(null);
      // The last player of the last page was just decided on.
      if (next.entries.length === 0 && page > 0 && next.players > 0) onPageChange(Math.ceil(next.players / PAGE_SIZE) - 1);
    } catch {
      if (request === requestRef.current) setError("Could not load held imports.");
    }
  }, [page, query, onPageChange]);
  useEffect(() => { void load(); }, [load]);

  const decide = useCallback(async (player: Pick<HeldPlayer, "userId">, count: boolean, target: Decision = {}) => {
    setCountAsk(null);
    setRejectAsk(null);
    setNameAsk(null);
    setBusyId(player.userId);
    try {
      await decideHeldImports({ data: { userId: player.userId, count, ...target } });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That did not go through.");
    } finally {
      setBusyId(null);
    }
  }, [load]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="basis-full text-[13px] text-osu-f1 sm:basis-auto">
          {held && held.players > 0 ? (
            <>
              <span className="font-semibold text-white">{held.players === 1 ? "1 player" : `${formatNumber(held.players)} players`}</span>
              {held.counting > 0 ? `, ${plays(held.counting)} flagged` : null}
              {held.plays > held.counting ? `, ${plays(held.plays - held.counting)} not counted` : null}
            </>
          ) : null}
        </p>
        <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
          <div className="relative w-full min-w-0 sm:w-[260px]">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-osu-f1" />
            <input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Escape") setSearchInput(""); }}
              placeholder="Username or #id"
              aria-label="Find a player's held imports"
              className="w-full rounded-md border border-osu-b3/50 bg-osu-b6/70 py-1.5 pl-8 pr-8 text-xs text-osu-l1 outline-none transition-colors placeholder:text-osu-f1/60 focus:border-osu-pink/45"
            />
            {searchInput ? (
              <button
                type="button"
                onClick={() => setSearchInput("")}
                aria-label="Clear search"
                className="absolute right-1.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-osu-f1 transition-colors hover:bg-osu-b3/50 hover:text-osu-l1"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
          <button onClick={() => void load()} disabled={busyId != null} className={BUTTON} aria-label="Refresh">
            <RefreshCw size={13} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </div>

      {error ? <p className="text-[12px] text-osu-red-light">{error}</p> : null}

      {held === null ? (error ? null : (
        <div className="space-y-2">{Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-[56px] w-full rounded-md" />)}</div>
      )) : held.entries.length === 0 ? (
        <p className="py-6 text-center text-[13px] text-osu-f1">{query ? "Nothing flagged or held for that player." : "No imports are flagged or held."}</p>
      ) : (
        <>
          <div>
            {held.entries.map((player) => (
              <PlayerRow
                key={player.userId}
                player={player}
                open={openId === player.userId}
                busy={busyId === player.userId}
                onToggle={() => setOpenId((current) => (current === player.userId ? null : player.userId))}
                onDecide={(target, count, decision) => {
                  if (count && !decision && target.plays > target.counting && target.plays > 1) setCountAsk(target);
                  else if (!count && !decision && target.counting > 1) setRejectAsk(target);
                  else void decide(target, count, decision);
                }}
              />
            ))}
          </div>
          <Pagination
            page={page}
            totalPages={Math.ceil(held.players / PAGE_SIZE)}
            onPageChange={(next) => { setOpenId(null); onPageChange(next); window.scrollTo({ top: 0 }); }}
          />
        </>
      )}

      {others ? (
        <OtherNamesList
          key={others.userId}
          player={others}
          busy={busyId === others.userId}
          onReject={(name) => {
            if (name.plays > 1) setNameAsk(name);
            else void decide(others, false, { nameKey: name.nameKey, wholeName: true });
          }}
        />
      ) : null}

      <RefusedImports key={query} query={query} />

      {countAsk ? (
        <ConfirmModal
          title={`Count all ${formatNumber(countAsk.plays)} plays?`}
          body={countAsk.names.length > 0
            ? `${countAsk.username}'s later plays under ${countAsk.names.length === 1 ? "this name" : "these names"} will count too.`
            : `They go on ${countAsk.username}'s profile, ratings and map boards.`}
          confirmLabel="Count all"
          onConfirm={() => void decide(countAsk, true)}
          onClose={() => setCountAsk(null)}
        />
      ) : null}
      {rejectAsk ? (
        <ConfirmModal
          title={`Reject all ${formatNumber(rejectAsk.plays)} plays?`}
          body={`They stop counting on ${rejectAsk.username}'s profile, ratings and map boards${rejectAsk.names.length > 0 ? `, and later plays under ${rejectAsk.names.length === 1 ? "this name" : "these names"} are held` : ""}.`}
          confirmLabel="Reject all"
          onConfirm={() => void decide(rejectAsk, false)}
          onClose={() => setRejectAsk(null)}
        />
      ) : null}
      {nameAsk && others ? (
        <ConfirmModal
          title={`Reject all ${formatNumber(nameAsk.plays)} plays as ${nameAsk.playerName || "no name"}?`}
          body={`They stop counting on ${others.username}'s profile, ratings and map boards, and later plays under this name are held.`}
          confirmLabel="Reject all"
          onConfirm={() => void decide(others, false, { nameKey: nameAsk.nameKey, wholeName: true })}
          onClose={() => setNameAsk(null)}
        />
      ) : null}
    </div>
  );
}
