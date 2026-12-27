import { AnimatePresence, motion, useInView } from "framer-motion";
import { Trash2, X, ZoomIn } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import type { SkinAssetEntry } from "../../lib/skin-asset-explorer";
import { markSkinsListStale, removeSkinImages, type SkinSummary } from "../../lib/skins";
import { useBodyScrollLock } from "../../lib/use-body-scroll-lock";
import { SkinAssetViewer } from "./SkinAssetExplorer";
import { useSkinArchive } from "./use-skin-archive";

// An admin's way to take single pictures out of a skin: every image in its
// .osk, tapped to pick. The backend writes the file again without them, and the
// caller goes on to the previews, which still show the old art.
export function SkinImageRemoveModal({
  skin,
  open,
  onClose,
  onRemoved,
}: {
  skin: SkinSummary;
  open: boolean;
  onClose: () => void;
  onRemoved: (skin: SkinSummary) => void;
}) {
  const { t } = useLingui();
  const { archive, load, resolve } = useSkinArchive(skin);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [viewing, setViewing] = useState<number | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [bodyLockActive, setBodyLockActive] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPicked(new Set());
    setViewing(null);
    setConfirming(false);
    setFailed(false);
  }, [open]);

  const phase = archive.phase;
  useEffect(() => {
    if (open && phase === "idle") void load();
  }, [open, phase, load]);

  // Stage art first, since it is where a skin puts pictures, and the biggest
  // files first: a skin's many blank images are a few bytes each.
  const groups = useMemo(() => {
    if (archive.phase !== "ready") return [];
    const withImages = archive.groups
      .filter((group) => group.key !== "sounds")
      .map((group) => ({ ...group, entries: [...group.entries].sort((a, b) => b.totalBytes - a.totalBytes) }));
    return [...withImages.filter((group) => group.key === "stage"), ...withImages.filter((group) => group.key !== "stage")];
  }, [archive]);
  const images = useMemo(() => groups.flatMap((group) => group.entries), [groups]);

  // Skins ship one picture under several names, for each keymode say, so
  // picking it picks its identical copies too. Any of them can be put back.
  const toggle = (entry: SkinAssetEntry) => {
    if (archive.phase !== "ready" || busy) return;
    const next = new Set(picked);
    if (next.has(entry.primaryPath)) {
      next.delete(entry.primaryPath);
    } else {
      const checksum = archive.checksums.get(entry.primaryPath);
      for (const image of images) {
        if (image === entry || (checksum != null && archive.checksums.get(image.primaryPath) === checksum)) {
          next.add(image.primaryPath);
        }
      }
    }
    setPicked(next);
    setConfirming(false);
  };

  const remove = async () => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    const paths = images.filter((image) => picked.has(image.primaryPath)).flatMap((image) => image.paths);
    const result = await removeSkinImages({ data: { id: skin.id, paths } }).catch(() => ({ ok: false as const, skin: undefined }));
    setBusy(false);
    setConfirming(false);
    if (!result.ok || !result.skin) {
      setFailed(true);
      return;
    }
    markSkinsListStale();
    onRemoved(result.skin);
  };

  const handleDismiss = useCallback(() => {
    if (!busy) onClose();
  }, [busy, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") handleDismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, handleDismiss]);

  useLayoutEffect(() => {
    if (open) setBodyLockActive(true);
  }, [open]);
  useBodyScrollLock(bodyLockActive);

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence onExitComplete={() => setBodyLockActive(false)}>
      {open && (
        <motion.div
          key="skin-image-remove"
          className="fixed inset-0 z-[120] flex items-center justify-center py-3 pl-3 sm:py-6 sm:pl-6 pr-[calc(0.75rem+var(--modal-scrollbar-compensation,0px))] sm:pr-[calc(1.5rem+var(--modal-scrollbar-compensation,0px))]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.12 }}
        >
          <div className="absolute inset-0 bg-black/85" onClick={handleDismiss} />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t`Remove images from ${skin.name}`}
            className="modal-card-mobile-safe relative isolate z-10 flex h-[calc(100dvh-1.5rem)] w-full max-w-[920px] flex-col overflow-hidden rounded-2xl bg-osu-b5 shadow-2xl ring-1 ring-white/10 sm:h-[min(820px,calc(100dvh-3rem))]"
          >
            <div className="flex shrink-0 items-center justify-between gap-3 px-4 py-3 sm:px-5">
              <h2 className="min-w-0 truncate text-[15px] font-bold text-white"><Trans>Remove images</Trans></h2>
              <button
                type="button"
                onClick={handleDismiss}
                disabled={busy}
                aria-label={t`Close`}
                className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-osu-f1 transition-colors cursor-pointer hover:bg-osu-b3/50 hover:text-white disabled:opacity-50"
              >
                <X className="h-4 w-4" strokeWidth={2.4} />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 sm:px-5">
              {phase === "error" ? (
                <p className="py-16 text-center text-[13px] text-osu-l2">
                  <Trans>The archive could not be read.</Trans>{" "}
                  <button
                    type="button"
                    onClick={() => void load()}
                    className="font-semibold text-white underline underline-offset-2 cursor-pointer"
                  >
                    <Trans>Try again</Trans>
                  </button>
                </p>
              ) : phase !== "ready" ? (
                <p className="py-16 text-center text-[13px] text-osu-f1"><Trans>Reading the archive...</Trans></p>
              ) : images.length === 0 ? (
                <p className="py-16 text-center text-[13px] text-osu-f1"><Trans>No images were found in the archive.</Trans></p>
              ) : groups.map((group) => (
                <section key={group.key} className="pb-5">
                  <h3 className="pb-2 text-[13px] font-bold text-white">
                    {group.title} <span className="font-medium tabular-nums text-osu-f1">{group.entries.length}</span>
                  </h3>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-2.5">
                    {group.entries.map((entry) => (
                      <PickTile
                        key={entry.primaryPath}
                        entry={entry}
                        picked={picked.has(entry.primaryPath)}
                        disabled={busy}
                        resolve={resolve}
                        onToggle={() => toggle(entry)}
                        onView={() => setViewing(images.indexOf(entry))}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>

            <div className="flex min-h-[60px] shrink-0 flex-wrap items-center gap-3 border-t border-white/[0.07] px-4 py-3 text-[12.5px] sm:px-5">
              {confirming ? (
                <>
                  <button
                    type="button"
                    onClick={() => void remove()}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 rounded-full bg-osu-red/25 px-4 py-2 font-bold text-osu-red-light transition-colors cursor-pointer hover:bg-osu-red/40 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    {busy ? <Trans>Removing...</Trans> : <Trans>Remove for good</Trans>}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirming(false)}
                    disabled={busy}
                    className="font-semibold text-osu-f1 transition-colors cursor-pointer hover:text-osu-l1 disabled:opacity-50"
                  >
                    <Trans>Keep</Trans>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirming(true)}
                  disabled={picked.size === 0}
                  className="inline-flex items-center gap-1.5 rounded-full border border-osu-red/35 px-4 py-2 font-semibold text-osu-red-light transition-colors cursor-pointer hover:bg-osu-red/20 disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {picked.size === 0
                    ? <Trans>Remove</Trans>
                    : <Plural value={picked.size} one="Remove # image" other="Remove # images" />}
                </button>
              )}
              {failed && <span className="font-semibold text-osu-red-light"><Trans>Removing the images failed. Try again.</Trans></span>}
            </div>
          </div>
          {viewing != null && images[viewing] && (
            <SkinAssetViewer
              entries={images}
              index={viewing}
              onIndex={setViewing}
              onClose={() => setViewing(null)}
              resolve={resolve}
            />
          )}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

// Unpacked only once it scrolls near, since a skin can hold hundreds.
function PickTile({ entry, picked, disabled, resolve, onToggle, onView }: {
  entry: SkinAssetEntry;
  picked: boolean;
  disabled: boolean;
  resolve: (path: string) => Promise<string | null>;
  onToggle: () => void;
  onView: () => void;
}) {
  const { t } = useLingui();
  const ref = useRef<HTMLDivElement>(null);
  const near = useInView(ref, { once: true, margin: "300px" });
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  // A skin repeats the same file names once per keymode folder.
  const folder = entry.primaryPath.slice(0, Math.max(0, entry.primaryPath.lastIndexOf("/")));

  useEffect(() => {
    if (!near) return;
    let cancelled = false;
    void resolve(entry.primaryPath).then((resolved) => {
      if (cancelled) return;
      if (resolved) setUrl(resolved);
      else setFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [near, entry.primaryPath, resolve]);

  return (
    <div ref={ref} className="relative min-w-0">
      <button
        type="button"
        onClick={onToggle}
        disabled={disabled}
        aria-pressed={picked}
        title={entry.primaryPath}
        className="block w-full text-left cursor-pointer disabled:cursor-default"
      >
        <span
          className={`relative grid h-[130px] place-items-center overflow-hidden rounded-lg bg-osu-b4 p-1.5 ring-inset transition-shadow ${
            picked ? "ring-2 ring-osu-red-light" : "hover:ring-1 hover:ring-white/20"
          }`}
        >
          {url && !failed ? (
            <img src={url} alt="" onError={() => setFailed(true)} className={`max-h-[118px] max-w-full object-contain ${picked ? "opacity-30" : ""}`} />
          ) : failed ? (
            <span className="text-[11px] text-osu-f1"><Trans>unreadable</Trans></span>
          ) : null}
          {picked && <Trash2 className="absolute h-6 w-6 text-osu-red-light" aria-hidden="true" />}
        </span>
        <span className={`mt-1 block truncate text-[11.5px] ${picked ? "font-semibold text-osu-red-light" : "text-osu-l2"}`}>{entry.name}</span>
        {folder && <span className="block truncate text-[11px] text-osu-f1">{folder}</span>}
      </button>
      <button
        type="button"
        onClick={onView}
        aria-label={t`View ${entry.name}`}
        title={t`View ${entry.name}`}
        className="absolute right-1.5 top-1.5 grid h-7 w-7 place-items-center rounded-md bg-black/55 text-white/80 transition-colors cursor-pointer hover:bg-black/80 hover:text-white"
      >
        <ZoomIn className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
