import { createFileRoute, notFound } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";

import { AdminToasts, showAdminToast } from "../../components/admin/AdminToasts";
import { CaseList } from "../../components/admin/banhammer/CaseList";
import { CaseView } from "../../components/admin/banhammer/CaseView";
import { DecisionsList } from "../../components/admin/banhammer/DecisionsList";
import { PageHeader } from "../../components/layout/PageHeader";
import { PageTabs } from "../../components/layout/PageTabs";
import { Skeleton } from "../../components/ui/LoadingSkeleton";
import { canUseAdminFeatures } from "../../lib/auth-shared";
import { decideBanhammerCase, listBanhammerCases, type BanhammerAction, type BanhammerCase } from "../../lib/banhammer";
import { publishBanhammerAlert } from "../../lib/banhammer-alert";

/* Plays far above their player's level: a list to skim, and one player at a
 * time once a row is opened (backend features/banhammer.ts). A flagged play
 * counts until it is decided on. */

type BanhammerTab = "waiting" | "decided";

export const Route = createFileRoute("/admin/banhammer")({
  validateSearch: (search: Record<string, unknown>): { tab?: "decided"; case?: string } => ({
    tab: search.tab === "decided" ? "decided" : undefined,
    // The open player, in the address so the phone's back button returns to the list.
    case: typeof search.case === "string" && /^\d+:(import|osu):\d+:(rc|ln|all)$/.test(search.case) ? search.case : undefined,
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

const caseId = (entry: BanhammerCase) => `${entry.userId}:${entry.source}:${entry.keyCount}:${entry.side}`;

function BanhammerPage() {
  const { tab = "waiting", case: openId } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [cases, setCases] = useState<BanhammerCase[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await listBanhammerCases();
      setCases(next);
      setError(null);
      publishBanhammerAlert(next.length);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const current = openId ? cases?.find((entry) => caseId(entry) === openId) : undefined;
  const open = (entry: BanhammerCase | undefined, replace = false) => {
    void navigate({ search: { case: entry ? caseId(entry) : undefined }, replace });
    window.scrollTo({ top: 0 });
  };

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
      setCases(left);
      publishBanhammerAlert(left.length);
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

  return (
    <div className="flex min-h-[calc(100dvh-60px)] flex-col bg-osu-b5">
      <PageHeader iconSrc="/images/icons/banhammer.svg" title="Banhammer" />
      <PageTabs<BanhammerTab>
        items={[
          { id: "waiting", label: <>To review{cases?.length ? <span className="ml-1.5 tabular-nums text-osu-pink">{cases.length}</span> : null}</> },
          { id: "decided", label: "Decided" },
        ]}
        value={tab}
        onChange={(next) => void navigate({ search: { tab: next === "decided" ? "decided" : undefined } })}
      />
      {tab === "decided" ? <DecisionsList onUndone={() => void load()} /> : error ? (
        <div className="flex items-center justify-center gap-3 py-16 text-[14px] text-osu-red-light">
          {error}
          <button type="button" onClick={() => void load()} className="cursor-pointer font-semibold text-osu-l2 hover:text-white">Retry</button>
        </div>
      ) : !cases ? (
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
          busy={busy}
          onStep={(by) => open(cases[cases.indexOf(current) + by], true)}
          onList={() => open(undefined)}
          onDecide={(action, playKeys) => void decide(action, playKeys)}
        />
      ) : <CaseList cases={cases} idOf={caseId} onOpen={(entry) => open(entry)} />}
      <AdminToasts />
    </div>
  );
}
