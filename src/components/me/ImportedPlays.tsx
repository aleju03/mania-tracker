import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { useLingui } from "@lingui/react/macro";

import { fetchMyImports, removeMyImports, removeMyTrackedScores, type MyDataPage, type MyImportedPlay, type MyImportName } from "../../lib/my-data";
import { FeedSearch, Pagination } from "./feed-controls";
import { ImportProgressRow, useImportProgress } from "./ImportProgressRow";
import { coverThumb, MeScoreRow } from "./MeScoreRow";
import { RemovalPill, RemovePlaysSheet } from "./RemovePlaysSheet";

/** Names shown before "Show all": a folder of old replays can hold dozens. */
const NAMES_SHOWN = 10;
/** Most plays one removal request may name. */
const REMOVE_AT_ONCE = 200;

/*
 * The plays a player imported from their computer, by the name on the replay,
 * and removing one, a few, or a whole name.
 */
export function ImportedPlays({ onlyWithPlays = false, mapProps, onRemoved }: {
  /** Outside the tabs: draws nothing, and carries its own title, unless there are plays. */
  onlyWithPlays?: boolean;
  /** What opens a row's map. */
  mapProps: (play: MyImportedPlay) => { onOpen?: () => void; onPrefetch?: () => void };
  onRemoved: () => void;
}) {
  const { t } = useLingui();
  const [page, setPage] = useState<(MyDataPage<MyImportedPlay> & { names: MyImportName[] }) | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState<string | null>(null);
  const [allNames, setAllNames] = useState(false);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [sheetOpen, setSheetOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Counts down in the sheet while a long removal runs. */
  const [remaining, setRemaining] = useState<number | null>(null);
  const requestRef = useRef(0);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const timeout = window.setTimeout(() => setSearch(query.trim()), 250);
    return () => window.clearTimeout(timeout);
  }, [query]);

  /** `counts` are the names and the total, which turning a page leaves as they were. */
  const loadPage = useCallback(async (pageIndex: number, counts = true) => {
    const request = ++requestRef.current;
    setLoading(true);
    const next = await fetchMyImports({ data: { pageIndex, name: name ?? undefined, query: search || undefined, pageOnly: !counts } }).catch(() => null);
    if (requestRef.current !== request || !mountedRef.current) return;
    setLoading(false);
    setFailed(!next);
    if (!next) return;
    const { names, total } = next;
    if (names == null || total == null) {
      // An empty page means plays went elsewhere meanwhile, so the counts are old.
      if (next.items.length === 0) return void loadPage(pageIndex);
      return setPage((current) => current && { ...current, items: next.items, limit: next.limit, offset: next.offset });
    }
    // The name, or the last page, went with the plays just removed.
    if (name != null && !names.some((entry) => entry.name === name)) return setName(null);
    if (next.items.length === 0 && total > 0 && pageIndex > 0) return void loadPage(Math.ceil(total / next.limit) - 1);
    setPage({ ...next, names, total });
  }, [name, search]);

  useEffect(() => {
    void loadPage(0);
  }, [loadPage]);

  const pageIndexRef = useRef(0);
  const importing = useImportProgress(() => {
    void loadPage(pageIndexRef.current);
    onRemoved();
  });

  const pageIndex = page ? Math.floor(page.offset / Math.max(1, page.limit)) : 0;
  pageIndexRef.current = pageIndex;
  const names = page?.names ?? [];
  const totalPlays = names.reduce((sum, entry) => sum + entry.plays, 0);
  const scopePlays = name == null ? totalPlays : names.find((entry) => entry.name === name)?.plays ?? 0;

  const pickName = (next: string | null) => {
    setSelected(new Set());
    setError(null);
    setName(next);
  };

  const removeSelected = async () => {
    setBusy(true);
    setError(null);
    const ids = [...selected];
    let ok = true;
    for (let start = 0; ok && start < ids.length; start += REMOVE_AT_ONCE) {
      const result = await removeMyTrackedScores({ data: { scoreIdentities: ids.slice(start, start + REMOVE_AT_ONCE) } }).catch(() => ({ ok: false }));
      ok = result.ok;
    }
    if (!mountedRef.current) return;
    setBusy(false);
    if (!ok) return setError(t`Couldn't remove those plays right now. Try again in a moment.`);
    setSelected(new Set());
    onRemoved();
    await loadPage(pageIndex);
  };

  // The backend takes a slice per call, so a folder of thousands never holds one request open.
  const removeScope = async () => {
    setBusy(true);
    setError(null);
    let ok = true;
    let left = scopePlays;
    while (ok && left > 0 && mountedRef.current) {
      const result = await removeMyImports({ data: name == null ? { all: true } : { name } }).catch(() => null);
      ok = !!result?.ok && (result.removed > 0 || result.remaining === 0);
      if (ok && result) {
        left = result.remaining;
        if (mountedRef.current && left > 0) setRemaining(left);
      }
    }
    if (!mountedRef.current) return;
    setBusy(false);
    setSelected(new Set());
    if (ok) setSheetOpen(false);
    else setError(t`Couldn't remove those plays right now. Try again in a moment.`);
    setRemaining(null);
    onRemoved();
    await loadPage(0);
  };

  const covers = (page?.items ?? []).map(coverThumb).filter((cover): cover is string => cover != null).slice(0, 3);
  const progressRow = importing.progress ? (
    <ImportProgressRow progress={importing.progress} covers={covers} busy={importing.busy} failed={importing.failed} onChange={importing.change} />
  ) : null;

  if (onlyWithPlays && totalPlays === 0 && !progressRow) return null;
  if (!page) {
    return failed ? (
      <Notice>{t`Couldn't load your imported plays. Try again in a moment.`}</Notice>
    ) : (
      <div className="flex justify-center py-8 text-osu-f1">
        <Loader2 className="h-4 w-4 animate-spin" />
      </div>
    );
  }
  if (totalPlays === 0) {
    return progressRow ?? <Notice>{t`No imported plays yet.`}</Notice>;
  }

  const shownNames = allNames ? names : names.filter((entry, index) => index < NAMES_SHOWN || entry.name === name);
  return (
    <div className="space-y-2">
      {onlyWithPlays ? <h2 className="text-[15px] font-bold text-white">{t`Imported plays`}</h2> : null}
      <div className="rounded-lg border border-osu-b3/20 bg-osu-b4 p-2">
        <FeedSearch value={query} onChange={setQuery} />
      </div>
      <div className="flex items-start gap-2">
        {/* translate="no": player names, and counts that drop as plays go. */}
        <div translate="no" className="flex min-w-0 flex-1 flex-wrap gap-1.5" role="group" aria-label={t`Player name`}>
          {names.length > 1 ? <NameChip label={t`All names`} plays={totalPlays} active={name == null} onClick={() => pickName(null)} /> : null}
          {shownNames.map((entry) => (
            <NameChip
              key={entry.name}
              label={entry.name || t`No name`}
              plays={entry.plays}
              active={name === entry.name || names.length === 1}
              onClick={() => pickName(name === entry.name || names.length === 1 ? null : entry.name)}
            />
          ))}
          {shownNames.length < names.length ? (
            <button type="button" onClick={() => setAllNames(true)} className="px-2 py-1 text-[12px] font-semibold text-osu-f1 transition-colors cursor-pointer hover:text-white">
              {t`Show all`}
            </button>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => {
            setError(null);
            setSelected(new Set());
            setSheetOpen(true);
          }}
          className="shrink-0 px-2 py-1 text-[12px] font-semibold text-osu-f1 transition-colors cursor-pointer hover:text-osu-red-light"
        >
          {t`Remove all`}
        </button>
      </div>
      {progressRow}
      {failed ? <div className="text-center text-[12px] text-osu-red-light">{t`Couldn't load your imported plays. Try again in a moment.`}</div> : null}
      {page.items.length === 0 ? (
        <Notice>{t`No imported plays match that search.`}</Notice>
      ) : (
        <div translate="no" className={`space-y-1.5 transition-opacity ${loading ? "opacity-60" : ""}`}>
          {page.items.map((play) => (
            <MeScoreRow
              key={play.scoreIdentity}
              score={play}
              importedAs={name == null && names.length > 1 ? play.importedAs || t`No name` : undefined}
              held={play.held}
              selected={selected.has(play.scoreIdentity)}
              onToggleSelected={busy ? undefined : () => {
                setError(null);
                setSelected((current) => {
                  const next = new Set(current);
                  if (!next.delete(play.scoreIdentity)) next.add(play.scoreIdentity);
                  return next;
                });
              }}
              {...mapProps(play)}
            />
          ))}
          <Pagination pageIndex={pageIndex} total={page.total} limit={page.limit} loading={loading} onPageChange={(next) => loadPage(next, false)} />
        </div>
      )}
      {sheetOpen ? (
        <RemovePlaysSheet
          kind="imports"
          plays={page.items.slice(0, 3)}
          count={remaining ?? scopePlays}
          playerName={name ?? (names.length === 1 ? names[0].name : undefined)}
          busy={busy}
          error={error}
          onRemove={() => void removeScope()}
          onClose={() => {
            setError(null);
            setSheetOpen(false);
          }}
        />
      ) : (
        <RemovalPill
          count={selected.size}
          busy={busy}
          error={error}
          onConfirm={() => void removeSelected()}
          onClear={() => {
            setError(null);
            setSelected(new Set());
          }}
        />
      )}
    </div>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return <div className="rounded-xl border border-dashed border-osu-b3/30 bg-osu-b4/40 p-8 text-center text-[13px] text-osu-f1">{children}</div>;
}

function NameChip({ label, plays, active, onClick }: { label: string; plays: number; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`flex max-w-full items-center gap-1.5 rounded-md px-2.5 py-1 text-[12px] font-semibold transition-colors cursor-pointer ${
        active ? "bg-osu-pink/15 text-white" : "bg-osu-b4 text-osu-l2 hover:brightness-110"
      }`}
    >
      <span className="truncate">{label}</span>
      <span className={`tabular-nums ${active ? "text-osu-pink-light" : "text-osu-f1"}`}>{plays.toLocaleString("en-US")}</span>
    </button>
  );
}
