import { useState } from "react";

import { refreshAdminMapSet, type AdminMapSetRefresh } from "../../lib/admin-map-refresh";
import { useAuth } from "../../lib/auth-context";
import { canUseAdminFeatures } from "../../lib/auth-shared";

/** The map card's "Update from osu!", for admins: takes the set as osu! has it now. */
export function AdminRefreshMapButton({ beatmapsetId }: { beatmapsetId: number }) {
  const admin = canUseAdminFeatures(useAuth());
  // Keyed by set: the card stays mounted while another map replaces this one.
  return admin && beatmapsetId > 0 ? <RefreshButton key={beatmapsetId} beatmapsetId={beatmapsetId} /> : null;
}

function resultLabel(result: AdminMapSetRefresh): string {
  if (result.status === "not_found") return "Not on osu! anymore";
  return result.changed + result.added + result.removed > 0 ? "Updated, reload to see it" : "Already up to date";
}

function RefreshButton({ beatmapsetId }: { beatmapsetId: number }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AdminMapSetRefresh | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult(await refreshAdminMapSet({ data: { beatmapsetId } }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        disabled={busy || result != null}
        onClick={() => void refresh()}
        className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-white/[0.07] px-3 py-2 text-[12px] font-semibold text-osu-l2 hover:bg-white/[0.12] hover:text-white transition-colors cursor-pointer disabled:cursor-default disabled:opacity-60 sm:justify-start"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5" aria-hidden="true">
          <path d="M20 11a8 8 0 0 0-14.3-4L3 9.5" />
          <path d="M3 4v5.5h5.5" />
          <path d="M4 13a8 8 0 0 0 14.3 4l2.7-2.5" />
          <path d="M21 20v-5.5h-5.5" />
        </svg>
        {busy ? "Updating..." : result ? resultLabel(result) : "Update from osu!"}
      </button>
      {error ? <span role="alert" className="col-span-2 self-center text-[12px] text-osu-red-light">{error}</span> : null}
    </>
  );
}
