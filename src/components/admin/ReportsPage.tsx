import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, RefreshCw, type LucideIcon } from "lucide-react";

import { Skeleton } from "../ui/LoadingSkeleton";

/* The pieces both tabs of /admin/bug-reports are built from, so Reports and
   Labels read as one page: title tabs, status tabs, the filter row, cards. */

export type ReportView = "reports" | "labels";

const VIEWS: Array<{ value: ReportView; label: string }> = [
  { value: "reports", label: "Reports" },
  { value: "labels", label: "Labels" },
];

export const CARD_CLASS = "overflow-hidden rounded-xl bg-osu-b4/60";

export function ReportsPage({ view, onView, loading, onRefresh, children }: {
  view: ReportView;
  onView: (view: ReportView) => void;
  loading: boolean;
  onRefresh: () => void;
  children: ReactNode;
}) {
  return (
    <div className="flex-1 bg-osu-b5 min-h-[calc(100vh-60px)]">
      <div className="mx-auto max-w-[1000px] px-4 py-6 sm:px-5">
        <div className="flex items-center justify-between gap-3">
          <h1 className="flex items-baseline gap-[18px] text-[19px] font-extrabold tracking-[-0.01em]">
            {VIEWS.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-current={view === option.value ? "page" : undefined}
                onClick={() => onView(option.value)}
                className={`cursor-pointer transition-colors duration-[120ms] ${view === option.value ? "text-white" : "text-osu-f1 hover:text-osu-l1"}`}
              >
                {option.label}
              </button>
            ))}
          </h1>
          <button
            type="button"
            onClick={onRefresh}
            aria-label="Refresh"
            title="Refresh"
            className="inline-flex h-[30px] w-[30px] cursor-pointer items-center justify-center rounded-md bg-white/[0.05] text-osu-f1 transition-colors duration-[120ms] hover:text-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** A red count of what is waiting unread. */
export function UnreadBadge({ count }: { count: number }) {
  return (
    <span
      title={`${count} unread`}
      className="inline-flex h-4 min-w-4 items-center justify-center self-center rounded-full bg-osu-red px-1 text-[11px] font-bold tabular-nums leading-none text-white"
    >
      {count}
    </span>
  );
}

export function StatusTabs<T extends string>({ value, options, onChange }: {
  value: T;
  options: Array<{ value: T; label: string; count: number; Icon: LucideIcon; tone: string; hint?: string; unread?: number }>;
  onChange: (value: T) => void;
}) {
  return (
    <div className="mt-3.5 flex gap-4 overflow-x-auto shadow-[inset_0_-1px_0_rgba(255,255,255,0.07)] [scrollbar-width:none]">
      {options.map((option) => {
        const active = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            title={option.hint}
            onClick={() => onChange(option.value)}
            className={`relative flex shrink-0 cursor-pointer items-center gap-1.5 pb-2.5 pt-2 text-[14px] font-semibold transition-colors duration-[120ms] ${
              active ? "text-white" : "text-osu-f1 hover:text-osu-l1"
            }`}
          >
            <option.Icon className={`h-3.5 w-3.5 shrink-0 ${option.tone}`} />
            <span className="flex items-baseline gap-1.5">
              {option.label}
              <span className="text-[13px] tabular-nums opacity-75">{option.count}</span>
            </span>
            {option.unread ? <UnreadBadge count={option.unread} /> : null}
            {active ? <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-osu-pink" /> : null}
          </button>
        );
      })}
    </div>
  );
}

export function FilterToggle({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[7px] px-3 text-[12.5px] font-semibold transition-colors duration-[120ms] ${
        active ? "bg-osu-pink/15 text-osu-pink-light hover:bg-osu-pink/20" : "bg-white/[0.05] text-osu-f1 hover:bg-white/[0.08] hover:text-osu-l1"
      }`}
    >
      {children}
    </button>
  );
}

export interface FilterOption {
  value: string;
  label: string;
  count?: number;
}

function MenuOption({ label, count, active, onClick }: { label: string; count?: number; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={active}
      onClick={onClick}
      className={`flex h-7 w-full cursor-pointer items-center justify-between gap-3 rounded-md px-2.5 text-[13px] font-semibold transition-colors duration-[120ms] ${
        active ? "bg-white/[0.09] text-white" : "text-osu-l1 hover:bg-white/[0.05] hover:text-white"
      }`}
    >
      <span className="truncate">{label}</span>
      {count != null ? <span className="text-[12px] font-normal tabular-nums text-osu-f1">{count}</span> : null}
    </button>
  );
}

/** One dropdown of the filter bar. The first option clears it; more than one
    group lays the groups out as columns (Players say: Rice beside LN). */
export function FilterMenu({ label, value, valueLabel, all, groups, onChange }: {
  label: string;
  value: string | null;
  valueLabel: string;
  all: string;
  groups: Array<{ title?: string; options: FilterOption[] }>;
  onChange: (value: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const shown = groups.filter((group) => group.options.length > 0);
  const columns = shown.length > 1;
  const pick = (next: string | null) => {
    onChange(next);
    setOpen(false);
  };
  const active = value != null;
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((previous) => !previous)}
        className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[7px] pl-3 pr-2.5 text-[12.5px] font-semibold transition-colors duration-[120ms] ${
          active ? "bg-osu-pink/15 text-osu-pink-light hover:bg-osu-pink/20" : "bg-white/[0.05] text-white hover:bg-white/[0.08]"
        }`}
      >
        <span className={active ? "opacity-80" : "text-osu-f1"}>{label}</span>
        <span>{valueLabel}</span>
        <ChevronDown className={`h-3.5 w-3.5 opacity-60 transition-transform duration-150 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div
          role="listbox"
          aria-label={label}
          className={`absolute left-0 top-full z-30 mt-1.5 max-w-[calc(100vw-2rem)] rounded-[10px] bg-osu-b5 p-2 shadow-[0_12px_32px_rgba(0,0,0,0.5)] ${columns ? "w-[380px]" : "w-[210px]"}`}
        >
          <MenuOption label={all} active={value == null} onClick={() => pick(null)} />
          <div className={columns ? "grid grid-cols-2 gap-x-2" : ""}>
            {shown.map((group) => (
              <div key={group.title ?? "options"}>
                {group.title ? <div className="px-2.5 pb-1 pt-2 text-[11px] text-osu-f1">{group.title}</div> : null}
                {group.options.map((option) => (
                  <MenuOption key={option.value} label={option.label} count={option.count} active={value === option.value} onClick={() => pick(option.value)} />
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function Sep() {
  return <span aria-hidden className="h-3 w-px shrink-0 bg-white/15" />;
}

export function ActionButton({ icon: Icon, label, hint, tone, disabled, onClick }: {
  icon: LucideIcon;
  label: string;
  hint: string;
  tone: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      title={hint}
      className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md bg-white/[0.05] px-2.5 text-[11.5px] font-semibold text-osu-l1 transition-colors duration-[120ms] hover:bg-white/[0.09] disabled:cursor-default disabled:opacity-50 ${tone}`}
    >
      <Icon className="h-3.5 w-3.5" />
      {label}
    </button>
  );
}

export function CardSkeletons() {
  return (
    <div className="space-y-4">
      {Array.from({ length: 3 }, (_, index) => (
        <div key={index} className={`${CARD_CLASS} space-y-2 p-3.5`}>
          <Skeleton className="h-[15px] w-[240px] rounded" />
          <Skeleton className="h-[13px] w-[420px] max-w-full rounded" />
        </div>
      ))}
    </div>
  );
}

export function EmptyBoard({ children }: { children: ReactNode }) {
  return <div className="py-14 text-center text-[13px] text-osu-f1">{children}</div>;
}
