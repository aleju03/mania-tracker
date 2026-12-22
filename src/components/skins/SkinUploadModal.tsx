import { Link } from "@tanstack/react-router";
import { AnimatePresence, motion } from "framer-motion";
import JSZip from "jszip";
import { Check, Copy, Upload, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Trans, useLingui } from "@lingui/react/macro";
import { msg, plural } from "@lingui/core/macro";
import { skinEventProperties } from "../../lib/analytics-skins";
import { track } from "../../lib/analytics";
import { importReplaySkinFromOsk, type ReplaySkinImportResult } from "../../lib/replay-skin-import";
import { buildSkinAssetGroups, type SkinAssetGroup } from "../../lib/skin-asset-explorer";
import { findSkinDeadWeightInZip, stripBlockedSkinFiles, trimSkinArchive, type SkinDeadWeight } from "../../lib/skin-dead-weight";
import { hudRenderOptions, hudSignature } from "../../lib/lazer-hud/render";
import { useSkinHud } from "../../lib/lazer-hud/use-skin-hud";
import { DriftTriangles } from "../ui/DriftTriangles";
import { SkinCard } from "./SkinCard";
import type { SkinBackdropRowPool } from "./SkinBackdropPicker";
import { useSkinPatternPool } from "./SkinPatternPicker";
import { SkinUploadForm, type RenderedPreview, type SkinUploadPage } from "./SkinUploadForm";
import type { SkinPreviewChartSnippet } from "../../lib/skin-preview-patterns";
import {
  applyBackdropPick,
  backdropForKeymode,
  type BackdropScope,
  drawSkinPreviewBackdrops,
  type PreviewBackdrop,
  replaceBackdrop,
  type SkinBackdropCandidate,
} from "../../lib/skin-preview-backdrops";
import { loadSkinPreviewBackgroundForSet, renderSkinPreview } from "../../lib/skin-preview-render";
import { processScreenshot, type DraftScreenshot } from "../../lib/skin-screenshot-process";
import {
  type DuplicateSkinRef,
  finishSkinUpload,
  formatSkinFileSize,
  hashOskFile,
  markSkinsListStale,
  SKIN_MAX_SCREENSHOTS,
  SKIN_AUTHOR_MAX_LENGTH,
  SKIN_OSK_MAX_BYTES,
  SkinUploadError,
  startSkinUpload,
  uploadErrorMessage,
  uploadSkinPart,
  uploadSkinPreviewsParallel,
  skinPreviewUploadLabel,
  type SkinsClient,
  type SkinSummary,
  type SkinVisibility,
} from "../../lib/skins";
import { useBodyScrollLock } from "../../lib/use-body-scroll-lock";


// The publish flow, entirely client-driven: parse the .osk in the browser
// (jszip via the replay-skin importer), compose the preview on a canvas, then
// stream preview + screenshots + the .osk itself straight to the live backend
// against a ticket minted through the authenticated server fn. Lives in a
// centered modal so opening it never reflows the browse grid underneath.

// Three pages of one form, in the order they are walked. Any of them can be
// opened from the top at any time.
const FORM_PAGES: ReadonlyArray<{ value: SkinUploadPage; label: ReturnType<typeof msg> }> = [
  { value: "look", label: msg`Look` },
  { value: "details", label: msg`Details` },
  { value: "publish", label: msg`Publish` },
];

type UploadStep = "pick" | "form" | "uploading" | "done";

interface UploadTicket {
  id: string;
  token: string;
}

function randomPoolPick(pool: SkinBackdropCandidate[]): PreviewBackdrop {
  return pool[Math.floor(Math.random() * pool.length)]?.setId ?? "flat";
}

export function SkinUploadModal({
  open,
  onClose,
  onPublished,
}: {
  open: boolean;
  onClose: () => void;
  onPublished: (skin: SkinSummary) => void;
}) {
  const { t, i18n } = useLingui();
  const [step, setStep] = useState<UploadStep>("pick");
  const [page, setPage] = useState<SkinUploadPage>("look");
  const [dragActive, setDragActive] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [imported, setImported] = useState<ReplaySkinImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Set when the .osk being published is already on the site, so the error can
  // link to it. Cleared alongside every other error.
  const [duplicate, setDuplicate] = useState<DuplicateSkinRef | null>(null);
  // Local parse progress after a drop: extracting and decoding the skin's
  // assets takes seconds on big .osk files. percent is null until the archive
  // is open and the reference count is known.
  const [reading, setReading] = useState<{ name: string; percent: number | null } | null>(null);

  const [selectedKeymode, setSelectedKeymode] = useState(4);
  // Which keymode's render becomes the browse-card cover. Separate from the
  // keymode being viewed: clicking through the previews used to retarget the
  // cover, so looking at 1K published a 1K card.
  const [coverKeymode, setCoverKeymode] = useState(4);
  // Keymodes the uploader chose not to show, usually blocks with no note art
  // of their own. They still render and upload, so showing one later from
  // the skin settings is instant.
  const [hiddenKeymodes, setHiddenKeymodes] = useState<Set<number>>(new Set());
  // At least one keymode stays shown, and a hidden render cannot front the
  // card, so the cover moves to 4K or the first shown keymode.
  const updateHiddenKeymodes = (next: Set<number>) => {
    const shown = (imported?.summary.keymodes ?? []).filter((keys) => !next.has(keys));
    if (shown.length === 0) return;
    if (next.has(coverKeymode)) setCoverKeymode(shown.includes(4) ? 4 : shown[0]);
    setHiddenKeymodes(next);
  };
  // One rendered playfield per keymode; the selected keymode is the cover.
  const [previews, setPreviews] = useState<Map<number, RenderedPreview>>(new Map());
  const [previewBusy, setPreviewBusy] = useState(false);
  const previewUrlsRef = useRef<string[]>([]);

  const [name, setName] = useState("");
  // Who made the skin, prefilled from skin.ini's Author; the browse cards
  // credit this instead of the uploader.
  const [author, setAuthor] = useState("");
  const [description, setDescription] = useState("");
  // The resolution the skin is made for, the uploader's optional word; the
  // /skins display filter matches on it. Free-typed, normalized server-side.
  const [resolution, setResolution] = useState("");
  // Public puts the skin on /skins for anyone to download; private keeps it to
  // the uploader and lets it front their replays without leaving the server.
  const [visibility, setVisibility] = useState<SkinVisibility>("public");
  // The client the uploader picked, or null while the .osk's own files decide.
  // A lazer edition zipped by hand has none of lazer's editor files, so it
  // reads as stable until its uploader says otherwise.
  const [clientPick, setClientPick] = useState<SkinsClient | null>(null);
  // The skin's own lazer HUD goes on its previews unless the uploader turns it
  // off. Stable has no such HUD, so a skin picked as stable shows none.
  const skinHud = useSkinHud(file);
  const [showHud, setShowHud] = useState(true);
  const [screenshots, setScreenshots] = useState<DraftScreenshot[]>([]);
  // A screenshot the uploader would rather have on the browse card than any of
  // the rendered playfields; null leaves the card to the cover keymode.
  const [coverShot, setCoverShot] = useState<number | null>(null);
  const screenshotUrlsRef = useRef<string[]>([]);

  // What the archive ships, grouped by osu!'s known asset names; shown under
  // the previews so uploaders can sanity-check what was detected. The zip
  // stays around so a chip can expand into the actual thumbnails.
  const [assetGroups, setAssetGroups] = useState<SkinAssetGroup[] | null>(null);
  const assetZipRef = useRef<JSZip | null>(null);
  // Files in the picked .osk that osu! never loads, and how much leaving them
  // out saved once the uploader did.
  const [deadWeight, setDeadWeight] = useState<SkinDeadWeight | null>(null);
  const [trimming, setTrimming] = useState(false);
  const [trimmedBytes, setTrimmedBytes] = useState<number | null>(null);
  const [blockedRemoved, setBlockedRemoved] = useState<string[]>([]);
  const assetUrlsRef = useRef<Map<string, string>>(new Map());

  const revokeAssetUrls = useCallback(() => {
    assetUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    assetUrlsRef.current.clear();
  }, []);

  // Same one-object-URL-per-path registry as the skin page explorer.
  const resolveAssetUrl = useCallback(async (path: string): Promise<string | null> => {
    const existing = assetUrlsRef.current.get(path);
    if (existing) return existing;
    const entry = assetZipRef.current?.file(path);
    if (!entry) return null;
    try {
      const blob = await entry.async("blob");
      const url = URL.createObjectURL(blob);
      const raced = assetUrlsRef.current.get(path);
      if (raced) {
        URL.revokeObjectURL(url);
        return raced;
      }
      assetUrlsRef.current.set(path, url);
      return url;
    } catch {
      return null;
    }
  }, []);

  const ticketRef = useRef<UploadTicket | null>(null);
  // Screenshots the current ticket already carries, by object URL, and which
  // of them claimed the card. Retries reuse the ticket, and screenshots append
  // rather than replace, so without this a retry after a later failure (the
  // 50MB .osk is the usual one) would put a second copy of every shot in the
  // gallery. Both are cleared with the ticket.
  const uploadedShotsRef = useRef<Set<string>>(new Set());
  const coverShotUrlRef = useRef<string | null>(null);
  const oskHashRef = useRef<{ file: File; hash: Promise<string | null> } | null>(null);
  // Whether the current file has previews on screen. Gates the flat-first
  // render pass: it is there so a slow cover never leaves the form blank, and
  // it must not fire once there is something to look at.
  const hasRenderedRef = useRef(false);
  // What each keymode's image was last drawn from, backdrop and notes both, so
  // a change only re-renders the keymodes it actually touches.
  const renderedRef = useRef<Map<number, string>>(new Map());
  // The backdrop behind the rendered previews: one of the map covers on offer
  // or the flat triangle fallback. The offer itself is drawn fresh from the
  // map catalog each upload session (and again on every shuffle), so skins
  // stop sharing one fixed handful of covers; the draw starts empty and the
  // first arrival picks the default. Keymodes share that default until one is
  // given its own cover, which is what backdropOverrides holds. Covers memoize
  // per set: the promise map dedupes in-flight loads, the image map records
  // settled results so the render effect can tell "already decoded" apart from
  // "still downloading" without awaiting.
  const [backdropPool, setBackdropPool] = useState<SkinBackdropCandidate[]>([]);
  const backdropPoolRef = useRef<SkinBackdropCandidate[]>([]);
  const [backdropDrawing, setBackdropDrawing] = useState(false);
  const [backdrop, setBackdrop] = useState<PreviewBackdrop>("flat");
  const [backdropOverrides, setBackdropOverrides] = useState<Map<number, PreviewBackdrop>>(new Map());
  // Whether a pick retargets every keymode or only the one on screen.
  const [backdropScope, setBackdropScope] = useState<BackdropScope>("all");
  const backgroundPromisesRef = useRef<Map<number, Promise<HTMLImageElement | null>>>(new Map());
  const backgroundImagesRef = useRef<Map<number, HTMLImageElement | null>>(new Map());
  // A draw in flight owns the default pick; a user click during it does not
  // get overwritten when the covers land.
  const backdropTouchedRef = useRef(false);
  const drawInFlightRef = useRef(false);

  const ensureBackdropImage = useCallback((setId: number): Promise<HTMLImageElement | null> => {
    let promise = backgroundPromisesRef.current.get(setId);
    if (!promise) {
      promise = loadSkinPreviewBackgroundForSet(setId).catch(() => null);
      backgroundPromisesRef.current.set(setId, promise);
      void promise.then((image) => backgroundImagesRef.current.set(setId, image));
    }
    return promise;
  }, []);

  // Draws a new set of covers to choose from, skipping the ones already on
  // offer so a shuffle visibly changes the row.
  const drawBackdrops = useCallback(async (exclude: number[]) => {
    setBackdropDrawing(true);
    try {
      const pool = await drawSkinPreviewBackdrops({ exclude });
      backdropPoolRef.current = pool;
      setBackdropPool(pool);
      return pool;
    } finally {
      setBackdropDrawing(false);
    }
  }, []);

  // One draw per upload session: opening the modal fills the picker, and a
  // reset clears the pool so the next upload gets different covers. Kicking it
  // off at open time means the covers are usually chosen and warm before the
  // .osk has finished parsing.
  useEffect(() => {
    if (!open || backdropPool.length > 0 || drawInFlightRef.current) return;
    drawInFlightRef.current = true;
    void drawBackdrops([])
      .then((pool) => {
        if (!backdropTouchedRef.current) setBackdrop(randomPoolPick(pool));
      })
      .catch(() => {})
      .finally(() => {
        drawInFlightRef.current = false;
      });
  }, [open, backdropPool.length, drawBackdrops]);

  // A pick lands on the keymode on screen or on all of them, per the scope.
  // "all" also drops the per-keymode overrides: it would not be all otherwise,
  // and it doubles as the way back to one shared backdrop.
  const pickBackdrop = useCallback((choice: PreviewBackdrop) => {
    backdropTouchedRef.current = true;
    const next = applyBackdropPick(
      { shared: backdrop, overrides: backdropOverrides },
      { scope: backdropScope, keymode: selectedKeymode, choice },
    );
    setBackdrop(next.shared);
    setBackdropOverrides(next.overrides);
  }, [backdrop, backdropOverrides, backdropScope, selectedKeymode]);

  const shuffleBackdrops = useCallback(() => {
    backdropTouchedRef.current = true;
    drawInFlightRef.current = true;
    void drawBackdrops(backdropPool.map((candidate) => candidate.setId))
      .then((pool) => pickBackdrop(randomPoolPick(pool)))
      .catch(() => {})
      .finally(() => {
        drawInFlightRef.current = false;
      });
  }, [backdropPool, drawBackdrops, pickBackdrop]);

  // Hovering a thumbnail starts its download, so the click usually lands on an
  // already-decoded cover and re-renders without a wait.
  const prefetchBackdrop = useCallback((setId: number) => {
    void ensureBackdropImage(setId);
  }, [ensureBackdropImage]);

  // A cover with no art on assets.ppy.sh drops out of the picker instead of
  // showing a broken thumbnail, and anything rendering against it moves to
  // another cover from the row. Only a dead cover triggers this: a shuffle
  // replaces the row without disturbing keymodes that already picked, so
  // covers stay in use after they leave the offer.
  const dropBackdropCandidate = useCallback((setId: number) => {
    const remaining = backdropPoolRef.current.filter((candidate) => candidate.setId !== setId);
    // Mirrored eagerly so a second dead thumbnail in the same tick filters the
    // already-shortened row instead of resurrecting this one.
    backdropPoolRef.current = remaining;
    setBackdropPool(remaining);
    const next = replaceBackdrop(
      { shared: backdrop, overrides: backdropOverrides },
      setId,
      randomPoolPick(remaining),
    );
    setBackdrop(next.shared);
    setBackdropOverrides(next.overrides);
  }, [backdrop, backdropOverrides]);

  // The shape the shared picker row reads, out of the backdrop state this
  // modal keeps itself.
  const backdropRowPool = useMemo<SkinBackdropRowPool>(() => ({
    candidates: backdropPool,
    drawing: backdropDrawing,
    shuffle: shuffleBackdrops,
    drop: dropBackdropCandidate,
    prefetch: prefetchBackdrop,
  }), [backdropPool, backdropDrawing, shuffleBackdrops, dropBackdropCandidate, prefetchBackdrop]);

  const backdropFor = useCallback(
    (keys: number): PreviewBackdrop => backdropForKeymode({ shared: backdrop, overrides: backdropOverrides }, keys),
    [backdrop, backdropOverrides],
  );

  // The notes on each keymode's field. A snippet only fits the keymode it was
  // cut from, so there is no shared pick here: every keymode is dealt its own
  // chart as soon as its pool lands, and a manual pick replaces it. An entry
  // set to null is the built-in layout, chosen on purpose.
  const [patterns, setPatterns] = useState<Map<number, SkinPreviewChartSnippet | null>>(new Map());
  const patternPool = useSkinPatternPool(open, selectedKeymode);
  const patternEnsure = patternPool.ensure;

  const pickPattern = useCallback((choice: SkinPreviewChartSnippet | null) => {
    setPatterns((previous) => new Map(previous).set(selectedKeymode, choice));
  }, [selectedKeymode]);

  // Deals every keymode the .osk ships a chart of its own, which is what stops
  // a page of browse cards being the same notes over and over. Keymodes the
  // uploader already picked for are left alone.
  useEffect(() => {
    if (!open || !imported) return;
    let cancelled = false;
    for (const keys of imported.summary.keymodes) {
      void patternEnsure(keys).then((pool) => {
        if (cancelled || pool.length === 0) return;
        setPatterns((previous) => {
          if (previous.has(keys)) return previous;
          return new Map(previous).set(keys, pool[Math.floor(Math.random() * pool.length)]);
        });
      });
    }
    return () => {
      cancelled = true;
    };
  }, [open, imported, patternEnsure]);

  // Warm the chosen covers as soon as they are picked: picking and parsing the
  // .osk takes a while, which hides the download so the first render rarely
  // has to wait for it.
  useEffect(() => {
    if (!open) return;
    for (const choice of [backdrop, ...backdropOverrides.values()]) {
      if (choice !== "flat") void ensureBackdropImage(choice);
    }
  }, [open, backdrop, backdropOverrides, ensureBackdropImage]);
  const [progress, setProgress] = useState({ done: 0, total: 0, label: "" });
  const [published, setPublished] = useState<SkinSummary | null>(null);

  const [bodyLockActive, setBodyLockActive] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const revokeAllUrls = useCallback(() => {
    previewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    previewUrlsRef.current = [];
    screenshotUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    screenshotUrlsRef.current = [];
    revokeAssetUrls();
  }, [revokeAssetUrls]);

  useEffect(() => revokeAllUrls, [revokeAllUrls]);

  const resetAll = useCallback(() => {
    revokeAllUrls();
    setStep("pick");
    setPage("look");
    setDragActive(false);
    setFile(null);
    setImported(null);
    setClientPick(null);
    setError(null);
    setDuplicate(null);
    setPreviews(new Map());
    hasRenderedRef.current = false;
    renderedRef.current.clear();
    setPatterns(new Map());
    setName("");
    setAuthor("");
    setDescription("");
    setResolution("");
    setScreenshots([]);
    setCoverShot(null);
    setPublished(null);
    setAssetGroups(null);
    setDeadWeight(null);
    setTrimmedBytes(null);
    setBlockedRemoved([]);
    // Emptying the pool makes the next open draw a fresh one.
    setBackdropPool([]);
    backdropPoolRef.current = [];
    setBackdrop("flat");
    setBackdropOverrides(new Map());
    setBackdropScope("all");
    backdropTouchedRef.current = false;
    ticketRef.current = null;
    uploadedShotsRef.current.clear();
    coverShotUrlRef.current = null;
    assetZipRef.current = null;
  }, [revokeAllUrls]);

  // Closing mid-form keeps the picked file for a reopen; closing the done
  // screen resets so the next open starts fresh. Errors describe the attempt
  // being abandoned, so they never survive a close.
  const handleDismiss = useCallback(() => {
    if (step === "uploading") return;
    if (step === "done") resetAll();
    else {
      setError(null);
      setDuplicate(null);
    }
    onClose();
  }, [step, onClose, resetAll]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") handleDismiss();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, handleDismiss]);

  // Engage the body lock synchronously on open (scrollbar gone and gutter
  // compensated before the first painted frame); release it only after the
  // exit fade so the page never reflows under the modal. Same recipe as the
  // maps details modal.
  useLayoutEffect(() => {
    if (open) setBodyLockActive(true);
  }, [open]);

  useBodyScrollLock(bodyLockActive);

  const handleOskFiles = useCallback(async (files: FileList | null) => {
    const original = files?.[0];
    if (!original) return;
    setError(null);
    setDuplicate(null);
    if (original.size > SKIN_OSK_MAX_BYTES) {
      const size = formatSkinFileSize(original.size);
      setError(t`This file is ${size}. The limit is 50 MB.`);
      return;
    }
    setReading({ name: original.name, percent: null });
    try {
      // Programs and nested archives come out before anything reads the
      // file; the backend refuses an .osk that still has them. An unreadable
      // zip falls through to the import below, which reports it.
      const stripped = await stripBlockedSkinFiles(original).catch(() => ({ file: original, removed: [] as string[] }));
      const picked = stripped.file;
      setBlockedRemoved(stripped.removed);
      let lastPercent = -1;
      const result = await importReplaySkinFromOsk(picked, {
        targetKeyCount: 4,
        onProgress: (done, total) => {
          // State updates only on whole-percent changes; a big skin ticks
          // hundreds of times.
          const percent = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
          if (percent !== lastPercent) {
            lastPercent = percent;
            setReading({ name: picked.name, percent });
          }
        },
      });
      setFile(picked);
      setImported(result);
      setClientPick(null);
      // Hashing starts here, while the uploader is still filling the form, so
      // the publish click can ask the backend whether these exact bytes are
      // already on the site before it starts transferring them. Kept as the
      // promise, tagged with its file: publish awaits it if it has not settled
      // yet, and a re-pick makes the older one irrelevant rather than racing.
      oskHashRef.current = { file: picked, hash: hashOskFile(picked) };
      setName(result.summary.name.slice(0, 80));
      setAuthor((result.summary.author ?? "").slice(0, SKIN_AUTHOR_MAX_LENGTH));
      setDescription("");
      setResolution("");
      const keymodes = result.summary.keymodes;
      // 4K is the keymode people recognise a skin by, so it fronts the card
      // whenever the skin ships it.
      const defaultKeymode = keymodes.includes(4) ? 4 : keymodes[0] ?? 4;
      setSelectedKeymode(defaultKeymode);
      setCoverKeymode(defaultKeymode);
      setHiddenKeymodes(new Set());
      previewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      previewUrlsRef.current = [];
      setPreviews(new Map());
      hasRenderedRef.current = false;
      renderedRef.current.clear();
      // A different .osk is a different set of keymodes, so its patterns are
      // dealt afresh rather than inherited from the file just dropped.
      setPatterns(new Map());
      setShowHud(true);
      ticketRef.current = null;
      setPage("look");
      setStep("form");
      // Asset detection reads only the zip's central directory plus name
      // matching, so it fills in quickly after the form appears.
      setAssetGroups(null);
      setDeadWeight(null);
      setTrimmedBytes(null);
      revokeAssetUrls();
      assetZipRef.current = null;
      void JSZip.loadAsync(picked)
        .then((zip) => {
          void findSkinDeadWeightInZip(zip)
            .then((found) => {
              // Under a megabyte is not worth a line on the form.
              if (assetZipRef.current === zip) setDeadWeight(found.bytes >= 1024 * 1024 ? found : null);
            })
            .catch(() => {});
          const files = Object.values(zip.files)
            .filter((entry) => !entry.dir)
            .map((entry) => ({
              path: entry.name,
              size: (entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 1,
            }));
          assetZipRef.current = zip;
          setAssetGroups(buildSkinAssetGroups(files));
        })
        .catch(() => setAssetGroups([]));
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : t`This .osk could not be read.`);
    } finally {
      setReading(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }, [revokeAssetUrls, t]);

  // Render every supported keymode once per picked file and again whenever its
  // backdrop changes (4K first so the hero fills fast); switching keymodes
  // afterwards just swaps images. Only the keymodes whose backdrop actually
  // moved are redrawn, so retargeting one leaves the rest untouched.
  const client: SkinsClient = clientPick
    ?? (imported && Object.values(imported.settings.keymodeProfiles).some((profile) => profile.lazerBodies) ? "lazer" : "stable");
  const offeredHud = client === "lazer" ? skinHud : null;
  const drawnHud = showHud ? offeredHud : null;
  // Only the UI scale in these words matters, so typing a name redraws nothing.
  const hudWords = `${name}\n${description}`;
  const hudKey = hudSignature(drawnHud, hudWords);
  const hudWordsRef = useRef(hudWords);
  hudWordsRef.current = hudWords;

  useEffect(() => {
    if (!imported || drawnHud === undefined) return;
    const keymodes = [...imported.summary.keymodes].sort((a, b) => (a === 4 ? -1 : b === 4 ? 1 : a - b));
    const patternFor = (keys: number) => patterns.get(keys) ?? null;
    // The client is part of the signature: picking the other one redraws.
    const signatureFor = (keys: number) => `${backdropFor(keys)}|${patternFor(keys)?.beatmapId ?? "builtin"}|${imported.settings.keymodeProfiles[String(keys)]?.lazerBodies ? "lazer" : "stable"}|${hudKey}`;
    const pending = keymodes.filter((keys) => renderedRef.current.get(keys) !== signatureFor(keys));
    if (pending.length === 0) return;
    let cancelled = false;
    setPreviewBusy(true);
    const renderOne = async (keys: number, background: HTMLImageElement | null) => {
      const render = await renderSkinPreview(imported.settings, keys, {
        background,
        pattern: patternFor(keys),
        ...hudRenderOptions(drawnHud, keys, hudWordsRef.current),
      });
      if (cancelled) return;
      const url = URL.createObjectURL(render.blob);
      previewUrlsRef.current.push(url);
      setPreviews((previous) => {
        const replaced = previous.get(keys);
        if (replaced) {
          URL.revokeObjectURL(replaced.url);
          previewUrlsRef.current = previewUrlsRef.current.filter((candidate) => candidate !== replaced.url);
        }
        return new Map(previous).set(keys, { blob: render.blob, width: render.width, height: render.height, url, accent: render.accent });
      });
      hasRenderedRef.current = true;
    };
    // A settled cover renders straight away; an unsettled one is awaited, so a
    // preview already on screen is held rather than flashing the flat backdrop.
    // A cover that fails to load resolves null and stays flat, no retry.
    const backgroundFor = async (choice: PreviewBackdrop): Promise<HTMLImageElement | null> => {
      if (choice === "flat") return null;
      if (backgroundImagesRef.current.has(choice)) return backgroundImagesRef.current.get(choice) ?? null;
      return ensureBackdropImage(choice);
    };
    (async () => {
      // Nothing on screen yet and the first cover is still downloading: draw
      // the whole set flat so the form fills immediately, then let each
      // keymode swap to its own cover below as it resolves.
      const first = backdropFor(pending[0]);
      if (!hasRenderedRef.current && first !== "flat" && !backgroundImagesRef.current.has(first)) {
        for (const keys of pending) {
          if (cancelled) return;
          await renderOne(keys, null);
        }
      }
      for (const keys of pending) {
        if (cancelled) return;
        const signature = signatureFor(keys);
        const background = await backgroundFor(backdropFor(keys));
        if (cancelled) return;
        await renderOne(keys, background);
        // A render cut off by a newer pass put nothing on screen.
        if (cancelled) return;
        renderedRef.current.set(keys, signature);
      }
    })()
      .catch(() => {
        if (!cancelled) setError(t`The previews could not be rendered.`);
      })
      .finally(() => {
        if (!cancelled) setPreviewBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [imported, backdropFor, patterns, ensureBackdropImage, drawnHud, hudKey, t]);

  // Flips every keymode's hold drawing to the picked client; the render
  // effect above sees the changed signature and redraws the previews.
  const pickClient = useCallback((next: SkinsClient) => {
    setClientPick(next);
    // The client rides the upload ticket, so a retry after a failed upload
    // starts a new one rather than publishing under the earlier pick.
    ticketRef.current = null;
    setImported((current) => current && {
      ...current,
      settings: {
        ...current.settings,
        keymodeProfiles: Object.fromEntries(
          Object.entries(current.settings.keymodeProfiles).map(([key, profile]) => [key, { ...profile, lazerBodies: next === "lazer" }]),
        ),
      },
    });
  }, []);

  const addScreenshots = useCallback(async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    const room = SKIN_MAX_SCREENSHOTS - screenshots.length;
    const picked = [...files].slice(0, room);
    const processed: DraftScreenshot[] = [];
    for (const shot of picked) {
      const result = await processScreenshot(shot).catch(() => null);
      if (result) {
        processed.push({ ...result, label: "" });
        screenshotUrlsRef.current.push(result.url);
      } else {
        setError(t`A screenshot could not be read as a PNG, JPEG, or WebP under 4 MB.`);
      }
    }
    if (processed.length > 0) setScreenshots((previous) => [...previous, ...processed]);
  }, [screenshots.length, t]);

  const renameScreenshot = useCallback((index: number, label: string) => {
    setScreenshots((previous) => previous.map((shot, i) => (i === index ? { ...shot, label } : shot)));
  }, []);

  const removeScreenshot = useCallback((index: number) => {
    setScreenshots((previous) => {
      const removed = previous[index];
      if (removed) {
        URL.revokeObjectURL(removed.url);
        screenshotUrlsRef.current = screenshotUrlsRef.current.filter((url) => url !== removed.url);
      }
      return previous.filter((_, i) => i !== index);
    });
    // The cover follows the shots it sits among: one removed above it shifts
    // it up, and removing the cover itself hands the card back to a keymode.
    setCoverShot((previous) => (previous == null || previous === index ? null : previous > index ? previous - 1 : previous));
  }, []);

  // Swaps the picked file for a copy without the dead weight. Nothing on
  // screen changes: the flagged files are ones osu! never loads, so the
  // renders and the form stay as they are.
  const trimDeadWeight = useCallback(async () => {
    const zip = assetZipRef.current;
    if (!zip || !file || !deadWeight || trimming) return;
    setTrimming(true);
    setError(null);
    try {
      const trimmed = await trimSkinArchive(zip, deadWeight, file);
      const trimmedZip = await JSZip.loadAsync(trimmed);
      setFile(trimmed);
      oskHashRef.current = { file: trimmed, hash: hashOskFile(trimmed) };
      revokeAssetUrls();
      assetZipRef.current = trimmedZip;
      setAssetGroups(buildSkinAssetGroups(Object.values(trimmedZip.files)
        .filter((entry) => !entry.dir)
        .map((entry) => ({
          path: entry.name,
          size: (entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 1,
        }))));
      setTrimmedBytes(Math.max(0, file.size - trimmed.size));
      setDeadWeight(null);
    } catch {
      setError(t`Removing the unused files failed. The original file will upload instead.`);
    } finally {
      setTrimming(false);
    }
  }, [deadWeight, file, revokeAssetUrls, t, trimming]);

  const publish = useCallback(async () => {
    const previewEntries = [...previews.entries()].sort(([a], [b]) => a - b);
    if (!file || previewEntries.length === 0 || !previews.get(coverKeymode)) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setPage("details");
      setError(t`The skin needs a name.`);
      return;
    }
    setError(null);
    setDuplicate(null);
    setProgress({ done: 0, total: 0, label: t`Preparing the upload.` });
    setStep("uploading");
    try {
      // Reuse a still-valid ticket across retries so a network blip does not
      // burn the per-user pending-upload budget.
      if (!ticketRef.current) {
        const oskSha256 = oskHashRef.current?.file === file ? await oskHashRef.current.hash : null;
        const started = await startSkinUpload({
          data: { name: trimmedName, author: author.trim(), description: description.trim(), oskSha256, visibility, resolution: resolution.trim(), client: clientPick },
        });
        if (!started.ok) {
          setStep("form");
          if (started.error === "invalid_name") setPage("details");
          setError(i18n._(startErrorMessage(started.error)));
          if (started.error === "duplicate") setDuplicate(started.duplicate);
          return;
        }
        ticketRef.current = { id: started.id, token: started.token };
      }
      const ticket = ticketRef.current;
      // A shot the ticket already carries is not sent again, and not counted.
      // The exception is a shot starred since the last attempt: a pending row's
      // cover only moves by an upload claiming it, so that one goes up again.
      const starredUrl = coverShot != null ? screenshots[coverShot]?.url ?? null : null;
      const pendingShots = screenshots.filter((shot) => (
        !uploadedShotsRef.current.has(shot.url)
        || (shot.url === starredUrl && coverShotUrlRef.current !== starredUrl)
      ));
      const totalBytes = previewEntries.reduce((sum, [, preview]) => sum + preview.blob.size, 0)
        + pendingShots.reduce((sum, shot) => sum + shot.blob.size, 0)
        + file.size;
      let doneBytes = 0;
      const report = (label: string, sent: number) => setProgress({ done: doneBytes + sent, total: totalBytes, label });

      const previewBytes = previewEntries.reduce((sum, [, preview]) => sum + preview.blob.size, 0);
      await uploadSkinPreviewsParallel(
        previewEntries.map(([keys, preview]) => ({ keys, sizeBytes: preview.blob.size, preview })),
        ({ keys, preview }, onProgress) => uploadSkinPart({
          id: ticket.id,
          token: ticket.token,
          part: "preview",
          blob: preview.blob,
          width: preview.width,
          height: preview.height,
          keys,
          // A starred screenshot is the cover, and it says so itself when it
          // uploads below. Claiming it here too would hand the card back to a
          // render on a retry that skips the screenshot it already sent.
          cover: coverShot == null && keys === coverKeymode,
          accent: keys === coverKeymode ? preview.accent : undefined,
          onProgress,
        }),
        ({ sentBytes, activeKeys, completed, total }) => setProgress({
          done: sentBytes,
          total: totalBytes,
          label: skinPreviewUploadLabel(activeKeys, completed, total),
        }),
      );
      doneBytes = previewBytes;

      for (let index = 0; index < pendingShots.length; index += 1) {
        const shot = pendingShots[index];
        const shotNumber = index + 1;
        const shotCount = pendingShots.length;
        const step = t`Uploading screenshot ${shotNumber} of ${shotCount}.`;
        report(step, 0);
        await uploadSkinPart({
          id: ticket.id,
          token: ticket.token,
          part: "screenshot",
          blob: shot.blob,
          width: shot.width,
          height: shot.height,
          label: shot.label,
          // Screenshots upload after the renders, so a starred one is the last
          // word on what fronts the card.
          cover: shot.url === starredUrl,
          onProgress: (sent) => report(step, sent),
        });
        uploadedShotsRef.current.add(shot.url);
        if (shot.url === starredUrl) coverShotUrlRef.current = starredUrl;
        doneBytes += shot.blob.size;
      }

      const oskLabel = (sent: number) => {
        const sentSize = formatSkinFileSize(sent) || "0 MB";
        const totalSize = formatSkinFileSize(file.size);
        return t`Uploading the skin file, ${sentSize} of ${totalSize}.`;
      };
      report(oskLabel(0), 0);
      await uploadSkinPart({
        id: ticket.id,
        token: ticket.token,
        part: "osk",
        blob: file,
        onProgress: (sent) => report(oskLabel(sent), sent),
      });
      doneBytes += file.size;
      report(t`Publishing.`, 0);

      const skin = await finishSkinUpload(
        ticket.id,
        ticket.token,
        previewEntries.map(([keys]) => ({
          keys,
          recipe: {
            backdrop: backdropFor(keys),
            pattern: patterns.get(keys) ?? null,
            ...(offeredHud && !showHud ? { hud: false as const } : {}),
          },
        })),
        [...hiddenKeymodes].sort((a, b) => a - b),
      );
      track("skin_upload_published", skinEventProperties(skin));
      markSkinsListStale();
      setPublished(skin);
      setStep("done");
      onPublished(skin);
    } catch (uploadError) {
      // What visitors trip over on the way to publishing is worth knowing;
      // the reason travels, the file does not.
      track("skin_upload_failed", {
        skin_upload_error: uploadError instanceof SkinUploadError ? uploadError.code : "unexpected",
      });
      if (uploadError instanceof SkinUploadError) {
        // A dead ticket means a fresh row next time, which carries none of the
        // screenshots the old one did.
        if (uploadError.code === "invalid_ticket") {
          ticketRef.current = null;
          uploadedShotsRef.current.clear();
          coverShotUrlRef.current = null;
        }
        if (uploadError.code === "duplicate") setDuplicate(uploadError.duplicate ?? null);
        // The uploader's own skin: the link alone, no "(uploaded by you)".
        if (uploadError.code === "own_repost") setDuplicate(uploadError.duplicate ? { ...uploadError.duplicate, ownerUsername: "" } : null);
        setError(uploadError.message);
      } else {
        setError(uploadErrorMessage("upload_failed"));
      }
      setStep("form");
    }
  }, [file, name, author, description, resolution, visibility, clientPick, onPublished, previews, screenshots, coverKeymode, coverShot, hiddenKeymodes, backdropFor, patterns, offeredHud, showHud, t, i18n]);

  const uploading = step === "uploading";
  const onForm = step === "form" || uploading;

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence onExitComplete={() => setBodyLockActive(false)}>
      {open && (
        <motion.div
          key="skin-upload"
          className="fixed inset-0 z-[120] flex items-center justify-center py-3 pl-3 sm:py-6 sm:pl-6 pr-[calc(0.75rem+var(--modal-scrollbar-compensation,0px))] sm:pr-[calc(1.5rem+var(--modal-scrollbar-compensation,0px))]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.12 }}
        >
          <div className="absolute inset-0 bg-black/85" onClick={handleDismiss} />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={t`Upload a skin`}
            className={`modal-card-mobile-safe relative isolate z-10 flex max-h-[calc(100dvh-1.5rem)] w-full flex-col overflow-hidden rounded-2xl bg-osu-b5 ring-1 ring-white/10 shadow-2xl sm:max-h-[calc(100dvh-3rem)] ${
              // One height for the three pages, so walking them moves nothing.
              onForm ? "h-[calc(100dvh-1.5rem)] max-w-[1180px] sm:h-[calc(100dvh-3rem)] lg:h-[min(700px,calc(100dvh-3rem))]" : "max-w-[880px]"
            }`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12, ease: "easeOut" }}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="pointer-events-none absolute inset-0 bg-osu-b5" aria-hidden="true" />
            <div className="relative z-10 flex min-h-0 flex-1 flex-col">
              <div className="flex shrink-0 items-center gap-3 px-4 pb-2 pt-4 sm:px-7 sm:pt-5">
                <span className={`flex-1 truncate text-[17px] font-bold text-white ${onForm ? "hidden lg:block" : ""}`}><Trans>Upload a skin</Trans></span>
                {onForm && (
                  <nav className="flex flex-1 items-center gap-6 lg:flex-none lg:gap-8" aria-label={t`Steps`}>
                    {FORM_PAGES.map(({ value, label }) => (
                      <button
                        key={value}
                        type="button"
                        disabled={uploading}
                        onClick={() => setPage(value)}
                        aria-current={page === value ? "step" : undefined}
                        className={`border-b-[3px] pb-1 text-[16px] font-bold transition-colors cursor-pointer disabled:cursor-default ${
                          page === value ? "border-osu-pink text-white" : "border-transparent text-osu-f1 enabled:hover:text-osu-l1"
                        }`}
                      >
                        {i18n._(label)}
                      </button>
                    ))}
                  </nav>
                )}
                <div className={`flex justify-end ${onForm ? "lg:flex-1" : ""}`}>
                  {!uploading && (
                    <button
                      type="button"
                      onClick={handleDismiss}
                      aria-label={t`Close`}
                      className="grid h-8 w-8 place-items-center rounded-full text-osu-f1 transition-colors cursor-pointer hover:bg-osu-b3/50 hover:text-white"
                    >
                      <X className="h-[18px] w-[18px]" strokeWidth={2.4} />
                    </button>
                  )}
                </div>
              </div>
              {!onForm ? (
                <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:px-7 sm:pb-7 sm:pt-3">
                {step === "done" && published ? (
                  <DoneStep published={published} onUploadAnother={resetAll} onDismiss={handleDismiss} />
                ) : (
                  <PickStep
                    dragActive={dragActive}
                    setDragActive={setDragActive}
                    error={error}
                    reading={reading}
                    fileInputRef={fileInputRef}
                    onFiles={handleOskFiles}
                  />
                )}
                </div>
              ) : (
                  <SkinUploadForm
                    page={page}
                    setPage={setPage}
                    imported={imported}
                    file={file}
                    uploading={uploading}
                    previews={previews}
                    previewBusy={previewBusy}
                    backdrop={backdropFor(selectedKeymode)}
                    pickBackdrop={pickBackdrop}
                    backdropScope={backdropScope}
                    setBackdropScope={setBackdropScope}
                    backdropPool={backdropRowPool}
                    patternPool={patternPool}
                    pattern={patterns.get(selectedKeymode) ?? null}
                    pickPattern={pickPattern}
                    hud={offeredHud ? { shown: showHud, onChange: setShowHud } : undefined}
                    assetGroups={assetGroups}
                    resolveAssetUrl={resolveAssetUrl}
                    selectedKeymode={selectedKeymode}
                    setSelectedKeymode={setSelectedKeymode}
                    hiddenKeymodes={hiddenKeymodes}
                    toggleHiddenKeymode={(keys) => {
                      const next = new Set(hiddenKeymodes);
                      if (next.has(keys)) next.delete(keys);
                      else next.add(keys);
                      updateHiddenKeymodes(next);
                    }}
                    hideKeymodes={(keys) => updateHiddenKeymodes(new Set([...hiddenKeymodes, ...keys]))}
                    coverKeymode={coverKeymode}
                    setCoverKeymode={(keys) => {
                      setCoverKeymode(keys);
                      // Starring a keymode is how the card goes back to a
                      // rendered playfield after a screenshot took it.
                      setCoverShot(null);
                    }}
                    name={name}
                    setName={setName}
                    author={author}
                    setAuthor={setAuthor}
                    description={description}
                    setDescription={setDescription}
                    resolution={resolution}
                    setResolution={setResolution}
                    visibility={visibility}
                    setVisibility={setVisibility}
                    client={client}
                    pickClient={pickClient}
                    screenshots={screenshots}
                    addScreenshots={addScreenshots}
                    renameScreenshot={renameScreenshot}
                    removeScreenshot={removeScreenshot}
                    coverShot={coverShot}
                    setCoverShot={setCoverShot}
                    error={error}
                    duplicate={duplicate}
                    progress={progress}
                    onPublish={() => void publish()}
                    onRepick={() => setStep("pick")}
                    deadWeight={deadWeight}
                    trimming={trimming}
                    trimmedBytes={trimmedBytes}
                    blockedRemoved={blockedRemoved}
                    onTrim={() => void trimDeadWeight()}
                    onDismiss={handleDismiss}
                  />
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

function PickStep({
  dragActive,
  setDragActive,
  error,
  reading,
  fileInputRef,
  onFiles,
}: {
  dragActive: boolean;
  setDragActive: (active: boolean) => void;
  error: string | null;
  reading: { name: string; percent: number | null } | null;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onFiles: (files: FileList | null) => Promise<void>;
}) {
  const busy = reading !== null;
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() => fileInputRef.current?.click()}
        onDragEnter={(event) => {
          event.preventDefault();
          if (!busy) setDragActive(true);
        }}
        onDragOver={(event) => {
          event.preventDefault();
          if (!busy) setDragActive(true);
        }}
        onDragLeave={(event) => {
          event.preventDefault();
          setDragActive(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragActive(false);
          if (!busy) void onFiles(event.dataTransfer.files);
        }}
        className={`relative block w-full overflow-hidden rounded-xl border transition-colors ${
          busy
            ? "border-osu-b3/60 bg-osu-b4 cursor-default"
            : dragActive
              ? "border-osu-pink/70 bg-osu-b5 cursor-pointer"
              : "border-osu-b3/60 bg-osu-b4 cursor-pointer hover:border-osu-pink/45"
        }`}
      >
        <DriftTriangles active={dragActive} />
        <div className="relative z-10 flex min-h-[240px] flex-col items-center justify-center gap-2.5 px-6 py-10 text-center">
          {reading ? (
            <div className="w-full max-w-[340px]">
              <div className="truncate text-sm font-semibold text-white"><Trans>Reading {reading.name}</Trans></div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-osu-b5">
                <div
                  className="h-full bg-osu-pink transition-[width] duration-100"
                  style={{ width: `${reading.percent ?? 2}%` }}
                />
              </div>
              <div className="mt-1.5 text-[11px] tabular-nums text-osu-f1">
                {reading.percent == null
                  ? <Trans>Opening the archive...</Trans>
                  : <Trans>Decoding the skin's images, {reading.percent}%</Trans>}
              </div>
            </div>
          ) : (
            <>
              <Upload
                className={`h-8 w-8 transition-colors ${dragActive ? "text-osu-pink-light" : "text-osu-f1"}`}
                aria-hidden="true"
              />
              <div>
                <div className="text-sm font-semibold text-white">
                  {dragActive ? <Trans>Drop to read it</Trans> : <Trans>Drop an .osk here, or click to browse</Trans>}
                </div>
                <div className="mt-1 text-[11px] text-osu-f1"><Trans>Up to 50 MB.</Trans></div>
              </div>
            </>
          )}
        </div>
      </button>
      <input
        ref={fileInputRef}
        type="file"
        accept=".osk,.zip,application/zip"
        className="sr-only"
        onChange={(event) => void onFiles(event.target.files)}
      />
      {error && <div className="mt-3 text-center text-[12px] font-semibold text-osu-red-light">{error}</div>}
    </>
  );
}

// The publish confirmation. It shows the real browse card rather than a bare
// preview: what lands here is exactly what everyone else sees on /skins, which
// is the thing an uploader wants to check before walking away.
function DoneStep({
  published,
  onUploadAnother,
  onDismiss,
}: {
  published: SkinSummary;
  onUploadAnother: () => void;
  onDismiss: () => void;
}) {
  const { t } = useLingui();
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const isPrivate = published.visibility === "private";
  const path = `/skins/${published.slug ?? published.id}`;
  // Absolute, because the point of the button is pasting it somewhere else.
  const shareUrl = typeof window === "undefined" ? path : `${window.location.origin}${path}`;

  useEffect(() => () => {
    if (copyTimerRef.current != null) window.clearTimeout(copyTimerRef.current);
  }, []);

  const copyLink = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      if (copyTimerRef.current != null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked (permissions, insecure context): the url is printed
      // under the card, so it can still be copied by hand.
    }
  }, [shareUrl]);

  const previewCount = published.previews.length || (published.previewUrl ? 1 : 0);
  const shotCount = published.screenshots.length;
  const facts = [
    published.keymodes.length > 0 ? `${published.keymodes.map((keys) => `${keys}K`).join(", ")}` : null,
    previewCount > 0 ? t`${plural(previewCount, { one: "# preview", other: "# previews" })}` : null,
    published.oskSizeBytes ? formatSkinFileSize(published.oskSizeBytes) : null,
    shotCount > 0
      ? t`${plural(shotCount, { one: "# screenshot", other: "# screenshots" })}`
      : null,
  ].filter(Boolean) as string[];

  return (
    <div className="flex flex-col items-center gap-4 py-4 text-center">
      <div className="flex flex-col items-center gap-1">
        <span className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.1em] text-osu-green">
          <Check size={13} aria-hidden="true" />
          {isPrivate ? <Trans>saved</Trans> : <Trans>published</Trans>}
        </span>
        <h3 className="text-[17px] font-bold leading-tight text-white">
          {isPrivate
            ? <Trans>{published.name} is yours</Trans>
            : <Trans>{published.name} is live</Trans>}
        </h3>
        <p className="text-[12px] text-osu-f1">
          {isPrivate
            ? <Trans>Nobody else can open it. Set it as your replay skin and it plays in your replays.</Trans>
            : <Trans>This is how it looks on the skins page.</Trans>}
        </p>
      </div>

      <div className="w-full max-w-[340px] text-left">
        <SkinCard skin={published} onClick={onDismiss} />
      </div>

      {facts.length > 0 && (
        <p className="max-w-[420px] text-[11.5px] text-osu-f1">{facts.join(" · ")}</p>
      )}

      <div className="flex flex-wrap items-center justify-center gap-2.5">
        <Link
          to="/skins/$id"
          params={{ id: published.slug ?? published.id }}
          onClick={onDismiss}
          className="rounded-full bg-osu-pink px-5 py-2 text-[13px] font-bold text-white transition hover:brightness-110"
        >
          <Trans>View the skin page</Trans>
        </Link>
        {/* A private skin's link 404s for whoever it is sent to, so there is
            nothing here worth copying. */}
        {!isPrivate && (
          <button
            type="button"
            onClick={() => void copyLink()}
            className="flex items-center gap-1.5 rounded-full border border-osu-b3/40 px-4 py-2 text-[12.5px] font-semibold text-osu-l2 transition-colors cursor-pointer hover:border-osu-f1/40 hover:text-osu-l1"
          >
            {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
            {copied ? <Trans>Link copied</Trans> : <Trans>Copy link</Trans>}
          </button>
        )}
        <button
          type="button"
          onClick={onUploadAnother}
          className="text-[12px] font-semibold text-osu-f1 transition-colors cursor-pointer hover:text-osu-l1"
        >
          <Trans>Upload another</Trans>
        </button>
      </div>

      {!isPrivate && <code className="max-w-full truncate text-[10.5px] text-osu-f1/60">{shareUrl}</code>}
    </div>
  );
}

function startErrorMessage(code: "not_logged_in" | "unavailable" | "storage_not_configured" | "invalid_name" | "pending_limit" | "skin_limit" | "duplicate"): string {
  switch (code) {
    case "not_logged_in":
      return "The session expired. Log in with osu! again to publish.";
    case "duplicate":
      return "This exact .osk is already published on the site.";
    case "invalid_name":
      return "The skin needs a name.";
    case "pending_limit":
      return "An upload is already in progress. Finish it or wait a few minutes.";
    case "skin_limit":
      return "The limit of 30 published skins per account is reached.";
    case "storage_not_configured":
      return "Skin storage is not configured on the server (R2 credentials are missing).";
    default:
      return "Uploads are not available right now.";
  }
}
