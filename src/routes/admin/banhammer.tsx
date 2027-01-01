import { createFileRoute, notFound } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";

import { AdminToasts, showAdminToast } from "../../components/admin/AdminToasts";
import { CaseList } from "../../components/admin/banhammer/CaseList";
import { ChartList, ChartView } from "../../components/admin/banhammer/ChartList";
import { CaseView } from "../../components/admin/banhammer/CaseView";
import { DecisionsList } from "../../components/admin/banhammer/DecisionsList";
import { ReportList, ReportView } from "../../components/admin/banhammer/ReportCases";
import { PageHeader } from "../../components/layout/PageHeader";
import { PageTabs } from "../../components/layout/PageTabs";
import { Skeleton } from "../../components/ui/LoadingSkeleton";
import { canUseAdminFeatures } from "../../lib/auth-shared";
import { Pagination } from "../../components/ui/Pagination";
import {
  BANHAMMER_PAGE, decideBanhammerCase, decideBanhammerReports, fineBanhammerChart, getBanhammerChart, listBanhammerCases, listBanhammerCharts,
  listBanhammerReports, type BanhammerAction, type BanhammerCase, type BanhammerCaseKey, type BanhammerChart, type BanhammerReportCase,
} from "../../lib/banhammer";

/* Plays far above their player's level: a list of players or of the charts
 * they were on to skim, and one player at a time once a row is opened (backend
 * features/banhammer.ts). A flagged play counts until it is decided on. The
 * Reports tab has the players other players reported, decided the same way. */

type BanhammerTab = "waiting" | "reports" | "charts" | "decided";
/** The players list opens on the backend's order: the most lift on the profile first. */
type BanhammerSort = "priority" | "newest" | "plays";

const SORTS: Array<{ id: BanhammerSort; label: string }> = [
  { id: "priority", label: "Priority" },
  { id: "newest", label: "Newest" },
  { id: "plays", label: "Most plays" },
];

export const Route = createFileRoute("/admin/banhammer")({
  validateSearch: (search: Record<string, unknown>): { tab?: "reports" | "charts" | "decided"; sort?: "newest" | "plays"; page?: number; case?: string; chart?: string; player?: number } => ({
    tab: search.tab === "decided" || search.tab === "charts" || search.tab === "reports" ? search.tab : undefined,
    sort: search.sort === "newest" || search.sort === "plays" ? search.sort : undefined,
    // From 1, on the players and charts lists.
    page: Number.isSafeInteger(Number(search.page)) && Number(search.page) > 1 ? Number(search.page) : undefined,
    // The open player or chart, in the address so the phone's back button returns to the list.
    case: typeof search.case === "string" && /^\d+:(import|osu):\d+:(rc|ln|all)$/.test(search.case) ? search.case : undefined,
    chart: typeof search.chart === "string" && /^(b:\d+|s:[0-9a-f]{64})$/.test(search.chart) ? search.chart : undefined,
    // The reported player that is open, on the Reports tab.
    player: Number.isSafeInteger(Number(search.player)) && Number(search.player) > 0 ? Number(search.player) : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Banhammer - admin" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  beforeLoad: ({ context }) => {
    if (!canUseAdminFeatures(context.auth)) throw notFound();
    return undefined as never;
  },
  component: BanhammerPage,
});

const caseId = (entry: BanhammerCaseKey) => `${entry.userId}:${entry.source}:${entry.keyCount}:${entry.side}`;

function BanhammerPage() {
  const { tab = "waiting", sort = "priority", page: pageParam, case: openId, chart: openChart, player: openPlayer } = Route.useSearch();
  const page = (pageParam ?? 1) - 1;
  const navigate = Route.useNavigate();
  const [unsorted, setCases] = useState<BanhammerCase[] | null>(null);
  // One page of charts at a time, read when the tab opens and again after a decision.
  const [charts, setCharts] = useState<{ page: number; charts: BanhammerChart[]; total: number } | null>(null);
  const [linkedChart, setLinkedChart] = useState<BanhammerChart | null>(null);
  const [reports, setReports] = useState<BanhammerReportCase[] | null>(null);
  const [reportsError, setReportsError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await listBanhammerCases();
      setCases(next);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const loadReports = useCallback(async () => {
    try {
      setReports(await listBanhammerReports());
      setReportsError(null);
    } catch (cause) {
      setReportsError(cause instanceof Error ? cause.message : String(cause));
    }
  }, []);
  useEffect(() => { void loadReports(); }, [loadReports]);

  const cases = useMemo(() => {
    if (!unsorted || sort === "priority") return unsorted;
    const by = sort === "newest"
      ? (a: BanhammerCase, b: BanhammerCase) => Date.parse(b.flaggedAt) - Date.parse(a.flaggedAt)
      : (a: BanhammerCase, b: BanhammerCase) => b.plays - a.plays;
    return [...unsorted].sort((a, b) => by(a, b) || unsorted.indexOf(a) - unsorted.indexOf(b));
  }, [unsorted, sort]);

  const chartsPage = tab === "charts" && !openChart ? page : charts?.page ?? 0;
  useEffect(() => {
    if (tab !== "charts" || (charts && charts.page === chartsPage)) return;
    let cancelled = false;
    listBanhammerCharts({ data: { page: chartsPage } })
      .then((next) => { if (!cancelled) setCharts({ page: chartsPage, ...next }); })
      .catch((cause) => { if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause)); });
    return () => { cancelled = true; };
  }, [tab, charts, chartsPage]);
  // A chart opened from a link, or one not on the page that is loaded.
  const pageChart = openChart ? charts?.charts.find((entry) => entry.chart === openChart) : undefined;
  useEffect(() => {
    if (tab !== "charts" || !openChart || pageChart || linkedChart?.chart === openChart || !charts) return;
    let cancelled = false;
    getBanhammerChart({ data: { chart: openChart } })
      .then((next) => { if (!cancelled) setLinkedChart(next); })
      .catch((cause) => { if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause)); });
    return () => { cancelled = true; };
  }, [tab, openChart, pageChart, linkedChart, charts]);
  const chart = pageChart ?? (linkedChart?.chart === openChart ? linkedChart : undefined);

  const current = openId ? cases?.find((entry) => caseId(entry) === openId) : undefined;
  const open = (entry: BanhammerCaseKey | undefined, replace = false) => {
    // Back from a player, the list opens on the page that player is on.
    const back = !entry && current && cases ? Math.floor(cases.indexOf(current) / BANHAMMER_PAGE) + 1 : 1;
    void navigate({ search: (prev) => ({ sort: prev.sort, page: back > 1 ? back : undefined, case: entry ? caseId(entry) : undefined }), replace });
    window.scrollTo({ top: 0 });
  };
  const openChartView = (entry: BanhammerChart | undefined) => {
    void navigate({ search: { tab: "charts", chart: entry?.chart, page: entry ? undefined : chartsPage + 1 > 1 ? chartsPage + 1 : undefined } });
    window.scrollTo({ top: 0 });
  };
  const changePage = (next: number) => {
    void navigate({ search: (prev) => ({ tab: prev.tab, sort: prev.sort, page: next > 0 ? next + 1 : undefined }) });
    window.scrollTo({ top: 0 });
  };
  const shownCases = cases?.slice(page * BANHAMMER_PAGE, (page + 1) * BANHAMMER_PAGE) ?? [];
  const nextCase = current && cases ? cases[cases.indexOf(current) + 1] : undefined;

  const decide = async (action: BanhammerAction, playKeys?: string[]) => {
    if (!current || !cases) return;
    setBusy(true);
    try {
      const { userId, source, keyCount, side, username } = current;
      const { removed } = await decideBanhammerCase({ data: { userId, source, keyCount, side, action, playKeys } });
      // A ban closes everything the player has waiting.
      const banned = action === "ban" || action === "ban_imports";
      const left = cases.filter((entry) => (banned ? entry.userId !== userId : caseId(entry) !== caseId(current)));
      // On to the next one; the list again when that was the last.
      const next = left.find((entry) => cases.indexOf(entry) > cases.indexOf(current)) ?? left[left.length - 1];
      setCases((all) => all?.filter((entry) => left.includes(entry)) ?? null);
      setCharts(null);
      setLinkedChart(null);
      // A ban closes the reports about them, and a removal can take out a reported play.
      if (action !== "fine") void loadReports();
      open(next, true);
      showAdminToast(action === "fine" ? `${username} is fine.`
        : action === "remove" ? `Removed ${removed} ${removed === 1 ? "play" : "plays"} from ${username}.`
        : action === "ban" ? `Banned ${username}.` : `Banned ${username}'s imports.`);
    } catch (cause) {
      showAdminToast(cause instanceof Error ? cause.message : String(cause), "error");
    } finally {
      setBusy(false);
    }
  };

  const reported = openPlayer ? reports?.find((entry) => entry.userId === openPlayer) : undefined;
  const openReport = (entry: BanhammerReportCase | undefined, replace = false) => {
    void navigate({ search: { tab: "reports", player: entry?.userId }, replace });
    window.scrollTo({ top: 0 });
  };
  const decideReported = async (action: BanhammerAction, playKeys?: string[]) => {
    if (!reported || !reports) return;
    setBusy(true);
    try {
      const { userId, username } = reported;
      const { removed } = await decideBanhammerReports({
        data: { userId, action, playKeys, reports: reported.notes.map(({ id, at }) => ({ id, at })) },
      });
      const left = reports.filter((entry) => entry.userId !== userId);
      setReports(left);
      openReport(left[reports.indexOf(reported)] ?? left[left.length - 1], true);
      // Brings back a player somebody reported while this was open.
      void loadReports();
      if (action !== "fine") {
        setCharts(null);
        setLinkedChart(null);
        void load();
      }
      showAdminToast(action === "fine" ? `${username} is fine.`
        : action === "remove" ? `Removed ${removed} ${removed === 1 ? "play" : "plays"} from ${username}.`
        : action === "ban" ? `Banned ${username}.` : `Banned ${username}'s imports.`);
    } catch (cause) {
      showAdminToast(cause instanceof Error ? cause.message : String(cause), "error");
      void loadReports();
    } finally {
      setBusy(false);
    }
  };

  const fine = async (entry: BanhammerChart) => {
    setBusy(true);
    try {
      await fineBanhammerChart({ data: { chart: entry.chart } });
      showAdminToast(`${entry.title ?? "The chart"} is fine.`);
      openChartView(undefined);
      setLinkedChart(null);
      setCharts(null);
    } catch (cause) {
      showAdminToast(cause instanceof Error ? cause.message : String(cause), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-[calc(100dvh-60px)] flex-col bg-osu-b5">
      <PageHeader iconSrc="/images/icons/banhammer.svg" title="Banhammer" />
      <PageTabs<BanhammerTab>
        items={[
          { id: "waiting", label: <>Players{cases?.length ? <span className="ml-1.5 tabular-nums text-osu-pink">{cases.length}</span> : null}</> },
          { id: "reports", label: <>Reports{reports?.length ? <span className="ml-1.5 tabular-nums text-osu-pink">{reports.length}</span> : null}</> },
          { id: "charts", label: <>Charts{charts?.total ? <span className="ml-1.5 tabular-nums text-osu-pink">{charts.total}</span> : null}</> },
          { id: "decided", label: "Decided" },
        ]}
        value={current ? "waiting" : tab}
        onChange={(next) => void navigate({ search: (prev) => ({ tab: next === "waiting" ? undefined : next, sort: prev.sort }) })}
      />
      {tab === "decided" ? <DecisionsList onUndone={() => { void load(); void loadReports(); setCharts(null); }} /> : tab === "reports" ? (
        reportsError ? (
          <div className="flex items-center justify-center gap-3 py-16 text-[14px] text-osu-red-light">
            {reportsError}
            <button type="button" onClick={() => void loadReports()} className="cursor-pointer font-semibold text-osu-l2 hover:text-white">Retry</button>
          </div>
        ) : !reports ? (
          <div className="mx-auto w-full max-w-[1000px] space-y-4 px-4 py-6 sm:px-5">
            <Skeleton className="h-12 w-60 rounded-lg" />
            <Skeleton className="h-12 w-48 rounded-lg" />
          </div>
        ) : reported ? (
          <ReportView
            key={reported.userId}
            entry={reported}
            position={reports.indexOf(reported) + 1}
            total={reports.length}
            busy={busy}
            onStep={(by) => openReport(reports[reports.indexOf(reported) + by], true)}
            onList={() => openReport(undefined)}
            onDecide={(action, playKeys) => void decideReported(action, playKeys)}
          />
        ) : <ReportList cases={reports} onOpen={(entry) => openReport(entry)} />
      ) : error ? (
        <div className="flex items-center justify-center gap-3 py-16 text-[14px] text-osu-red-light">
          {error}
          <button type="button" onClick={() => void load()} className="cursor-pointer font-semibold text-osu-l2 hover:text-white">Retry</button>
        </div>
      ) : !cases || (tab === "charts" && !current && (openChart ? !chart : charts?.page !== chartsPage)) ? (
        <div className="mx-auto w-full max-w-[1000px] space-y-4 px-4 py-6 sm:px-5">
          <Skeleton className="h-12 w-60 rounded-lg" />
          <Skeleton className="h-24 w-48 rounded-lg" />
        </div>
      ) : current ? (
        <CaseView
          key={caseId(current)}
          entry={current}
          position={cases.indexOf(current) + 1}
          total={cases.length}
          next={nextCase}
          busy={busy}
          onStep={(by) => open(cases[cases.indexOf(current) + by], true)}
          onList={() => open(undefined)}
          onDecide={(action, playKeys) => void decide(action, playKeys)}
        />
      ) : tab === "charts" && charts ? (
        chart
          ? <ChartView key={chart.chart} chart={chart} busy={busy} onFine={() => void fine(chart)} onList={() => openChartView(undefined)} onOpenPlayer={(entry) => open(entry)} />
          : (
            <>
              <ChartList charts={charts.charts} onOpen={openChartView} />
              <div className="py-4"><Pagination page={charts.page} totalPages={Math.ceil(charts.total / BANHAMMER_PAGE)} onPageChange={changePage} /></div>
            </>
          )
      ) : (
        <>
          <div className="mx-auto flex w-full max-w-[1000px] gap-4 px-4 pt-3 sm:px-5">
            {SORTS.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => void navigate({ search: { sort: option.id === "priority" ? undefined : option.id }, replace: true })}
                className={`cursor-pointer py-1 text-[13px] font-semibold ${sort === option.id ? "text-white" : "text-osu-f1 hover:text-osu-l2"}`}
              >
                {option.label}
              </button>
            ))}
          </div>
          <CaseList cases={shownCases} idOf={caseId} onOpen={(entry) => open(entry)} />
          <div className="py-4"><Pagination page={page} totalPages={Math.ceil(cases.length / BANHAMMER_PAGE)} onPageChange={changePage} /></div>
        </>
      )}
      <AdminToasts />
    </div>
  );
}
