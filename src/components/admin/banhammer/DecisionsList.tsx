import { Link } from "@tanstack/react-router";
import { RotateCcw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { BANHAMMER_PAGE, listBanhammerDecisions, undoBanhammerDecision, type BanhammerDecision } from "../../../lib/banhammer";
import { formatTimeAgo } from "../../../lib/format";
import { showAdminToast } from "../AdminToasts";
import { CountryFlag } from "../../ui/CountryFlag";
import { Skeleton } from "../../ui/LoadingSkeleton";
import { Pagination } from "../../ui/Pagination";

function describe(entry: BanhammerDecision): string {
  if (entry.chart) return "Chart is fine";
  const plays = entry.plays === 1 ? "1 play" : `${entry.plays} plays`;
  if (entry.decision === "removed") return `Removed ${plays}`;
  if (entry.decision === "ban") return "Banned";
  if (entry.decision === "ban_imports") return "Imports banned";
  if (entry.reports) return `Fine, ${entry.reports === 1 ? "1 report" : `${entry.reports} reports`}`;
  return `Fine, ${plays}`;
}

export function DecisionsList({ onUndone }: { onUndone: () => void }) {
  const [entries, setEntries] = useState<BanhammerDecision[] | null>(null);
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const next = await listBanhammerDecisions({ data: { page } });
      setEntries(next.decisions);
      setTotal(next.total);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, [page]);
  useEffect(() => { void load(); }, [load]);

  const undo = async (entry: BanhammerDecision) => {
    setBusy(true);
    try {
      await undoBanhammerDecision({ data: { decisionId: entry.decisionId } });
      showAdminToast(`Undone for ${entry.chart ? entry.chart.title ?? "the chart" : entry.username}.`);
      onUndone();
      await load();
    } catch (cause) {
      showAdminToast(cause instanceof Error ? cause.message : String(cause), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1000px] px-4 py-3 sm:px-5">
      {error ? <p className="py-4 text-[13px] text-osu-red-light">{error}</p> : null}
      {!entries && !error ? <Skeleton className="mt-3 h-14 w-full rounded-lg" /> : null}
      {entries?.length === 0 ? <p className="py-10 text-center text-[14px] text-osu-f1">Nothing decided yet.</p> : null}
      {entries?.map((entry, index) => (
        <div key={entry.decisionId} className={`flex items-center gap-3 py-3 ${index > 0 ? "border-t border-white/[0.07]" : ""}`}>
          {entry.chart?.beatmapsetId ? (
            <img src={`https://assets.ppy.sh/beatmaps/${entry.chart.beatmapsetId}/covers/list@2x.jpg`} alt="" loading="lazy" className="h-10 w-10 rounded-lg bg-osu-b4 object-cover" />
          ) : entry.avatarUrl ? <img src={entry.avatarUrl} alt="" className="h-10 w-10 rounded-full object-cover" /> : <span className="h-10 w-10 rounded-full bg-osu-b4" />}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              {entry.chart ? (
                <a href={`/maps?map=${entry.chart.beatmapId}`} target="_blank" rel="noreferrer" className="truncate text-[15px] font-semibold text-white hover:underline">
                  {entry.chart.title ?? "Unknown map"}{entry.chart.version ? ` [${entry.chart.version}]` : ""}
                </a>
              ) : <Link to="/player/$username" params={{ username: entry.username }} className="truncate text-[15px] font-semibold text-white hover:underline">{entry.username}</Link>}
              {entry.countryCode ? <CountryFlag code={entry.countryCode} size="xs" decorative /> : null}
            </div>
            <div className="text-[13px] text-osu-f1">
              <span className={entry.decision === "fine" ? "text-osu-l2" : "text-[#ff9aa5]"}>{describe(entry)}</span>, {formatTimeAgo(entry.decidedAt)}
            </div>
          </div>
          <button type="button" disabled={busy} onClick={() => void undo(entry)} className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-osu-b3 px-3 py-2 text-[13px] font-semibold text-white transition-[filter] hover:brightness-110 disabled:opacity-50">
            <RotateCcw size={13} />
            Undo
          </button>
        </div>
      ))}
      <div className="py-4">
        <Pagination page={page} totalPages={Math.ceil(total / BANHAMMER_PAGE)} onPageChange={(next) => { setPage(next); window.scrollTo({ top: 0 }); }} />
      </div>
    </div>
  );
}
