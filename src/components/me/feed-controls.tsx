import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { useLingui } from "@lingui/react/macro";

/* The map search and the pagination every play list on My Stats uses. */

export function FeedSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { t } = useLingui();
  return (
    <div className="relative min-w-0">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-osu-f1" />
      <input
        type="text"
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        placeholder={t`search maps...`}
        aria-label={t`Search maps`}
        className="h-8 w-full rounded-md border border-osu-b3/30 bg-osu-b5/70 pl-8 pr-8 text-[12px] text-white outline-none transition-colors placeholder:text-osu-f1/70 focus:border-osu-pink/40"
      />
      {value ? (
        <button
          type="button"
          aria-label={t`Clear search`}
          onClick={() => onChange("")}
          className="absolute right-1.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-osu-f1 transition-colors hover:bg-osu-b3/50 hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );
}

function paginationPages(pageIndex: number, pageCount: number): Array<number | "gap"> {
  if (pageCount <= 7) return Array.from({ length: pageCount }, (_, i) => i);
  const pages = new Set([0, pageCount - 1, pageIndex - 1, pageIndex, pageIndex + 1]);
  const sorted = [...pages]
    .filter((page) => page >= 0 && page < pageCount)
    .sort((a, b) => a - b);
  const out: Array<number | "gap"> = [];
  for (const page of sorted) {
    const previous = out[out.length - 1];
    if (typeof previous === "number" && page - previous > 1) out.push("gap");
    out.push(page);
  }
  return out;
}

export function Pagination({
  pageIndex,
  total,
  limit,
  loading,
  onPageChange,
}: {
  pageIndex: number;
  total: number;
  limit: number;
  loading: boolean;
  onPageChange: (pageIndex: number) => void | Promise<void>;
}) {
  const { t } = useLingui();
  const safeLimit = Math.max(1, limit);
  const pageCount = Math.max(1, Math.ceil(total / safeLimit));
  if (pageCount <= 1) return null;
  const first = pageIndex * safeLimit + 1;
  const last = Math.min(total, (pageIndex + 1) * safeLimit);
  const go = (next: number) => {
    if (next < 0 || next >= pageCount || next === pageIndex || loading) return;
    void onPageChange(next);
  };
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
      {/* translate="no": the total climbs live with every tracked play. */}
      <div translate="no" className="text-[10px] font-semibold text-osu-f1 tabular-nums">
        {first}-{last} of {total.toLocaleString("en-US")}
      </div>
      <div className="flex items-center gap-1">
        <PaginationIconButton label={t`Previous page`} disabled={loading || pageIndex === 0} onClick={() => go(pageIndex - 1)}>
          <ChevronLeft className="h-3.5 w-3.5" />
        </PaginationIconButton>
        {paginationPages(pageIndex, pageCount).map((page, i) => page === "gap" ? (
          <span key={`gap-${i}`} className="px-1 text-[10px] font-semibold text-osu-f1">...</span>
        ) : (
          <button
            key={page}
            type="button"
            disabled={loading || page === pageIndex}
            onClick={() => go(page)}
            className={`h-7 min-w-7 rounded-md px-2 text-[11px] font-semibold transition-colors ${
              page === pageIndex
                ? "bg-osu-pink/15 text-osu-pink-light"
                : "bg-osu-b4 text-osu-l2 hover:bg-osu-pink/10 hover:text-osu-pink-light"
            } disabled:cursor-default disabled:opacity-80`}
          >
            {page + 1}
          </button>
        ))}
        <PaginationIconButton label={t`Next page`} disabled={loading || pageIndex >= pageCount - 1} onClick={() => go(pageIndex + 1)}>
          <ChevronRight className="h-3.5 w-3.5" />
        </PaginationIconButton>
      </div>
    </div>
  );
}

function PaginationIconButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
      <button
        type="button"
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
        className="flex h-7 w-7 items-center justify-center rounded-md bg-osu-b4 text-osu-l2 transition-colors hover:bg-osu-pink/10 hover:text-osu-pink-light disabled:cursor-default disabled:opacity-40"
      >
        {children}
      </button>
  );
}
