import { AnimatePresence, motion } from "framer-motion";
import { Download, RotateCcw, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Trans, useLingui } from "@lingui/react/macro";
import { msg } from "@lingui/core/macro";
import type { MessageDescriptor } from "@lingui/core";
import { track } from "../../lib/analytics";
import { skinEventProperties } from "../../lib/analytics-skins";
import { importReplaySkinFromOsk, openOskArchive, type OskArchive } from "../../lib/replay-skin-import";
import {
  applySkinLayout,
  centeredColumnStart,
  changedFields,
  clampField,
  keyTransform,
  readSkinLayoutBase,
  SKIN_LAYOUT_MAX_KEYS,
  SKIN_LAYOUT_RANGES,
  skinIniOverrides,
  skinLayoutDownloadUrl,
  skinLayoutKitUrl,
  type SkinLayoutBase,
  type SkinLayoutField,
  type SkinLayoutValues,
} from "../../lib/skin-layout";
import { computeSkinPreviewLayout, renderSkinPreview, SKIN_PREVIEW_HEIGHT, SKIN_PREVIEW_WIDTH } from "../../lib/skin-preview-render";
import { getReplaySkinProfile, type ReplaySkinSettings } from "../../lib/replay-skin";
import { formatSkinFileSize, pickedSkinLazerBodies, skinDownloadUrl, type SkinSummary } from "../../lib/skins";
import { useBodyScrollLock } from "../../lib/use-body-scroll-lock";

// "Download with my layout": the skin's real playfield next to sliders for
// the [Mania] layout values. The preview loads only the slice of the .osk one
// keymode draws (a few hundred KB, see lib/skin-layout.ts); the download is
// the full .osk with the player's values written into skin.ini.

interface KeymodeState {
  status: "loading" | "ready" | "error";
  progress: number | null;
  settings?: ReplaySkinSettings;
  base?: SkinLayoutBase;
}

const FIELD_LABELS: Record<SkinLayoutField, MessageDescriptor> = {
  hitPosition: msg`Hit position`,
  columnWidth: msg`Column width`,
  columnSpacing: msg`Column spacing`,
  columnStart: msg`Column start`,
  scorePosition: msg`Judgement position`,
  comboPosition: msg`Combo position`,
  judgementLine: msg`Judgement line`,
  stageHint: msg`Stage hint`,
};

function defaultKeys(keymodes: number[]): number {
  return keymodes.includes(4) ? 4 : keymodes[0];
}

async function fetchWithProgress(url: string, onProgress: (fraction: number | null) => void, signal: AbortSignal): Promise<ArrayBuffer> {
  const response = await fetch(url, { credentials: "omit", signal });
  if (!response.ok || !response.body) throw new Error(`layout kit ${response.status}`);
  const total = Number(response.headers.get("content-length")) || null;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    onProgress(total ? received / total : null);
  }
  const out = new Uint8Array(received);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out.buffer;
}

async function readArchiveSkinIni(archive: OskArchive): Promise<string | null> {
  let best: string | null = null;
  for (const path of archive.lookup.keys()) {
    if (path !== "skin.ini" && !path.endsWith("/skin.ini")) continue;
    if (best == null || path.split("/").length < best.split("/").length) best = path;
  }
  return best ? archive.lookup.get(best)!.async("string") : null;
}

// Redraws the preview for the latest settings; a change that lands while a
// render runs waits for it and only the newest one renders next.
function usePreviewRender(settings: ReplaySkinSettings | null, keys: number, keyShift: number, keyScale: number) {
  // The last frame of every keymode rendered so far: switching back to one is
  // instant, and a switch never shows another keymode's playfield.
  const [frames, setFrames] = useState<Record<number, string>>({});
  const busy = useRef(false);
  const queued = useRef<{ settings: ReplaySkinSettings; keys: number; keyShift: number; keyScale: number } | null>(null);
  const run = useCallback(async (next: { settings: ReplaySkinSettings; keys: number; keyShift: number; keyScale: number }) => {
    if (busy.current) {
      queued.current = next;
      return;
    }
    busy.current = true;
    try {
      const result = await renderSkinPreview(next.settings, next.keys, { keyShift: next.keyShift, keyScale: next.keyScale });
      const nextUrl = URL.createObjectURL(result.blob);
      setFrames((old) => {
        if (old[next.keys]) URL.revokeObjectURL(old[next.keys]);
        return { ...old, [next.keys]: nextUrl };
      });
    } catch {
      // A failed frame keeps the last good one on screen.
    } finally {
      busy.current = false;
      const pending = queued.current;
      queued.current = null;
      if (pending) void run(pending);
    }
  }, []);
  useEffect(() => {
    if (settings) void run({ settings, keys, keyShift, keyScale });
  }, [settings, keys, keyShift, keyScale, run]);
  useEffect(() => () => {
    setFrames((old) => {
      for (const url of Object.values(old)) URL.revokeObjectURL(url);
      return {};
    });
  }, []);
  return frames[keys] ?? null;
}

export function SkinLayoutModal({ skin, open, onClose }: { skin: SkinSummary; open: boolean; onClose: () => void }) {
  const { t, i18n } = useLingui();
  const keymodes = useMemo(
    () => skin.keymodes.filter((keys) => keys >= 1 && keys <= SKIN_LAYOUT_MAX_KEYS),
    [skin.keymodes],
  );
  const [keys, setKeys] = useState(() => defaultKeys(keymodes));
  const [states, setStates] = useState<Record<number, KeymodeState>>({});
  const [values, setValues] = useState<Record<number, SkinLayoutValues>>({});
  const [bodyLockActive, setBodyLockActive] = useState(false);
  const aborts = useRef(new Map<number, AbortController>());

  useLayoutEffect(() => {
    if (open) setBodyLockActive(true);
  }, [open]);
  useBodyScrollLock(bodyLockActive);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // Loads a keymode's kit the first time it is shown.
  const load = useCallback(async (target: number) => {
    const url = skinLayoutKitUrl(skin, target);
    if (!url) {
      setStates((prev) => ({ ...prev, [target]: { status: "error", progress: null } }));
      return;
    }
    const controller = new AbortController();
    aborts.current.get(target)?.abort();
    aborts.current.set(target, controller);
    setStates((prev) => ({ ...prev, [target]: { status: "loading", progress: 0 } }));
    try {
      const buffer = await fetchWithProgress(
        url,
        (progress) => setStates((prev) => ({ ...prev, [target]: { status: "loading", progress } })),
        controller.signal,
      );
      const archive = await openOskArchive(buffer);
      const [result, ini] = await Promise.all([
        importReplaySkinFromOsk(new File([buffer], `${skin.name}.osk`), {
          targetKeyCount: target,
          archive,
          lazerBodies: pickedSkinLazerBodies(skin),
        }),
        readArchiveSkinIni(archive),
      ]);
      const base = readSkinLayoutBase(result.settings, target, ini);
      // Every skin opens on its own values; nothing carries over between skins.
      setValues((prev) => prev[target] ? prev : { ...prev, [target]: { ...base.values } });
      setStates((prev) => ({ ...prev, [target]: { status: "ready", progress: 1, settings: result.settings, base } }));
    } catch (error) {
      if (controller.signal.aborted) return;
      setStates((prev) => ({ ...prev, [target]: { status: "error", progress: null } }));
    }
  }, [skin]);

  useEffect(() => {
    if (!open || states[keys]) return;
    void load(keys);
  }, [open, keys, states, load]);

  useEffect(() => () => {
    for (const controller of aborts.current.values()) controller.abort();
  }, []);

  const state = states[keys];
  const base = state?.base ?? null;
  const current = values[keys] ?? null;
  const previewSettings = useMemo(
    () => (state?.settings && base && current ? applySkinLayout(state.settings, base, current) : null),
    [state?.settings, base, current],
  );
  const keys_ = base && current ? keyTransform(base, current) : { scale: 1, shift: 0 };
  const previewUrl = usePreviewRender(previewSettings, keys, keys_.shift, keys_.scale);
  const stageCenter = useMemo(() => {
    if (!previewSettings) return SKIN_PREVIEW_WIDTH / 2;
    const layout = computeSkinPreviewLayout(getReplaySkinProfile(previewSettings, keys), keys);
    return layout.stageX + layout.stageWidth / 2;
  }, [previewSettings, keys]);

  const setField = (field: SkinLayoutField, raw: number) => {
    if (!base || !current) return;
    const value = clampField(field, raw);
    const next = { ...current, [field]: value };
    // Wider or narrower columns grow from the stage's centre.
    if (field === "columnWidth" || field === "columnSpacing") {
      const before = centeredColumnStart(base, current);
      next.columnStart = clampField("columnStart", current.columnStart + (centeredColumnStart(base, next) - before));
    }
    setValues((prev) => ({ ...prev, [keys]: next }));
  };
  const resetKeymode = () => {
    if (!base) return;
    setValues((prev) => ({ ...prev, [keys]: { ...base.values } }));
  };

  // Every keymode the player changed goes into the one download.
  const overrides: Record<number, Record<string, unknown>> = {};
  for (const [keyText, keyState] of Object.entries(states)) {
    const k = Number(keyText);
    if (!keyState.base || !values[k]) continue;
    const lines = skinIniOverrides(keyState.base, values[k]);
    if (lines) overrides[k] = lines;
  }
  const hasChanges = Object.keys(overrides).length > 0;
  const downloadHref = hasChanges ? skinLayoutDownloadUrl(skin.id, overrides) : skinDownloadUrl(skin.id) ?? skin.oskUrl;
  const onDownload = () => {
    track("skin_download", { ...skinEventProperties(skin), layout: hasChanges, layout_keymodes: Object.keys(overrides).map(Number) });
  };

  const switches: SkinLayoutField[] = ["judgementLine", "stageHint"];
  // Lazer is a property of the skin, not the keymode: while a keymode loads,
  // keep the rows the loaded ones had so the panel does not change height.
  const lazer = base?.lazer ?? Object.values(states).find((loaded) => loaded.base)?.base?.lazer ?? Boolean(skin.lazer);
  const fields: SkinLayoutField[] = lazer
    ? ["hitPosition", "columnWidth", "columnSpacing", "scorePosition", "comboPosition"]
    : ["hitPosition", "columnWidth", "columnSpacing", "columnStart", "scorePosition", "comboPosition"];

  if (typeof document === "undefined") return null;
  return createPortal(
    <AnimatePresence onExitComplete={() => setBodyLockActive(false)}>
      {open && (
        <motion.div
          key="skin-layout"
          className="fixed inset-0 z-[120] flex items-stretch justify-center sm:items-center sm:py-6 sm:pl-6 sm:pr-[calc(1.5rem+var(--modal-scrollbar-compensation,0px))] short:items-stretch short:p-0"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.12 }}
        >
          <div className="absolute inset-0 bg-black/85" onClick={onClose} />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={t`Download ${skin.name} with your layout`}
            className="modal-card-mobile-safe relative isolate z-10 grid h-[100dvh] w-full grid-rows-[auto_minmax(180px,38dvh)_minmax(0,1fr)_auto] overflow-hidden bg-osu-b5 shadow-2xl sm:h-auto sm:max-h-[calc(100dvh-3rem)] sm:max-w-[720px] sm:grid-rows-[auto_auto_minmax(0,1fr)_auto] sm:rounded-2xl sm:ring-1 sm:ring-white/10 lg:max-w-[1200px] lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[auto_minmax(0,1fr)_auto] short:h-[100dvh] short:max-h-none short:max-w-none short:grid-cols-[minmax(0,1fr)_300px] short:grid-rows-[auto_minmax(0,1fr)_auto] short:rounded-none short:ring-0"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12, ease: "easeOut" }}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex min-w-0 items-center justify-between gap-3 px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))] sm:px-5 sm:pt-4 lg:col-start-2 lg:row-start-1 lg:pt-5 short:col-start-2 short:row-start-1 short:pt-3">
              <h2 className="min-w-0 truncate text-[16px] font-bold text-white">{skin.name}</h2>
              <button
                type="button"
                onClick={onClose}
                aria-label={t`Close`}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-osu-f1 transition-colors cursor-pointer hover:bg-osu-b3/50 hover:text-white"
              >
                <X className="h-[18px] w-[18px]" strokeWidth={2.4} />
              </button>
            </div>

            <PreviewPane
              keys={keys}
              url={previewUrl}
              placeholderUrl={skin.previews.find((preview) => preview.keys === keys)?.url ?? null}
              state={state}
              stageCenter={stageCenter}
              onRetry={() => void load(keys)}
              className="lg:col-start-1 lg:row-span-3 lg:row-start-1 short:col-start-1 short:row-span-3 short:row-start-1 short:h-auto"
            />

            <div className="scroll-slim min-h-0 overflow-y-auto px-4 pt-3 sm:px-5 lg:col-start-2 lg:row-start-2 lg:pt-0 short:col-start-2 short:row-start-2 short:pt-0">
              {keymodes.length > 1 && (
                <div className="-mx-4 mb-4 flex gap-1.5 overflow-x-auto px-4 sm:-mx-5 sm:px-5 lg:flex-wrap" role="tablist" aria-label={t`Keymode`}>
                  {keymodes.map((k) => {
                    const edited = Boolean(overrides[k]);
                    return (
                      <button
                        key={k}
                        type="button"
                        role="tab"
                        aria-selected={k === keys}
                        onClick={() => setKeys(k)}
                        // A head start: the kit starts loading on hover.
                        onPointerEnter={() => {
                          if (!states[k]) void load(k);
                        }}
                        className={`relative shrink-0 rounded-full px-3.5 py-1 text-[12.5px] font-bold tabular-nums transition cursor-pointer ${k === keys ? "bg-osu-pink text-white" : "bg-osu-b4 text-osu-l2 hover:brightness-110"}`}
                      >
                        {k}K
                        {edited && k !== keys && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-osu-pink" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              )}
              <div className={`grid gap-x-6 gap-y-4 pb-4 sm:grid-cols-2 lg:grid-cols-1 short:grid-cols-1 ${base && current ? "" : "pointer-events-none opacity-40"}`}>
                {fields.map((field) => (
                  <LayoutSlider
                    key={field}
                    label={i18n._(FIELD_LABELS[field])}
                    field={field}
                    value={current?.[field] ?? base?.values[field] ?? null}
                    skinValue={base?.values[field] ?? null}
                    onChange={(value) => setField(field, value)}
                  />
                ))}
              </div>
              <div className={`grid gap-x-6 border-t border-white/[0.07] py-2 sm:grid-cols-2 lg:grid-cols-1 short:grid-cols-1 ${base && current ? "" : "pointer-events-none opacity-40"}`}>
                {switches.map((field) => (
                  <LayoutSwitch
                    key={field}
                    label={i18n._(FIELD_LABELS[field])}
                    on={(current?.[field] ?? base?.values[field] ?? 0) === 1}
                    onChange={(on) => setField(field, on ? 1 : 0)}
                  />
                ))}
              </div>
            </div>

            <div className="flex items-center gap-3 border-t border-white/[0.07] px-4 pb-[max(0.875rem,env(safe-area-inset-bottom))] pt-3.5 sm:px-5 lg:col-start-2 lg:row-start-3 lg:flex-col lg:items-stretch lg:border-t-0 lg:pb-5 lg:pt-1 short:col-start-2 short:row-start-3 short:flex-col short:items-stretch short:border-t-0 short:pb-3 short:pt-1">
              <button
                type="button"
                onClick={resetKeymode}
                disabled={!base || !current || changedFields(base, current).length === 0}
                className="inline-flex shrink-0 items-center gap-1.5 text-[12px] font-semibold text-osu-f1 transition-colors cursor-pointer hover:text-white disabled:cursor-default disabled:opacity-40 disabled:hover:text-osu-f1 lg:self-start short:self-start"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline"><Trans>Use the skin's layout</Trans></span>
                <span className="sm:hidden"><Trans>Skin's layout</Trans></span>
              </button>
              {downloadHref ? (
                <a
                  href={downloadHref}
                  onClick={onDownload}
                  className="ml-auto inline-flex min-w-0 flex-1 items-center justify-center gap-2 rounded-full bg-osu-pink px-5 py-2.5 text-[13px] font-bold text-white transition hover:brightness-110 sm:flex-none lg:ml-0 lg:w-full short:ml-0 short:w-full"
                >
                  <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate"><Trans>Download .osk</Trans></span>
                  {skin.oskSizeBytes ? (
                    <span className="shrink-0 font-semibold text-white/75 tabular-nums">{formatSkinFileSize(skin.oskSizeBytes)}</span>
                  ) : null}
                </a>
              ) : null}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

// The rendered playfield, filling the pane's height and cropped sideways
// around the stage when the pane is narrower than 16:9 (tablets, phones), so
// the hit line and the whole stage stay in view at every size.
interface CrossfadeLayer {
  id: number;
  src: string;
  center: number;
  scene: string;
  visible: boolean;
}

let crossfadeLayerId = 0;
const CROSSFADE_MS = 200;

// Never shows black between two pictures: a new image is decoded first, then
// laid over the one on screen, which stays until the new one is fully in. A
// new scene (another keymode, or the live preview replacing the page's) fades
// in; a new frame of the same scene (a slider move) swaps at once.
function useCrossfadeLayers(shown: { src: string; center: number; scene: string } | null): CrossfadeLayer[] {
  const [layers, setLayers] = useState<CrossfadeLayer[]>([]);
  const lastScene = useRef<string | null>(null);
  const src = shown?.src ?? null;
  const center = shown?.center ?? 0;
  const scene = shown?.scene ?? null;
  const centerRef = useRef(center);
  centerRef.current = center;
  useEffect(() => {
    if (!src || !scene) return;
    let cancelled = false;
    const image = new Image();
    image.src = src;
    void image.decode().then(() => true, () => false).then((decoded) => {
      // A frame superseded (and released) before it decoded is skipped
      // rather than shown as an empty picture.
      if (cancelled || !decoded) return;
      const fade = lastScene.current !== null && lastScene.current !== scene;
      lastScene.current = scene;
      const id = ++crossfadeLayerId;
      // The picture underneath stays put; anything older is already covered.
      setLayers((prev) => [...prev.slice(-1), { id, src, center: centerRef.current, scene, visible: !fade }]);
      if (fade) {
        requestAnimationFrame(() => requestAnimationFrame(() => {
          setLayers((prev) => prev.map((layer) => (layer.id === id ? { ...layer, visible: true } : layer)));
        }));
      }
      window.setTimeout(() => {
        setLayers((prev) => (prev.some((layer) => layer.id === id) ? prev.filter((layer) => layer.id >= id) : prev));
      }, fade ? CROSSFADE_MS + 50 : 0);
    });
    return () => {
      cancelled = true;
    };
  }, [src, scene]);
  // Same frame, new crop (the stage moved): follow it without a new layer.
  useEffect(() => {
    setLayers((prev) => prev.map((layer) => (layer.src === src && layer.scene === scene ? { ...layer, center } : layer)));
  }, [src, scene, center]);
  return layers;
}

function PreviewPane({
  keys,
  url,
  placeholderUrl,
  state,
  stageCenter,
  onRetry,
  className,
}: {
  keys: number;
  url: string | null;
  // The skin page's own preview of this keymode (already in the browser's
  // cache from the page), shown dimmed while the editor's files load.
  placeholderUrl: string | null;
  state: KeymodeState | undefined;
  stageCenter: number;
  onRetry: () => void;
  className: string;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const node = boxRef.current;
    if (!node) return;
    const measure = () => setBox({ width: node.clientWidth, height: node.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const styleFor = (center: number): React.CSSProperties | undefined => {
    if (!box || box.width <= 0 || box.height <= 0) return undefined;
    const scale = box.height / SKIN_PREVIEW_HEIGHT;
    const width = SKIN_PREVIEW_WIDTH * scale;
    const left = width <= box.width
      ? (box.width - width) / 2
      : Math.max(box.width - width, Math.min(0, box.width / 2 - center * scale));
    return { width, height: box.height, left };
  };
  // What the pane shows: this keymode's live frame, else the page's own
  // preview of it while its files load.
  const shown = url
    ? { src: url, center: stageCenter, scene: `${keys}:live` }
    : placeholderUrl
      ? { src: placeholderUrl, center: SKIN_PREVIEW_WIDTH / 2, scene: `${keys}:page` }
      : null;
  const layers = useCrossfadeLayers(shown);
  const loading = !url && (!state || state.status === "loading");
  const failed = !url && state?.status === "error";
  return (
    <div ref={boxRef} className={`relative overflow-hidden bg-black sm:h-[min(405px,48dvh)] lg:h-auto ${className}`}>
      {layers.map((layer) => {
        const style = styleFor(layer.center);
        return style ? (
          <img
            key={layer.id}
            src={layer.src}
            alt=""
            draggable={false}
            className="absolute top-0 max-w-none select-none transition-opacity duration-200 ease-out"
            style={{ ...style, opacity: layer.visible ? 1 : 0 }}
          />
        ) : null;
      })}
      {(loading || failed) && (
        <div className="absolute inset-0 grid place-items-center px-6 text-center">
          {failed ? (
            <div className="rounded-xl bg-black/55 px-5 py-3">
              <p className="text-[13px] font-semibold text-osu-l2"><Trans>The skin files did not load.</Trans></p>
              <button type="button" onClick={onRetry} className="mt-2 text-[12px] font-bold text-osu-pink-light transition-colors cursor-pointer hover:text-white">
                <Trans>Try again</Trans>
              </button>
            </div>
          ) : (
            <div className="w-44 rounded-xl bg-black/55 px-4 py-3">
              <div className="h-1 overflow-hidden rounded-full bg-white/[0.12]">
                <div
                  className={`h-full rounded-full bg-osu-pink transition-[width] duration-150 ${state?.progress == null ? "w-1/3 animate-pulse" : ""}`}
                  style={state?.progress != null ? { width: `${Math.max(4, state.progress * 100)}%` } : undefined}
                />
              </div>
              <p className="mt-2 text-[11px] font-semibold text-osu-l2"><Trans>Loading skin files</Trans></p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// An on/off row in the slider panel's style: the label, and a pill switch.
function LayoutSwitch({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="group flex w-full items-center justify-between gap-3 py-1.5 text-left cursor-pointer outline-none"
    >
      <span className="text-[13px] font-semibold text-osu-l1">{label}</span>
      <span
        className={`relative h-[18px] w-8 shrink-0 rounded-full transition-colors group-focus-visible:ring-2 group-focus-visible:ring-osu-pink/60 ${on ? "bg-osu-pink" : "bg-white/[0.12]"}`}
      >
        <span className={`absolute top-[3px] h-3 w-3 rounded-full bg-white transition-[left] duration-150 ${on ? "left-[17px]" : "left-[3px]"}`} />
      </span>
    </button>
  );
}

function LayoutSlider({
  label,
  field,
  value,
  skinValue,
  onChange,
}: {
  label: string;
  field: SkinLayoutField;
  // Null while the keymode loads: the row keeps its place, empty.
  value: number | null;
  skinValue: number | null;
  onChange: (value: number) => void;
}) {
  const { min, max } = SKIN_LAYOUT_RANGES[field];
  const changed = value != null && skinValue != null && value !== skinValue;
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft == null) return;
    const parsed = Number(draft);
    if (draft.trim() !== "" && Number.isFinite(parsed)) onChange(parsed);
    setDraft(null);
  };
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 truncate text-[13px] font-semibold text-osu-l1">{label}</span>
        <span className="flex shrink-0 items-baseline gap-2">
          {changed && (
            <button
              type="button"
              onClick={() => onChange(skinValue!)}
              className="text-[11px] tabular-nums text-osu-f1 transition-colors cursor-pointer hover:text-white"
            >
              <Trans>skin {skinValue}</Trans>
            </button>
          )}
          <input
            type="text"
            inputMode="numeric"
            aria-label={label}
            value={draft ?? (value == null ? "" : String(value))}
            disabled={value == null}
            onChange={(event) => setDraft(event.target.value.replace(/[^\d]/g, "").slice(0, 3))}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === "Enter") (event.target as HTMLInputElement).blur();
            }}
            className={`w-11 bg-transparent text-right text-[15px] font-bold tabular-nums outline-none focus:text-white ${changed ? "text-osu-pink-light" : "text-white"}`}
          />
        </span>
      </div>
      <SliderTrack min={min} max={max} value={value} skinValue={skinValue} label={label} onChange={onChange} />
    </div>
  );
}

// A thin track filled up to the value, a tick where the skin itself sits,
// and a round thumb. Drag anywhere on it; arrow keys step by 1 (shift: 10).
function SliderTrack({
  min,
  max,
  value,
  skinValue,
  label,
  onChange,
}: {
  min: number;
  max: number;
  value: number | null;
  skinValue: number | null;
  label: string;
  onChange: (value: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const fraction = (v: number) => Math.max(0, Math.min(1, (v - min) / (max - min)));
  const fromPointer = (clientX: number) => {
    const rect = ref.current!.getBoundingClientRect();
    return Math.round(min + Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) * (max - min));
  };
  const changed = value != null && skinValue != null && value !== skinValue;
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value ?? undefined}
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        event.currentTarget.focus();
        setDragging(true);
        onChange(fromPointer(event.clientX));
      }}
      onPointerMove={(event) => {
        if (dragging) onChange(fromPointer(event.clientX));
      }}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 10 : 1;
        if (value == null) return;
        if (event.key === "ArrowRight" || event.key === "ArrowUp") onChange(Math.min(max, value + step));
        else if (event.key === "ArrowLeft" || event.key === "ArrowDown") onChange(Math.max(min, value - step));
        else if (event.key === "Home") onChange(min);
        else if (event.key === "End") onChange(max);
        else return;
        event.preventDefault();
      }}
      className="group mt-1 cursor-pointer touch-none px-[8px] py-2 outline-none"
    >
      <div ref={ref} className="relative h-[5px]">
        <div className="absolute inset-0 rounded-full bg-white/[0.08]" />
        {value != null && (
          <div
            className={`absolute inset-y-0 left-0 rounded-full ${changed ? "bg-osu-pink" : "bg-osu-l2/40"}`}
            style={{ width: `${fraction(value) * 100}%` }}
          />
        )}
        {changed && (
          <div
            className="absolute top-1/2 h-[11px] w-[2px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/50"
            style={{ left: `${fraction(skinValue!) * 100}%` }}
          />
        )}
        {value != null && (
          <div
            className={`absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-osu-b5 bg-white transition-transform group-focus-visible:ring-2 group-focus-visible:ring-osu-pink/60 ${dragging ? "scale-125" : "group-hover:scale-110"}`}
            style={{ left: `${fraction(value) * 100}%` }}
          />
        )}
      </div>
    </div>
  );
}
