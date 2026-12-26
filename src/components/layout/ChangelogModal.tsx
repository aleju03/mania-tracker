import { lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, startTransition, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { Link } from "@tanstack/react-router";
import { AnimatePresence, motion, stagger, useAnimate, useReducedMotion } from "framer-motion";
import { Bell, BellRing, ChevronRight, Search, X } from "lucide-react";

import { ChangelogBacklog, useBacklog } from "#/components/layout/ChangelogBacklog";
import { ChangelogGraph, KIND_TEXT, KINDS, kindCounts, type GraphBar } from "#/components/layout/ChangelogGraph";
import { Skeleton } from "#/components/ui/LoadingSkeleton";
import { CELEBRATIONS, UPDATES, type ChangelogUpdate } from "#/data/changelog";
import { track } from "#/lib/analytics";
import { useAuth } from "#/lib/auth-context";
import { changelogKind, formatReleaseAge, groupUpdatesByDay, markChangelogSeen, type ChangelogKind } from "#/lib/changelog";
import { canEditBacklog } from "#/lib/changelog-backlog";
import { formatDate, intlLocaleTag } from "#/lib/format";
import type { HashiRelease } from "#/lib/hashi-changelog";
import { fetchHashiChangelog } from "#/lib/hashi-changelog-server";
import { formatDateTime } from "#/lib/intl-formatters";
import { useLocale } from "#/lib/locale-context";
import type { AppLocale } from "#/lib/locale";
import { useMediaQuery } from "#/lib/use-media-query";
import { Trans, useLingui } from "@lingui/react/macro";
import { useAppStore, useChangelogNotify } from "#/store";

const ChangelogCelebration = lazy(() => import("./ChangelogCelebration"));

type App = "site" | "hashi";

// Product names, the same in every language.
const APPS: { id: App; name: string; icon: string }[] = [
  { id: "site", name: "Mania Tracker", icon: "/images/favicon-256.png" },
  { id: "hashi", name: "Hashi", icon: "/images/hashi-icon.png" },
];

/** One day of the site's updates, or one Hashi release. */
interface Release {
  id: string;
  date: string;
  /** Hashi's version. Site days have none. */
  version?: string;
  updates: ChangelogUpdate[];
}

/** New things first, fixes last. */
const byKind = (updates: ChangelogUpdate[]) => KINDS.flatMap((kind) => updates.filter((update) => changelogKind(update) === kind));

const SITE_RELEASES: Release[] = groupUpdatesByDay(UPDATES).map((day) => ({ id: day.date, date: day.date, updates: byKind(day.updates) }));
const NEWEST_DATE = SITE_RELEASES[0]?.date ?? "";

/** A release longer than this opens with its first lines and a button for the rest. */
const LONG_RELEASE = 9;
const LONG_RELEASE_SHOWN = 5;

/** Releases drawn as the modal opens. The rest follow, so the opening isn't held up by the whole history. */
const FIRST_DRAWN = 4;

// Kept for the visit, so reopening the changelog doesn't ask again.
let hashiCache: Release[] | null = null;

const toRelease = (release: HashiRelease): Release => ({ id: release.version, ...release, updates: byKind(release.updates) });

/** Hashi's releases once `wanted`: null while loading, "failed" when they could not be read. */
function useHashiReleases(wanted: boolean): { releases: Release[] | null | "failed"; retry: () => void } {
  const [releases, setReleases] = useState<Release[] | null | "failed">(hashiCache);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!wanted || hashiCache) return;
    let live = true;
    setReleases(null);
    fetchHashiChangelog()
      .then((list) => {
        hashiCache = list?.map(toRelease) ?? null;
        if (live) setReleases(hashiCache ?? "failed");
      })
      .catch(() => {
        if (live) setReleases("failed");
      });
    return () => {
      live = false;
    };
  }, [wanted, attempt]);
  return { releases, retry: useCallback(() => setAttempt((value) => value + 1), []) };
}

/** The releases with a line that has the text, holding only those lines. */
function searchReleases(releases: Release[], needle: string): Release[] {
  if (!needle) return releases;
  const has = (text: string) => text.toLowerCase().includes(needle);
  return releases.flatMap((release) => {
    if (release.version?.startsWith(needle)) return [release];
    const updates = release.updates.filter((update) => has(update.text) || update.more?.some((part) => has(part.text)));
    return updates.length > 0 ? [{ ...release, updates }] : [];
  });
}

/** What the list says about a release: its headline features when it has several, or its first line. */
function releaseSummary(release: Release): string {
  const names = release.updates.flatMap((update) => (update.bold ? [update.bold] : []));
  if (names.length < 2) return release.updates[0]?.text ?? "";
  return names.map((name) => name.charAt(0).toUpperCase() + name.slice(1)).join(", ");
}

/** The month a site day is in, or the "1.3" a Hashi release belongs to. */
const jumpKey = (release: Release) => (release.version ? release.version.split(".").slice(0, 2).join(".") : release.date.slice(0, 7));

/** "Oct 5" or "Oct", with the year only once the history reaches into another one. */
function formatShortDate(date: string, locale: AppLocale, part: "day" | "month"): string {
  const sameYear = date.slice(0, 4) === NEWEST_DATE.slice(0, 4);
  return formatDateTime(new Date(`${date}T00:00:00Z`), intlLocaleTag(locale), {
    month: "short",
    ...(part === "day" ? { day: "numeric" } : {}),
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone: "UTC",
  });
}

/** A word whose letters wave gently. */
function WavingWord({ word }: { word: string }) {
  const reduceMotion = useReducedMotion();
  const [scope, animate] = useAnimate<HTMLSpanElement>();

  // Start the loop explicitly: the modal's AnimatePresence disables initial
  // animations, which would also suppress a declarative loop on these letters.
  useEffect(() => {
    if (!scope.current) return;
    const animation = animate("span", {
      x: 0,
      y: reduceMotion ? 0 : [0, -1.5, 0],
      rotate: 0,
    }, reduceMotion ? { duration: 0 } : {
      duration: 1.8,
      delay: stagger(0.14),
      repeat: Infinity,
      ease: "easeInOut",
    });
    return () => animation.stop();
  }, [animate, reduceMotion, scope, word]);

  return (
    <strong className="inline-block whitespace-nowrap font-bold tracking-[0.04em] text-osu-c1">
      <span className="sr-only">{word}</span>
      <span ref={scope} aria-hidden="true">
        {Array.from(word).map((letter, index) => (
          <span key={index} className="inline-block">
            {letter}
          </span>
        ))}
      </span>
    </strong>
  );
}

function UpdateText({ update }: { update: ChangelogUpdate }) {
  const wrap = (value: string, word: string | undefined, render: (word: string) => ReactNode, rest: (value: string) => ReactNode): ReactNode => {
    const start = word ? value.indexOf(word) : -1;
    if (!word || start === -1) return rest(value);
    return (
      <>
        {rest(value.slice(0, start))}
        {render(word)}
        {rest(value.slice(start + word.length))}
      </>
    );
  };
  const renderBold = (value: string) =>
    wrap(value, update.bold, (word) => <strong className="font-bold text-white">{word}</strong>, (rest) => rest);
  const renderLabel = (value: string) => wrap(value, update.label, (word) => <em>{word}</em>, renderBold);
  const renderReference = (value: string) =>
    wrap(value, update.reference?.text, (word) => (
      <a href={update.reference?.href} target="_blank" rel="noopener noreferrer" className="text-osu-pink underline underline-offset-2 hover:text-osu-pink-light">
        {word}
      </a>
    ), renderLabel);
  return <>{wrap(update.text, update.emphasis, (word) => <WavingWord word={word} />, renderReference)}</>;
}

/** Pink floods out from the bell when it turns on, and the bell swings once. */
function NotifyToggle({ on, onChange, compact }: { on: boolean; onChange: (on: boolean) => void; /** Only the bell, for phones. */ compact: boolean }) {
  const { t } = useLingui();
  const reduceMotion = useReducedMotion();
  const [bell, animateBell] = useAnimate<HTMLSpanElement>();
  const ease = [0.3, 0, 0.2, 1] as const;

  const toggle = () => {
    const next = !on;
    onChange(next);
    if (next && !reduceMotion && bell.current) {
      void animateBell(bell.current, { rotate: [0, -24, 18, -12, 7, -3, 0] }, { duration: 0.75, ease: "easeOut" });
    }
  };

  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={t`Notify me`}
      title={t`Shows a dot on the changelog link when there are new updates`}
      onClick={toggle}
      className={`relative inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 overflow-hidden rounded-full bg-osu-b3/70 pl-2.5 ${compact ? "pr-2.5" : "pr-3"} text-[11px] font-semibold transition-[color,filter] duration-200 hover:brightness-110 ${
        on ? "text-white" : "text-osu-f1 hover:text-white"
      }`}
    >
      {/* Scaled rather than clip-path animated: a transform stays on the compositor, a clip-path repaints every frame. */}
      <motion.span
        aria-hidden="true"
        className="absolute left-[17px] top-1/2 -ml-[120px] -mt-[120px] size-[240px] rounded-full bg-osu-pink"
        initial={false}
        animate={{ scale: on ? 1 : 0 }}
        transition={{ duration: reduceMotion ? 0 : 0.4, ease }}
      />
      <span ref={bell} aria-hidden="true" className="relative grid origin-[50%_15%] place-items-center">
        {on ? <BellRing className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5" />}
      </span>
      {/* Both labels share one cell so the pill keeps its width while they roll past each other. */}
      <span aria-hidden="true" className={compact ? "hidden" : "relative grid overflow-hidden"}>
        <motion.span
          className="[grid-area:1/1]"
          initial={false}
          animate={{ y: on ? "-110%" : "0%" }}
          transition={{ duration: reduceMotion ? 0 : 0.28, ease }}
        >
          <Trans>Notify me</Trans>
        </motion.span>
        <motion.span
          className="[grid-area:1/1]"
          initial={false}
          animate={{ y: on ? "0%" : "110%" }}
          transition={{ duration: reduceMotion ? 0 : 0.28, ease }}
        >
          <Trans>Notifying</Trans>
        </motion.span>
      </span>
    </button>
  );
}

const ICON_BUTTON = "cursor-pointer rounded-md p-1.5 text-osu-f1 transition-colors hover:bg-osu-b3/60 hover:text-white";

function SearchField({ query, onChange, onClose, className }: { query: string; onChange: (query: string) => void; /** Leaves the search, where it opens over something else. */ onClose?: () => void; className: string }) {
  const { t } = useLingui();
  return (
    <label className={`flex items-center gap-2 rounded-lg bg-osu-b6/60 px-3 text-osu-f1 focus-within:text-white ${className}`}>
      <Search className="h-3.5 w-3.5 shrink-0" />
      <input
        type="search"
        autoFocus={onClose !== undefined}
        value={query}
        onChange={(event) => onChange(event.target.value)}
        placeholder={t`Search updates`}
        // 16px on phones: iOS zooms the page into anything smaller.
        className="min-w-0 flex-1 bg-transparent text-[13px] text-white outline-none placeholder:text-osu-f1 max-md:text-[16px] [&::-webkit-search-cancel-button]:hidden"
      />
      {query || onClose ? (
        <button
          type="button"
          onClick={() => {
            onChange("");
            onClose?.();
          }}
          aria-label={t`Clear search`}
          className="cursor-pointer text-osu-f1 hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </label>
  );
}

function Picture({ image }: { image: NonNullable<ChangelogUpdate["image"]> }) {
  return (
    <img
      src={image.src}
      alt={image.alt}
      width={image.width}
      height={image.height}
      loading="lazy"
      decoding="async"
      className="mb-3 mt-1.5 h-auto max-w-full rounded-lg"
    />
  );
}

function UpdateRow({ update, onClose }: { update: ChangelogUpdate; onClose: () => void }) {
  return (
    <div>
      {update.to && !update.reference ? (
        <Link
          to={update.to}
          search={update.search}
          onClick={onClose}
          className="group -mx-2 flex items-baseline gap-2 rounded-md px-2 py-1.5 transition-colors hover:bg-white/[0.04] hover:text-white"
        >
          <span className="min-w-0 flex-1"><UpdateText update={update} /></span>
          <ChevronRight className="relative top-[3px] h-3.5 w-3.5 shrink-0 self-start text-osu-f1 opacity-0 transition-opacity group-hover:opacity-100" />
        </Link>
      ) : (
        <p className="py-1.5"><UpdateText update={update} /></p>
      )}
      {update.image ? <Picture image={update.image} /> : null}
      {update.more?.map((part) => (
        <div key={part.text}>
          <p className="py-1.5">{part.text}</p>
          {part.image ? <Picture image={part.image} /> : null}
        </div>
      ))}
    </div>
  );
}

/** One release in the reader. Memoized: scrolling moves the highlight in the list, not these. */
const ReleaseSection = memo(function ReleaseSection({ release, latest, searching, wide, onClose }: {
  release: Release;
  latest: boolean;
  /** Search results are never folded, so a match can't hide behind the button. */
  searching: boolean;
  wide: boolean;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const locale = useLocale();
  const [expanded, setExpanded] = useState(false);
  const kindLabel: Record<ChangelogKind, string> = {
    new: t({ message: "New", context: "changelog kind" }),
    change: t`Changed`,
    fix: t`Fixed`,
  };
  const { updates, version, date } = release;
  const folded = updates.length > LONG_RELEASE && !expanded && !searching;
  const shown = folded ? updates.slice(0, LONG_RELEASE_SHOWN) : updates;
  const hidden = updates.length - shown.length;
  const celebration = version || searching ? undefined : CELEBRATIONS[date];
  const day = wide ? formatDate(date, "UTC", locale) : formatShortDate(date, locale, "day");

  return (
    <section data-release={release.id} className="border-b border-white/[0.07] px-4 py-5 last:min-h-full last:border-b-0 md:px-8 md:py-7">
      <div className="flex items-baseline gap-2.5">
        <h2 className="text-[21px] font-bold leading-tight tabular-nums text-white md:text-[26px]">{version ?? day}</h2>
        <span className="text-[12px] text-osu-f1 md:text-[13px]" suppressHydrationWarning>
          {version ? day : formatReleaseAge(date, Date.now(), locale)}
        </span>
        {version && latest ? (
          <Link to="/hashi" onClick={onClose} className="ml-auto self-center rounded-full bg-osu-pink px-3.5 py-1.5 text-[12px] font-bold text-white transition-[filter] hover:brightness-110">
            <Trans>Download</Trans>
          </Link>
        ) : null}
      </div>
      {celebration ? (
        <Suspense fallback={<div className="mb-6 mt-5 h-24 sm:h-32" />}>
          <div className="mt-5"><ChangelogCelebration celebration={celebration} /></div>
        </Suspense>
      ) : null}
      <div className="mt-2 text-[14.5px] leading-relaxed text-osu-c2/90 md:text-[15px]">
        {shown.map((update, index) => {
          const kind = changelogKind(update);
          const opens = index === 0 || changelogKind(shown[index - 1]) !== kind;
          return (
            <div key={update.text}>
              {opens ? <h3 className={`text-[14px] font-bold ${KIND_TEXT[kind]} ${index > 0 ? "mt-4" : "mt-3"}`}>{kindLabel[kind]}</h3> : null}
              <UpdateRow update={update} onClose={onClose} />
            </div>
          );
        })}
        {hidden > 0 ? (
          <button type="button" onClick={() => setExpanded(true)} className="mt-1 cursor-pointer text-[13px] font-semibold text-osu-pink transition-colors hover:text-osu-pink-light">
            <Trans>Show {hidden} more</Trans>
          </button>
        ) : null}
      </div>
    </section>
  );
});

/** Scrolls a list just enough to show one of its items, leaving everything around the list still. */
function keepInView(list: HTMLElement, item: HTMLElement) {
  const box = list.getBoundingClientRect();
  const at = item.getBoundingClientRect();
  if (at.top < box.top) list.scrollTop += at.top - box.top;
  else if (at.bottom > box.bottom) list.scrollTop += at.bottom - box.bottom;
}

export function ChangelogModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useLingui();
  const locale = useLocale();
  const storedNotify = useChangelogNotify();
  const setChangelogNotify = useAppStore((state) => state.setChangelogNotify);
  // The toggle stays local while the modal is open and reaches the store when it closes:
  // a store write wakes every subscriber and re-serializes the persisted cache, which
  // made the activity strip blink on phones.
  const [notify, setNotifyLocal] = useState(storedNotify);
  const pendingNotify = useRef<boolean | null>(null);
  const commitNotify = () => {
    if (pendingNotify.current === null) return;
    setChangelogNotify(pendingNotify.current);
    pendingNotify.current = null;
  };
  useEffect(() => {
    if (pendingNotify.current === null) setNotifyLocal(storedNotify);
  }, [storedNotify]);
  useEffect(() => {
    if (!open) {
      commitNotify();
      return;
    }
    // Leaving the page with the modal still open must not drop the choice. Capture on
    // window runs before the store's own pagehide/visibilitychange flush.
    const onHide = () => {
      if (document.visibilityState === "hidden") commitNotify();
    };
    window.addEventListener("pagehide", commitNotify, true);
    window.addEventListener("visibilitychange", onHide, true);
    return () => {
      window.removeEventListener("pagehide", commitNotify, true);
      window.removeEventListener("visibilitychange", onHide, true);
    };
  }, [open]);
  // Says where the notification shows up, right after turning it on, until the modal closes.
  const [showNotifyHint, setShowNotifyHint] = useState(false);
  const setNotify = (next: boolean) => {
    // Turning it on counts what is already here as read, so the dot waits for the next update.
    if (next) markChangelogSeen();
    setNotifyLocal(next);
    setShowNotifyHint(next);
    pendingNotify.current = next;
  };

  const wide = useMediaQuery("(min-width: 768px)") ?? true;
  const [app, setApp] = useState<App>("site");
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  /** The release at the top of the reader. Empty means the newest. */
  const [at, setAt] = useState("");
  /** Whether the backlog covers the reader. */
  const [backlog, setBacklog] = useState(false);
  const { items: backlogItems, setItems: setBacklogItems, retry: retryBacklog } = useBacklog(open);
  const canEdit = canEditBacklog(useAuth());
  const readerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // Where the last click on the list put the reader, so the scroll it causes can't move the highlight off the clicked row.
  const jumpedTo = useRef<number | null>(null);
  const { releases: hashi, retry } = useHashiReleases(open && app === "hashi");

  // Each visit starts from the site's newest day with no search: a search left over
  // from last time would hide the update the reader came for.
  useEffect(() => {
    if (open) {
      setApp("site");
      setAt("");
      setBacklog(false);
      setQuery("");
      setSearching(false);
    } else setShowNotifyHint(false);
  }, [open]);

  const [drawAll, setDrawAll] = useState(false);
  useEffect(() => {
    if (!open) {
      setDrawAll(false);
      return;
    }
    // After the opening animation, and interruptible.
    const timer = window.setTimeout(() => startTransition(() => setDrawAll(true)), 200);
    return () => window.clearTimeout(timer);
  }, [open]);

  const needle = query.trim().toLowerCase();
  const all = app === "site" ? SITE_RELEASES : Array.isArray(hashi) ? hashi : null;
  const releases = useMemo(() => (all ? searchReleases(all, needle) : []), [all, needle]);
  const bars = useMemo<GraphBar[]>(() => {
    const list = [...(all ?? [])].reverse();
    return list.map((release, index) => ({
      id: release.id,
      counts: kindCounts(release.updates),
      label: release.version ?? formatShortDate(release.date, locale, "day"),
      group: index > 0 && jumpKey(list[index - 1]) === jumpKey(release) ? undefined : release.version ? jumpKey(release) : formatShortDate(release.date, locale, "month"),
    }));
  }, [all, locale]);
  const reachable = useMemo(() => (needle ? new Set(releases.map((release) => release.id)) : null), [releases, needle]);
  const position = Math.max(0, releases.findIndex((release) => release.id === at));
  const current = releases[position];

  // A new list starts at its top.
  useLayoutEffect(() => {
    setAt("");
    setBacklog(false);
    jumpedTo.current = null;
    readerRef.current?.scrollTo({ top: 0 });
    listRef.current?.scrollTo({ top: 0 });
  }, [app, needle]);

  // The list follows the reader.
  const currentRow = current && !backlog ? current.id : undefined;
  useEffect(() => {
    const list = listRef.current;
    const row = currentRow === undefined ? null : list?.querySelector<HTMLElement>(`[data-row="${currentRow}"]`);
    if (list && row) keepInView(list, row);
  }, [currentRow]);

  const goTo = (release: Release | undefined) => {
    const reader = readerRef.current;
    // A click that beats the rest of the history being drawn draws it first.
    if (release && !drawAll) flushSync(() => setDrawAll(true));
    const section = release ? reader?.querySelector<HTMLElement>(`[data-release="${release.id}"]`) : null;
    if (!release || !reader || !section) return;
    setBacklog(false);
    setAt(release.id);
    reader.scrollTop += section.getBoundingClientRect().top - reader.getBoundingClientRect().top;
    jumpedTo.current = reader.scrollTop;
  };

  const latestPick = useRef<(id: string) => void>(() => {});
  latestPick.current = (id) => goTo(releases.find((release) => release.id === id));
  const pickBar = useCallback((id: string) => latestPick.current(id), []);

  const onReaderScroll = () => {
    const reader = readerRef.current;
    if (!reader) return;
    if (jumpedTo.current !== null && Math.abs(reader.scrollTop - jumpedTo.current) < 2) return;
    jumpedTo.current = null;
    // A release takes the highlight once its heading reaches the top of the reader.
    const line = reader.getBoundingClientRect().top + 24;
    let top = "";
    for (const section of reader.querySelectorAll<HTMLElement>("[data-release]")) {
      if (top && section.getBoundingClientRect().top > line) break;
      top = section.dataset.release ?? "";
    }
    setAt(top);
  };

  // Stable, so a scroll doesn't re-render every release.
  const latestOnClose = useRef(onClose);
  latestOnClose.current = onClose;
  const close = useCallback(() => latestOnClose.current(), []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement) {
        if (event.key === "Escape") {
          setQuery("");
          setSearching(false);
          event.target.blur();
        }
        return;
      }
      // Typing in the backlog editor.
      if (event.target instanceof HTMLTextAreaElement) return;
      if (event.key === "Escape") onClose();
      const step = event.key === "ArrowLeft" ? 1 : event.key === "ArrowRight" ? -1 : 0;
      if (step !== 0 && releases[position + step]) {
        event.preventDefault();
        goTo(releases[position + step]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    if (!open) return;
    // Lets the arrow and page keys scroll the updates right away.
    readerRef.current?.focus({ preventScroll: true });
    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousBodyOverflow;
    };
  }, [open]);

  if (typeof document === "undefined") return null;

  const notifyToggle = <NotifyToggle on={notify} onChange={setNotify} compact={!wide} />;
  const closeButton = (
    <button type="button" onClick={onClose} aria-label={t`Close`} className={ICON_BUTTON}>
      <X className="h-4 w-4" />
    </button>
  );

  const openBacklog = () => {
    if (!backlog) track("changelog_backlog_open");
    setBacklog(true);
  };
  // Shown once it is known to hold something. The owner always has it, to add to it.
  const hasBacklog = app === "site" && (canEdit || (Array.isArray(backlogItems) && backlogItems.length > 0));

  const graph = <ChangelogGraph bars={bars} current={currentRow} reachable={reachable} onPick={pickBar} className="min-w-0 flex-1" />;

  const sidebar = (
    <div className="flex w-[330px] shrink-0 flex-col bg-osu-b5/60 max-lg:w-[270px]">
      <div className="flex gap-1 p-3 pb-2" role="group">
        {APPS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            aria-pressed={app === entry.id}
            onClick={() => setApp(entry.id)}
            className={`flex h-10 min-w-0 flex-auto cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg text-[13.5px] font-bold transition-colors ${app === entry.id ? "bg-osu-b3 text-white" : "text-osu-f1 hover:text-white"}`}
          >
            <img src={entry.icon} alt="" width={20} height={20} className={`h-5 w-5 rounded-[5px] ${app === entry.id ? "" : "opacity-60"}`} />
            {entry.name}
          </button>
        ))}
      </div>
      <SearchField query={query} onChange={setQuery} className="mx-3 mb-2 h-9 shrink-0" />
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-3 pl-3 pr-1.5 scroll-slim [scrollbar-gutter:stable]">
        {releases.map((release) => (
          <button
            key={release.id}
            type="button"
            data-row={release.id}
            aria-current={release.id === currentRow ? "true" : undefined}
            onClick={() => goTo(release)}
            className={`block w-full cursor-pointer rounded-lg px-3 py-2.5 text-left ${release.id === currentRow ? "bg-osu-pink/15" : "hover:bg-white/[0.04]"}`}
          >
            <span className="flex items-baseline gap-2">
              <span className="text-[14.5px] font-bold tabular-nums text-white">{release.version ?? formatShortDate(release.date, locale, "day")}</span>
              <span className="ml-auto text-[12px] tabular-nums text-osu-f1">{release.version ? formatShortDate(release.date, locale, "day") : release.updates.length}</span>
            </span>
            <span className="mt-0.5 line-clamp-2 text-[12.5px] leading-snug text-osu-f1">{releaseSummary(release)}</span>
          </button>
        ))}
      </div>
      {hasBacklog ? (
        <div className="shrink-0 border-t border-white/[0.07] px-3 py-2">
          <button
            type="button"
            aria-current={backlog ? "true" : undefined}
            onClick={openBacklog}
            className={`block w-full cursor-pointer rounded-lg px-3 py-2 text-left text-[13px] font-semibold transition-colors ${backlog ? "bg-osu-pink/15 text-white" : "text-osu-f1 hover:bg-white/[0.04] hover:text-white"}`}
          >
            <Trans context="changelog">Backlog</Trans>
          </button>
        </div>
      ) : null}
    </div>
  );

  const phoneHeader = (
    <>
      <div className="flex h-[54px] shrink-0 items-center px-2" role="group">
        {APPS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            aria-pressed={app === entry.id}
            onClick={() => setApp(entry.id)}
            className={`relative flex h-full cursor-pointer items-center gap-2 whitespace-nowrap px-2 text-[14px] font-bold transition-colors ${app === entry.id ? "text-white" : "text-osu-f1"}`}
          >
            <img src={entry.icon} alt="" width={20} height={20} className={`h-5 w-5 rounded-[5px] max-[359px]:hidden ${app === entry.id ? "" : "opacity-60"}`} />
            {entry.name}
            {app === entry.id ? <span aria-hidden="true" className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-osu-h1" /> : null}
          </button>
        ))}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <button
            type="button"
            aria-label={t`Search updates`}
            aria-pressed={searching}
            onClick={() => {
              setSearching(!searching);
              setQuery("");
            }}
            className={ICON_BUTTON}
          >
            <Search className="h-4 w-4" />
          </button>
          {notifyToggle}
          {closeButton}
        </div>
      </div>
      <div className={`flex ${searching ? "h-11" : "h-[100px]"} shrink-0 items-center border-y border-white/[0.07] bg-osu-b5/40`}>
        {searching ? (
          <SearchField query={query} onChange={setQuery} onClose={() => setSearching(false)} className="mx-3 h-8 flex-1" />
        ) : (
          <div className="flex min-w-0 flex-1 px-3">{graph}</div>
        )}
        {hasBacklog && !searching ? (
          <button
            type="button"
            aria-current={backlog ? "true" : undefined}
            onClick={openBacklog}
            className={`mx-2 shrink-0 cursor-pointer whitespace-nowrap rounded-full px-2.5 py-1 text-[13px] font-semibold ${backlog ? "bg-white/10 text-white" : "text-osu-f1"}`}
          >
            <Trans context="changelog">Backlog</Trans>
          </button>
        ) : null}
      </div>
    </>
  );

  return createPortal(
    <AnimatePresence>
      {open ? (
        <div className="fixed inset-0 z-[140] flex items-center justify-center md:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="absolute inset-0 bg-black/65"
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={t`Changelog`}
            initial={{ opacity: 0, y: 8, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.99 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
            className="modal-card-mobile-safe relative z-10 flex h-dvh w-full flex-col overflow-hidden bg-osu-b4 shadow-2xl md:h-[min(760px,calc(100dvh-2rem))] md:w-[min(1080px,calc(100vw-2rem))] md:rounded-xl md:border md:border-osu-b2/70"
          >
            {wide ? (
              <div className="flex shrink-0 items-start gap-5 border-b border-white/[0.07] bg-osu-b5/60 pl-6 pr-4 pt-2">
                {graph}
                <div className="flex h-9 shrink-0 items-center gap-1">
                  {notifyToggle}
                  {closeButton}
                </div>
              </div>
            ) : phoneHeader}
            <div key="body" className="flex min-h-0 flex-1">
              {wide ? sidebar : null}
              <div key="reader" className="flex min-h-0 min-w-0 flex-1 flex-col">
                <AnimatePresence initial={false}>
                  {showNotifyHint ? (
                    <motion.p
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0, transition: { duration: 0 } }}
                      transition={{ duration: 0.2, ease: "easeOut" }}
                      className="shrink-0 border-b border-white/[0.07] px-4 py-2.5 text-[12px] leading-snug text-osu-c2/85 md:px-8"
                    >
                      <Trans>
                        A <span className="mx-0.5 inline-block h-1.5 w-1.5 rounded-full bg-osu-pink align-middle"><span className="sr-only">dot</span></span> shows next to <em>changelog</em> at the bottom of the page when there are new updates.
                      </Trans>
                    </motion.p>
                  ) : null}
                </AnimatePresence>

                <div className="relative flex min-h-0 flex-1 flex-col">
                  <div ref={readerRef} tabIndex={0} inert={backlog} onScroll={onReaderScroll} className="scroll-slim min-h-0 flex-1 overflow-y-auto overscroll-contain outline-none">
                    {(drawAll ? releases : releases.slice(0, FIRST_DRAWN)).map((release) => (
                      <ReleaseSection
                        key={`${app}-${release.id}`}
                        release={release}
                        latest={release === all?.[0]}
                        searching={needle !== ""}
                        wide={wide}
                        onClose={close}
                      />
                    ))}
                    {all && releases.length === 0 ? (
                      <p className="py-10 text-center text-[13px] text-osu-f1"><Trans>No updates match.</Trans></p>
                    ) : null}
                    {app === "hashi" && hashi === null ? (
                      <div className="space-y-3 px-4 py-6 md:px-8 md:py-8" aria-hidden="true">
                        <Skeleton className="h-6 w-20" />
                        <Skeleton className="h-4 w-3/4" />
                        <Skeleton className="h-4 w-1/2" />
                      </div>
                    ) : null}
                    {app === "hashi" && hashi === "failed" ? (
                      <div className="py-10 text-center text-[13px] text-osu-f1">
                        <p><Trans>Hashi's updates couldn't load.</Trans></p>
                        <button type="button" onClick={retry} className="mt-2 cursor-pointer font-semibold text-osu-pink hover:text-osu-pink-light"><Trans>Try again</Trans></button>
                      </div>
                    ) : null}
                  </div>
                  {/* Over the updates rather than in their place, so they keep their scroll and don't draw again. */}
                  {backlog ? <ChangelogBacklog items={backlogItems} onSaved={setBacklogItems} onRetry={retryBacklog} canEdit={canEdit} /> : null}
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}
