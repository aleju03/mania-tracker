import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Check, Inbox, MessageSquare, RotateCcw, X, type LucideIcon } from "lucide-react";

import { Avatar } from "../ui/Avatar";
import { ActionButton, CARD_CLASS, CardSkeletons, EmptyBoard, FilterMenu, FilterToggle, ReportsPage, Sep, StatusTabs, type ReportView } from "./ReportsPage";

import { danScaleContextFor, danScaleLabel, getDanTierImageSrc } from "../../lib/dan-images";
import { DAN_SKILLSET_META } from "../../lib/skill-axes";
import { stripKeymodePrefix } from "../maps/SearchCard";
import {
  listChartLabelGroups,
  setChartLabelGroupStatus,
  type ChartLabelCount,
  type ChartLabelGroup,
  type ChartLabelGroupReport,
  type ChartLabelKind,
  type ChartLabelPage,
  type ChartLabelReportKind,
  type ChartLabelSort,
  type ChartLabelStatus,
} from "../../lib/chart-label-reports";

/* The Labels tab of /admin/bug-reports: what players say charts are filed
   wrong as, one row per chart and rate, most disagreeing players first.
   An answer that differs from how the chart is filed is purple; one that
   matches it is grey. Filed-as is the
   verdict the reporters saw; when a later analysis moved it, the row says what
   it is now. A chart the models now file the way most reporters said leaves
   the open list on its own. Nothing here changes a verdict: the reports are a
   dataset (npm run label-reports:export), and acting on one means changing a
   model, never the chart. */

const STATUSES: Array<{ value: ChartLabelStatus; label: string; Icon: LucideIcon; tone: string; hint: string }> = [
  { value: "open", label: "Open", Icon: Inbox, tone: "text-osu-pink-light", hint: "Charts the models still file differently from what players said" },
  {
    value: "resolved",
    label: "Fixed",
    Icon: Check,
    tone: "text-emerald-300",
    hint: "Charts a later analysis now files the way most reporters said (these move here on their own), or that you marked fixed",
  },
  { value: "dismissed", label: "Dismissed", Icon: X, tone: "text-osu-l2", hint: "Charts where you decided the reporters were wrong" },
];

const REASON_LABELS: Record<string, string> = {
  vibro: "Vibro / mash",
  gimmick: "Gimmick",
  joke: "Joke or broken",
  rate_only: "Only at this rate",
};

const KINDS: Array<{ value: ChartLabelKind; label: string }> = [
  { value: "skillset", label: "Wrong skillset" },
  { value: "level", label: "Wrong dan level" },
  { value: "rateable", label: "Wrong on counting" },
  { value: "agrees", label: "Filed right" },
];

const FILED = [
  { value: "rice", label: "Any rice" },
  { value: "ln", label: "Any LN" },
  { value: "none", label: "No verdict" },
];

const PAGE_SIZE = 100;

const isLnTile = (value: string) => value === "ln" || value.startsWith("ln");

function tileName(tile: string): string {
  if (tile === "hybrid") return "Hybrid";
  if (tile === "chordstream") return "Chordstream";
  const label = DAN_SKILLSET_META[tile]?.label ?? tile;
  return tile !== "ln" && tile.startsWith("ln") ? `LN ${label}` : label;
}

/** "dan:12--" -> "Dan Azimuth--" on 7K. */
function levelName(value: string, keyCount: number | null): string {
  const match = /^(dan|ln):(\d+)([+-]*)$/.exec(value);
  if (!match) return value;
  const name = danScaleLabel(Number(match[2]), danScaleContextFor(keyCount, match[1] === "ln" ? "ln" : null));
  return `${match[1] === "ln" ? "LN" : "Dan"} ${name}${match[3]}`;
}

/** The tile a chart is headlined under; LN charts carry a bare "ln" beside their subtype. */
function leadTile(tiles: string[]): string | undefined {
  return tiles.find((tile) => tile !== "ln") ?? tiles[0];
}

function verdictName(verdict: { label: string | null; family: string | null; tiles: string[] }): string {
  if (!verdict.label) return "No verdict";
  const tile = leadTile(verdict.tiles);
  return `${verdict.family === "ln" ? "LN " : ""}${verdict.label}${tile && tile !== "ln" ? ` ${tileName(tile).replace(/^LN /, "")}` : ""}`;
}

function Pill({ children, strong }: { children: ReactNode; strong?: boolean }) {
  return (
    <span className={`rounded px-1.5 py-0.5 text-[11px] ${strong ? "bg-osu-pink/15 font-semibold text-osu-pink-light" : "bg-white/[0.06] text-osu-l2"}`}>
      {children}
    </span>
  );
}

const sideLevel = (family: string | null, label: string) => `${family === "ln" ? "LN" : "Dan"} ${label}`.toLowerCase();

/** Whether one answer differs from the chart's filing. A hybrid answers several things at once, so its matching ones are left out. */
function disputes(report: ChartLabelGroupReport, kind: ChartLabelReportKind, value: string, group: ChartLabelGroup): boolean {
  if (!report.against?.includes(kind)) return false;
  if (!report.suggestedHybrid || kind === "rateable") return true;
  if (value === "hybrid") return report.seenOtherLabel == null;
  const filed = { ...(group.current ?? group.seen), ...group.shown };
  if (kind === "skillset") return value !== leadTile(filed.tiles);
  const filedLevels = [
    filed.label ? sideLevel(filed.family, filed.label) : null,
    report.seenOtherLabel ? sideLevel(filed.family === "ln" ? "dan" : "ln", report.seenOtherLabel) : null,
  ];
  return !filedLevels.includes(levelName(value, group.keyCount).toLowerCase());
}

/** Under a Wrong ... filter only that question's disagreements stand out. */
function highlights(picked: ChartLabelKind | null, kind: ChartLabelReportKind): boolean {
  return picked == null || picked === "agrees" || picked === kind;
}

/** One question's answers; purple where some reporter disagrees with the chart's filing. */
function Pills({ counts, name, kind, picked, answer, group }: {
  counts: ChartLabelCount[];
  name: (value: string) => string;
  kind: ChartLabelReportKind;
  picked: ChartLabelKind | null;
  answer: (report: ChartLabelGroupReport) => string[];
  group: ChartLabelGroup;
}) {
  const disputed = (value: string) => highlights(picked, kind) && group.reports.some((report) => answer(report).includes(value) && disputes(report, kind, value, group));
  return (
    <>
      {[...counts].sort((a, b) => Number(disputed(b.value)) - Number(disputed(a.value))).map((entry) => (
        <Pill key={entry.value} strong={disputed(entry.value)}>
          {name(entry.value)} <span className="opacity-60">{entry.count}</span>
        </Pill>
      ))}
    </>
  );
}

// A hybrid answers twice, rice then LN.
const tileAnswers = (report: ChartLabelGroupReport) =>
  [report.suggestedHybrid ? "hybrid" : null, report.suggestedTile, report.suggestedLnTile].filter((tile): tile is string => !!tile);

const levelAnswers = (report: ChartLabelGroupReport) => [
  report.suggestedLevel == null ? null : `${report.suggestedFamily}:${report.suggestedLevel}${report.suggestedTier ?? ""}`,
  report.suggestedLnLevel == null ? null : `ln:${report.suggestedLnLevel}${report.suggestedLnTier ?? ""}`,
].filter((level): level is string => level != null);

function rateName(rate: number): string {
  return rate === 1 ? "" : ` at ${rate}x`;
}

function rateableName(value: string, vibro: boolean): string {
  if (value === "no") return vibro ? "Keep unrated" : "Shouldn't count";
  return vibro ? "Should be rated" : "Should count";
}

/** The Filed as options with charts behind them, plus the picked one. `only` fixes the set and order; null takes every tile. */
function filedOptions(counts: ChartLabelCount[], only: string[] | null, picked: string | null) {
  return (only ?? counts.map((entry) => entry.value))
    .map((value) => ({
      value,
      label: FILED.find((option) => option.value === value)?.label ?? tileName(value).replace(/^LN /, ""),
      count: counts.find((entry) => entry.value === value)?.count ?? 0,
    }))
    .filter((option) => option.count > 0 || option.value === picked);
}

function formatDay(ms: number): string {
  return new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function ReportLine({ report, group, picked }: { report: ChartLabelGroupReport; group: ChartLabelGroup; picked: ChartLabelKind | null }) {
  const says: Array<{ text: string; value: string; kind: ChartLabelReportKind }> = [];
  for (const tile of tileAnswers(report)) says.push({ text: tileName(tile), value: tile, kind: "skillset" });
  for (const level of levelAnswers(report)) says.push({ text: levelName(level, group.keyCount), value: level, kind: "level" });
  if (report.rateable) {
    const reasons = report.rateableReasons.map((reason) => REASON_LABELS[reason] ?? reason).join(", ");
    says.push({ text: `${rateableName(report.rateable, group.seen.vibro)}${reasons ? ` (${reasons})` : ""}`, value: report.rateable, kind: "rateable" });
  }
  const nameClass = "text-[12.5px] font-semibold text-white transition-colors duration-[120ms] hover:text-osu-pink-light";
  return (
    <div className="flex gap-2.5 px-3.5 py-2.5">
      <Avatar userId={report.userId} size={22} />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {report.username ? (
            <a href={`/player/${encodeURIComponent(report.username)}`} target="_blank" rel="noreferrer" className={nameClass}>{report.username}</a>
          ) : (
            <a href={`https://osu.ppy.sh/users/${report.userId}`} target="_blank" rel="noreferrer" className={nameClass}>{report.userId}</a>
          )}
          <span className="text-[11px] text-osu-f1">{report.reporterOverall != null ? `${report.reporterOverall.toFixed(2)} overall` : "no rating"}</span>
          <Sep />
          <span className="text-[11px] text-osu-f1">{report.played ? "played it" : "hasn't played it"}</span>
          <Sep />
          <span className="text-[11px] text-osu-f1">{formatDay(report.createdAt)}</span>
        </div>
        {says.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-1 text-[11px] text-osu-f1">says</span>
            {says.map((entry) => <Pill key={entry.text} strong={highlights(picked, entry.kind) && disputes(report, entry.kind, entry.value, group)}>{entry.text}</Pill>)}
          </div>
        )}
        {report.note && <p className="whitespace-pre-wrap break-words text-[13px] leading-snug text-osu-l1">{report.note}</p>}
      </div>
    </div>
  );
}

function GroupCard({ group, kind, onStatus, busy }: { group: ChartLabelGroup; kind: ChartLabelKind | null; onStatus: (status: ChartLabelStatus) => void; busy: boolean }) {
  const moved = group.current != null && ((!group.shown && (group.current.label !== group.seen.label || group.current.family !== group.seen.family)) || leadTile(group.current.tiles) !== leadTile(group.seen.tiles));
  // At a rate the card showed that rate's level; the skillset is the chart's own.
  const seen = group.shown ? { ...group.seen, ...group.shown } : group.seen;
  const now = group.current && group.shown ? { ...group.current, ...group.shown } : group.current;
  // The players disputing the picked question come first.
  const leads = (report: ChartLabelGroupReport) =>
    Number(kind == null || kind === "agrees" ? (report.against?.length ?? 0) > 0 : report.against?.includes(kind) ?? false);
  const reports = [...group.reports].sort((a, b) => leads(b) - leads(a));
  // Set where the card showed the latest reporter a hybrid.
  const otherHalf = group.reports[0]?.seenOtherLabel ?? null;
  const image = seen.label && group.keyCount
    ? getDanTierImageSrc(seen.label, seen.family === "ln" ? "ln" : undefined, group.keyCount)
    : null;
  const closedText = group.status === "open" ? null
    : group.closedBy === "auto" ? `Moved here on its own${group.closedAt ? ` ${formatDay(group.closedAt)}` : ""}: a later analysis files it the way most reporters said`
    : group.closedBy == null ? null
    : `${group.status === "dismissed" ? "Dismissed" : "Marked fixed"} by you${group.closedAt ? ` ${formatDay(group.closedAt)}` : ""}`;
  return (
    <article className={`${CARD_CLASS} ${group.status === "open" ? "" : "opacity-80 hover:opacity-100"}`}>
      <div className="flex flex-wrap items-start gap-3 px-3.5 py-3">
        <span className="flex h-10 w-14 shrink-0 items-center justify-center">
          {image ? <img src={image} alt="" className="h-9 w-auto max-w-full object-contain" /> : null}
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <Link
            to="/maps"
            search={{ map: group.beatmapId } as never}
            className="flex min-w-0 items-center text-[14px] font-bold text-white transition-colors duration-[120ms] hover:text-osu-pink-light"
          >
            <span className="truncate">{group.title ?? `Beatmap ${group.beatmapId}`} [{group.version ? stripKeymodePrefix(group.version) : "?"}]</span>
          </Link>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-osu-f1">
            <span>{group.keyCount ?? "?"}K{rateName(group.rate)}</span>
            <Sep />
            <span>
              Filed as <span className={moved ? "text-osu-f1 line-through" : "font-semibold text-osu-l1"}>{verdictName(seen)}</span>
              {otherHalf ? <span className="font-semibold text-osu-l1"> + {seen.family === "ln" ? "rice" : "LN"} {otherHalf}</span> : null}
              {group.seen.vibro ? <span className="ml-1 text-[#ffcf70]">vibro</span> : null}
            </span>
            {moved && now ? (
              <>
                <Sep />
                <span>now <span className="font-semibold text-osu-l1">{verdictName(now)}</span></span>
              </>
            ) : null}
          </div>
          {group.reporters > 1 && (
            <div className="flex flex-wrap items-center gap-1 pt-0.5">
              <span className="mr-1 text-[11px] text-osu-f1">{group.reporters} players say</span>
              <Pills group={group} kind="skillset" picked={kind} counts={group.tiles} name={tileName} answer={tileAnswers} />
              <Pills group={group} kind="level" picked={kind} counts={group.levels} name={(value) => levelName(value, group.keyCount)} answer={levelAnswers} />
              <Pills group={group} kind="rateable" picked={kind} counts={group.rateable} name={(value) => rateableName(value, group.seen.vibro)} answer={(report) => report.rateable ? [report.rateable] : []} />
            </div>
          )}
          {closedText && <p className="text-[11.5px] text-osu-f1">{closedText}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {group.status === "open" ? (
            <>
              <ActionButton
                icon={Check}
                label="Fixed"
                tone="hover:text-emerald-300"
                hint="Moves it to Fixed. Use it once you've changed a model for this; the chart itself doesn't change. A new report opens it again."
                disabled={busy}
                onClick={() => onStatus("resolved")}
              />
              <ActionButton
                icon={X}
                label="Dismiss"
                tone="hover:text-red-300"
                hint="Moves it to Dismissed: the reporters are wrong. The chart doesn't change. A new report opens it again."
                disabled={busy}
                onClick={() => onStatus("dismissed")}
              />
            </>
          ) : (
            <ActionButton icon={RotateCcw} label="Reopen" tone="" hint="Moves it back to Open" disabled={busy} onClick={() => onStatus("open")} />
          )}
        </div>
      </div>
      <div className="divide-y divide-white/[0.05] bg-osu-b6/45">
        {reports.map((report) => <ReportLine key={report.id} report={report} group={group} picked={kind} />)}
      </div>
    </article>
  );
}

export function ChartLabelsBoard({ onView }: { onView: (view: ReportView) => void }) {
  const [status, setStatus] = useState<ChartLabelStatus>("open");
  const [groups, setGroups] = useState<ChartLabelGroup[] | null>(null);
  const [counts, setCounts] = useState<Record<ChartLabelStatus, number>>({ open: 0, resolved: 0, dismissed: 0 });
  const [facets, setFacets] = useState<ChartLabelPage["facets"] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [commentsOnly, setCommentsOnly] = useState(false);
  const [keys, setKeys] = useState<number | null>(null);
  const [kind, setKind] = useState<ChartLabelKind | null>(null);
  const [filed, setFiled] = useState<string | null>(null);
  const [says, setSays] = useState<string | null>(null);
  const [sort, setSort] = useState<ChartLabelSort>("reporters");

  const query = useMemo(() => ({ status, keys, kind, filed, says, withNote: commentsOnly, sort }), [status, keys, kind, filed, says, commentsOnly, sort]);
  // Any LN first, then the skillsets by how many charts ask for them; the picked one stays even at 0.
  const saysOptions = useMemo(() => {
    const list = [...(facets?.says ?? [])].sort((a, b) => Number(b.value === "ln") - Number(a.value === "ln"));
    if (says && !list.some((entry) => entry.value === says)) list.push({ value: says, count: 0 });
    return list;
  }, [facets, says]);

  const load = useCallback(async () => {
    setGroups(null);
    setError(null);
    try {
      const page = await listChartLabelGroups({ data: { ...query, limit: PAGE_SIZE } });
      setGroups(page.groups);
      setCounts(page.counts);
      setFacets(page.facets);
      setTotal(page.total);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load the label reports.");
      setGroups([]);
    }
  }, [query]);
  useEffect(() => {
    void load();
  }, [load]);

  const loadMore = async () => {
    if (!groups) return;
    setLoadingMore(true);
    try {
      const page = await listChartLabelGroups({ data: { ...query, limit: PAGE_SIZE, offset: groups.length } });
      const seen = new Set(groups.map((group) => `${group.beatmapId}:${group.rate}`));
      setGroups([...groups, ...page.groups.filter((group) => !seen.has(`${group.beatmapId}:${group.rate}`))]);
      setTotal(page.total);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load more.");
    } finally {
      setLoadingMore(false);
    }
  };

  const shown = groups;

  const act = async (group: ChartLabelGroup, next: ChartLabelStatus) => {
    const key = `${group.beatmapId}:${group.rate}`;
    setBusy(key);
    const result = await setChartLabelGroupStatus({ data: { beatmapId: group.beatmapId, rate: group.rate, status: next } }).catch(() => ({ ok: false }));
    setBusy(null);
    if (!result.ok) {
      setError("Could not update that chart.");
      return;
    }
    setGroups((list) => list?.filter((entry) => `${entry.beatmapId}:${entry.rate}` !== key) ?? list);
    setTotal((value) => Math.max(0, value - 1));
    setCounts((previous) => ({ ...previous, [group.status]: Math.max(0, previous[group.status] - 1), [next]: previous[next] + 1 }));
  };

  const anyFilter = keys != null || kind != null || filed != null || says != null || commentsOnly;
  const clearFilters = () => {
    setKeys(null);
    setKind(null);
    setFiled(null);
    setSays(null);
    setCommentsOnly(false);
  };
  const saysLabel = (value: string, short: boolean) =>
    value === "ln" ? "Any LN" : short ? tileName(value).replace(/^LN /, "") : tileName(value);

  return (
    <ReportsPage view="labels" onView={onView} loading={groups === null} onRefresh={() => void load()}>
      <StatusTabs value={status} onChange={setStatus} options={STATUSES.map((option) => ({ ...option, count: counts[option.value] }))} />

      <div className="mt-3.5 mb-4 flex flex-wrap items-center gap-1.5">
        <FilterMenu
          label="Keys"
          value={keys == null ? null : String(keys)}
          valueLabel={keys == null ? "All" : `${keys}K`}
          all="All keys"
          groups={[{
            options: (facets?.keys ?? []).filter((entry) => entry.value !== "unknown").map((entry) => ({ value: entry.value, label: `${entry.value}K`, count: entry.count })),
          }]}
          onChange={(value) => setKeys(value == null ? null : Number(value))}
        />
        <FilterMenu
          label="Show"
          value={kind}
          valueLabel={KINDS.find((option) => option.value === kind)?.label ?? "Everything"}
          all="Everything"
          groups={[{
            options: KINDS.map((option) => ({ ...option, count: facets?.kinds.find((entry) => entry.value === option.value)?.count })),
          }]}
          onChange={(value) => setKind(value as ChartLabelKind | null)}
        />
        <FilterMenu
          label="Filed as"
          value={filed}
          valueLabel={filed == null ? "Any" : FILED.find((option) => option.value === filed)?.label ?? tileName(filed)}
          all="Any"
          groups={[
            { title: "Rice", options: [...filedOptions(facets?.filed ?? [], ["rice"], filed), ...filedOptions(facets?.filedTiles ?? [], null, filed).filter((entry) => !isLnTile(entry.value))] },
            { title: "LN", options: [...filedOptions(facets?.filed ?? [], ["ln"], filed), ...filedOptions(facets?.filedTiles ?? [], null, filed).filter((entry) => entry.value !== "ln" && isLnTile(entry.value))] },
            { options: filedOptions(facets?.filed ?? [], ["none"], filed) },
          ]}
          onChange={setFiled}
        />
        <FilterMenu
          label="Players say"
          value={says}
          valueLabel={says == null ? "Anything" : saysLabel(says, false)}
          all="Anything"
          groups={[
            { title: "Rice", options: saysOptions.filter((entry) => !isLnTile(entry.value) && entry.value !== "hybrid").map((entry) => ({ value: entry.value, label: saysLabel(entry.value, true), count: entry.count })) },
            { title: "LN", options: saysOptions.filter((entry) => isLnTile(entry.value)).map((entry) => ({ value: entry.value, label: saysLabel(entry.value, true), count: entry.count })) },
            { options: saysOptions.filter((entry) => entry.value === "hybrid").map((entry) => ({ value: entry.value, label: "Hybrid", count: entry.count })) },
          ]}
          onChange={setSays}
        />
        <FilterToggle active={commentsOnly} onClick={() => setCommentsOnly((value) => !value)}>
          <MessageSquare className="h-3.5 w-3.5" />
          Comments
          {facets ? <span className="tabular-nums opacity-60">{facets.withNote}</span> : null}
        </FilterToggle>
        {anyFilter ? (
          <button
            type="button"
            onClick={clearFilters}
            className="cursor-pointer px-1.5 text-[12px] text-osu-f1 transition-colors duration-[120ms] hover:text-osu-l1"
          >
            Clear
          </button>
        ) : null}
        <div className="ml-auto flex items-center gap-3">
          <FilterMenu
            label="Sort"
            value={sort === "newest" ? "newest" : null}
            valueLabel={sort === "newest" ? "Newest" : "Most players"}
            all="Most players"
            groups={[{ options: [{ value: "newest", label: "Newest" }] }]}
            onChange={(value) => setSort(value === "newest" ? "newest" : "reporters")}
          />
          {groups !== null ? (
            <span className="text-[12px] text-osu-f1">
              <span className="text-[14px] font-bold tabular-nums text-white">{total}</span> {total === 1 ? "chart" : "charts"}
            </span>
          ) : null}
        </div>
      </div>

      {error && <p className="mb-3 text-[12px] text-osu-red-light">{error}</p>}

      {shown === null ? (
        <CardSkeletons />
      ) : shown.length === 0 ? (
        <EmptyBoard>{anyFilter ? "Nothing matches these filters." : status === "open" ? "No open reports." : "Nothing here."}</EmptyBoard>
      ) : (
        <div className="space-y-4">
          {shown.map((group) => (
            <GroupCard
              key={`${group.beatmapId}:${group.rate}`}
              group={group}
              kind={kind}
              busy={busy === `${group.beatmapId}:${group.rate}`}
              onStatus={(next) => void act(group, next)}
            />
          ))}
          {shown.length < total ? (
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => void loadMore()}
              className="w-full cursor-pointer rounded-xl bg-osu-b4/60 py-2.5 text-[12px] font-semibold text-osu-l1 transition-colors duration-[120ms] hover:bg-osu-b4 disabled:cursor-default disabled:opacity-60"
            >
              {loadingMore ? "Loading..." : `Show more (${total - shown.length})`}
            </button>
          ) : null}
        </div>
      )}
    </ReportsPage>
  );
}
