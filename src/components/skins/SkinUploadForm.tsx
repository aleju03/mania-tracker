import { Link } from "@tanstack/react-router";
import { ChevronDown, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Trans, useLingui } from "@lingui/react/macro";
import { msg, plural } from "@lingui/core/macro";
import type { ReplaySkinImportResult } from "../../lib/replay-skin-import";
import type { SkinAssetGroup } from "../../lib/skin-asset-explorer";
import type { SkinDeadWeight } from "../../lib/skin-dead-weight";
import type { BackdropScope, PreviewBackdrop } from "../../lib/skin-preview-backdrops";
import type { SkinPreviewChartSnippet } from "../../lib/skin-preview-patterns";
import type { DraftScreenshot } from "../../lib/skin-screenshot-process";
import {
  type DuplicateSkinRef,
  formatSkinFileSize,
  normalizeSkinResolution,
  SKIN_AUTHOR_MAX_LENGTH,
  SKIN_DESCRIPTION_MAX_LENGTH,
  SKIN_MAX_SCREENSHOTS,
  SKIN_RESOLUTION_PRESETS,
  type SkinsClient,
  type SkinSummary,
  type SkinVisibility,
} from "../../lib/skins";
import { Switch } from "../ui/Switch";
import { SkinAssetTiles } from "./SkinAssetExplorer";
import { SkinBackdropRow, type SkinBackdropRowPool, useSkinBackdropSearch } from "./SkinBackdropPicker";
import { SkinCard } from "./SkinCard";
import { SkinPatternRow, type SkinPatternPool } from "./SkinPatternPicker";
import { SkinScreenshotFields } from "./SkinScreenshotFields";

// The form behind the upload window, once an .osk has been read: three short
// pages beside a preview that stays put. What the file already answers (the
// client, the files in it) is a line with a "Change" on it rather than a field.

export type SkinUploadPage = "look" | "details" | "publish";

export interface RenderedPreview {
  blob: Blob;
  width: number;
  height: number;
  url: string;
  accent: string;
}

const CLIENT_NAMES: Record<SkinsClient, string> = { stable: "osu! stable", lazer: "osu! lazer" };

const VISIBILITY_CHOICES: ReadonlyArray<{ value: SkinVisibility; label: ReturnType<typeof msg>; hint: ReturnType<typeof msg> }> = [
  { value: "public", label: msg`Everyone`, hint: msg`It's on the skins page and anyone can download it` },
  { value: "private", label: msg`Only me`, hint: msg`You can still use it in your replays` },
];

// Two rows of the background grid, the flat one included.
const BACKDROP_TILES = 10;

const HEADING = "text-[17px] font-bold leading-tight text-white";
const HINT = "text-[13px] leading-snug text-osu-f1";
const LINK = "text-[13.5px] font-bold text-osu-pink-light transition-colors cursor-pointer enabled:hover:text-white disabled:cursor-default disabled:opacity-50";
const FIELD = "w-full rounded-xl border border-transparent bg-osu-b4 px-4 py-2.5 text-[15px] text-white transition-colors placeholder:text-osu-f1/70 focus:border-osu-pink/60 focus:outline-none";

export interface SkinUploadFormProps {
  page: SkinUploadPage;
  setPage: (page: SkinUploadPage) => void;
  imported: ReplaySkinImportResult | null;
  file: File | null;
  uploading: boolean;
  previews: Map<number, RenderedPreview>;
  previewBusy: boolean;
  // The backdrop behind the keymode on screen, which is what the picker marks
  // as selected; other keymodes can be on a different one.
  backdrop: PreviewBackdrop;
  pickBackdrop: (backdrop: PreviewBackdrop) => void;
  backdropScope: BackdropScope;
  setBackdropScope: (scope: BackdropScope) => void;
  backdropPool: SkinBackdropRowPool;
  patternPool: SkinPatternPool;
  // The chart the keymode on screen renders its notes from; null is the
  // built-in layout.
  pattern: SkinPreviewChartSnippet | null;
  pickPattern: (pattern: SkinPreviewChartSnippet | null) => void;
  // Left out for a skin with no lazer HUD of its own.
  hud?: { shown: boolean; onChange: (shown: boolean) => void };
  assetGroups: SkinAssetGroup[] | null;
  resolveAssetUrl: (path: string) => Promise<string | null>;
  selectedKeymode: number;
  setSelectedKeymode: (keys: number) => void;
  hiddenKeymodes: Set<number>;
  toggleHiddenKeymode: (keys: number) => void;
  hideKeymodes: (keys: number[]) => void;
  coverKeymode: number;
  setCoverKeymode: (keys: number) => void;
  name: string;
  setName: (name: string) => void;
  author: string;
  setAuthor: (author: string) => void;
  description: string;
  setDescription: (description: string) => void;
  resolution: string;
  setResolution: (resolution: string) => void;
  visibility: SkinVisibility;
  setVisibility: (visibility: SkinVisibility) => void;
  client: SkinsClient;
  pickClient: (client: SkinsClient) => void;
  screenshots: DraftScreenshot[];
  addScreenshots: (files: FileList | null) => Promise<void>;
  renameScreenshot: (index: number, label: string) => void;
  removeScreenshot: (index: number) => void;
  // The screenshot that fronts the browse card, when the uploader picked one
  // over the rendered playfields.
  coverShot: number | null;
  setCoverShot: (index: number | null) => void;
  error: string | null;
  // The already-published skin behind a duplicate error, linked from it.
  duplicate: DuplicateSkinRef | null;
  progress: { done: number; total: number; label: string };
  onPublish: () => void;
  onRepick: () => void;
  onDismiss: () => void;
  deadWeight: SkinDeadWeight | null;
  trimming: boolean;
  trimmedBytes: number | null;
  blockedRemoved: string[];
  onTrim: () => void;
}

export function SkinUploadForm(props: SkinUploadFormProps) {
  const { page, imported, uploading, previews, previewBusy, selectedKeymode, setSelectedKeymode, hiddenKeymodes } = props;
  const { t } = useLingui();
  const keymodes = imported?.summary.keymodes ?? [];
  const heroPreview = previews.get(selectedKeymode);

  // Every page starts at its top, whichever of the two boxes is scrolling.
  const scrollerRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scrollerRef.current) scrollerRef.current.scrollTop = 0;
    if (pageRef.current) pageRef.current.scrollTop = 0;
  }, [page]);

  return (
    // On a phone the preview and the page scroll together over a pinned
    // footer; from lg the wrapper dissolves and its two halves sit side by
    // side, the footer under the right one.
    <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)_auto] lg:gap-x-8 lg:px-7 lg:pb-6 lg:pt-2">
      <div ref={scrollerRef} className="scroll-slim min-h-0 flex-1 overflow-y-auto px-4 pb-5 pt-2 sm:px-7 lg:contents">
        <div className={`scroll-slim min-w-0 lg:row-span-2 lg:block lg:overflow-y-auto ${page === "look" ? "" : "hidden"}`}>
          <div className="relative overflow-hidden rounded-[14px] bg-osu-b4">
            <div className="aspect-video w-full">
              {heroPreview ? (
                <img src={heroPreview.url} alt={t`${selectedKeymode}K preview`} className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full items-center justify-center text-[14px] text-osu-f1"><Trans>Rendering the {selectedKeymode}K playfield...</Trans></div>
              )}
            </div>
            {/* The previews on screen stay put while a new backdrop decodes, so
                the wait needs saying out loud instead of showing as a flash. */}
            {heroPreview && previewBusy && (
              <div className="pointer-events-none absolute right-2.5 top-2.5 rounded-md bg-black/70 px-2 py-1 text-[12px] font-bold text-white">
                <Trans>updating</Trans>
              </div>
            )}
          </div>
          {/* Looking through the keymodes only changes what is on screen: what
              shows on the page and on the card are questions of their own. */}
          {keymodes.length > 1 && (
            <div className="mt-3.5 flex gap-2.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:grid lg:grid-cols-[repeat(auto-fill,minmax(100px,1fr))] lg:overflow-visible">
              {keymodes.map((keys) => {
                const preview = previews.get(keys);
                const selected = selectedKeymode === keys;
                return (
                  <button
                    key={keys}
                    type="button"
                    onClick={() => setSelectedKeymode(keys)}
                    aria-pressed={selected}
                    className={`w-[100px] shrink-0 cursor-pointer lg:w-auto ${hiddenKeymodes.has(keys) && !selected ? "opacity-40" : ""}`}
                  >
                    <span className={`block aspect-video overflow-hidden rounded-lg border-[3px] bg-osu-b4 transition-colors ${selected ? "border-osu-pink" : "border-transparent hover:border-osu-f1/40"}`}>
                      {preview && <img src={preview.url} alt="" className="h-full w-full rounded-[5px] object-cover" />}
                    </span>
                    <span className={`mt-1 block text-center text-[13px] font-bold tabular-nums ${selected ? "text-white" : "text-osu-f1"}`}>{keys}K</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div
          ref={pageRef}
          className={`flex min-w-0 flex-col gap-6 scroll-slim lg:mt-0 lg:overflow-y-auto lg:pb-4 lg:pr-1 ${page === "look" ? "mt-6" : ""}`}
        >
          {/* An upload in progress locks every field in one go. */}
          <fieldset disabled={uploading} className="flex min-w-0 flex-col gap-6">
            {page === "look" ? <LookPage {...props} keymodes={keymodes} />
              : page === "details" ? <DetailsPage {...props} />
              : <PublishPage {...props} keymodes={keymodes} />}
          </fieldset>
        </div>
      </div>
      <FormFooter {...props} ready={!previewBusy && !!heroPreview && previews.has(props.coverKeymode)} />
    </div>
  );
}

function Optional() {
  return <span className="text-[13px] font-semibold text-osu-f1"><Trans>(optional)</Trans></span>;
}

function Pill({ on, children, ...rest }: { on: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-pressed={on}
      className={`rounded-full px-3.5 py-1.5 text-[14px] font-bold tabular-nums transition-colors cursor-pointer disabled:cursor-default ${
        on ? "bg-osu-pink/25 text-osu-pink-light" : "bg-osu-b3 text-osu-f1 enabled:hover:text-white"
      }`}
      {...rest}
    >
      {children}
    </button>
  );
}

function LookPage({
  keymodes,
  imported,
  previewBusy,
  backdrop,
  pickBackdrop,
  backdropScope,
  setBackdropScope,
  backdropPool,
  patternPool,
  pattern,
  pickPattern,
  hud,
  selectedKeymode,
  hiddenKeymodes,
  toggleHiddenKeymode,
  hideKeymodes,
}: SkinUploadFormProps & { keymodes: number[] }) {
  const { t } = useLingui();
  const [searchOpen, setSearchOpen] = useState(false);
  const search = useSkinBackdropSearch(backdropPool);
  // Two full rows, always with the cover in use among them.
  const tiles = useMemo<SkinBackdropRowPool>(() => {
    const pool = search.row ?? backdropPool;
    const shown = pool.candidates.slice(0, BACKDROP_TILES - 1);
    const picked = pool.candidates.find((candidate) => candidate.setId === backdrop);
    if (picked && !shown.includes(picked)) shown[shown.length - 1] = picked;
    return { ...pool, candidates: shown };
  }, [search.row, backdropPool, backdrop]);

  // Keymodes whose [Mania] block resolved no note images render with flat
  // colours; most are leftovers from the skin this one was made from.
  const withoutNoteArt = useMemo(() => (imported?.summary.keymodes ?? []).filter((keys) => {
    const columns = imported?.settings.keymodeProfiles[String(keys)]?.assets.columns;
    return !columns?.some((column) => column.tap || column.lnHead || column.lnBody);
  }), [imported]);
  const shownWithoutNoteArt = withoutNoteArt.filter((keys) => !hiddenKeymodes.has(keys));
  const missingList = shownWithoutNoteArt.map((keys) => `${keys}K`).join(", ");

  return (
    <>
      {keymodes.length > 1 && (
        <section>
          <h3 className={HEADING}><Trans>Which keymodes is it for?</Trans></h3>
          <div className="mt-3 flex flex-wrap gap-2">
            {keymodes.map((keys) => {
              const on = !hiddenKeymodes.has(keys);
              return (
                <Pill key={keys} on={on} disabled={on && keymodes.length - hiddenKeymodes.size <= 1} onClick={() => toggleHiddenKeymode(keys)}>
                  {keys}K
                </Pill>
              );
            })}
          </div>
          {/* Offered only while some keymode with note images stays shown. */}
          {shownWithoutNoteArt.length > 0 && withoutNoteArt.length < keymodes.length ? (
            <p className="mt-2.5 text-[13px] leading-snug text-osu-yellow">
              <Trans>No note images found for {missingList}.</Trans>{" "}
              <button type="button" onClick={() => hideKeymodes(shownWithoutNoteArt)} className="font-bold underline underline-offset-2 cursor-pointer hover:text-white">
                <Trans>Turn off</Trans>
              </button>
            </p>
          ) : (
            <p className={`mt-2.5 ${HINT}`}><Trans>The ones you turn off stay in the file but don't show on the page.</Trans></p>
          )}
        </section>
      )}
      {hud && (
        <section className="flex items-center justify-between gap-4">
          <h3 className={HEADING}><Trans>Show your lazer HUD</Trans></h3>
          <Switch checked={hud.shown} onChange={hud.onChange} label={t`Show your lazer HUD`} />
        </section>
      )}
      <section>
        <div className="flex items-baseline gap-4">
          <h3 className={`flex-1 ${HEADING}`}><Trans>Background</Trans></h3>
          <button
            type="button"
            aria-expanded={searchOpen}
            onClick={() => {
              if (searchOpen) search.setQuery("");
              setSearchOpen(!searchOpen);
            }}
            className={LINK}
          >
            <Trans>Find a map</Trans>
          </button>
          <button
            type="button"
            disabled={previewBusy || backdropPool.drawing}
            onClick={() => {
              // A shuffle while searching means "back to random covers".
              search.setQuery("");
              backdropPool.shuffle();
            }}
            className={LINK}
          >
            <Trans>Shuffle</Trans>
          </button>
        </div>
        {searchOpen && (
          <label className="mt-3 flex items-center gap-2 rounded-xl bg-osu-b4 px-3.5 py-2 text-osu-f1">
            <Search size={15} aria-hidden="true" className="shrink-0" />
            <input
              type="text"
              autoFocus
              value={search.query}
              onChange={(event) => search.setQuery(event.target.value)}
              placeholder={t`Song, artist or mapper`}
              aria-label={t`Search maps for a backdrop`}
              autoComplete="off"
              spellCheck={false}
              className="min-w-0 flex-1 bg-transparent text-[14px] text-white outline-none placeholder:text-osu-f1/70"
            />
            {search.query && (
              <button type="button" onClick={() => search.setQuery("")} aria-label={t`Clear map search`} className="cursor-pointer hover:text-white">
                <X size={15} aria-hidden="true" />
              </button>
            )}
          </label>
        )}
        <div className="mt-3 grid grid-cols-5 gap-1.5">
          <SkinBackdropRow
            tiles
            pool={tiles}
            selected={backdrop}
            onPick={pickBackdrop}
            disabled={previewBusy}
            busyNotice={search.row ? <Trans>searching</Trans> : undefined}
            emptyNotice={search.row
              ? (search.failed ? <Trans>map search unavailable</Trans> : <Trans>no maps match</Trans>)
              : undefined}
          />
        </div>
        {keymodes.length > 1 && (
          <div className="mt-3 flex items-center gap-2.5">
            <Switch
              checked={backdropScope === "keymode"}
              onChange={(only) => setBackdropScope(only ? "keymode" : "all")}
              label={t`Only change ${selectedKeymode}K`}
            />
            <span className={HINT}><Trans>Only change {selectedKeymode}K</Trans></span>
          </div>
        )}
      </section>
      <section>
        <div className="flex items-baseline justify-between gap-4">
          <h3 className={HEADING}><Trans>Notes in {selectedKeymode}K</Trans></h3>
          <button type="button" disabled={previewBusy || patternPool.drawing} onClick={() => void patternPool.shuffle()} className={LINK}>
            <Trans>Shuffle</Trans>
          </button>
        </div>
        <div className="mt-3 grid grid-cols-5 gap-1.5">
          <SkinPatternRow tiles pool={patternPool} selected={pattern} onPick={pickPattern} disabled={previewBusy} />
        </div>
      </section>
    </>
  );
}

// Something the form already knows: said in one line, opened to change it.
function Fact({ children, action, open, onToggle, editor }: {
  children: React.ReactNode;
  action: React.ReactNode;
  open: boolean;
  onToggle: () => void;
  editor: React.ReactNode;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-4 text-[15px] text-osu-l2">
        <span className="min-w-0 [&>b]:text-white">{children}</span>
        <button type="button" aria-expanded={open} onClick={onToggle} className={`shrink-0 ${LINK}`}>
          {open ? <Trans>Close</Trans> : action}
        </button>
      </div>
      {open && <div className="mt-2.5">{editor}</div>}
    </div>
  );
}

function DetailsPage({
  file,
  name,
  setName,
  author,
  setAuthor,
  description,
  setDescription,
  resolution,
  setResolution,
  client,
  pickClient,
  assetGroups,
  resolveAssetUrl,
}: SkinUploadFormProps) {
  const { t } = useLingui();
  const [open, setOpen] = useState<"client" | "resolution" | "files" | null>(null);
  const toggle = (fact: NonNullable<typeof open>) => setOpen(open === fact ? null : fact);
  const madeFor = CLIENT_NAMES[client];
  const looksRight = resolution.trim();
  const invalidResolution = looksRight !== "" && !normalizeSkinResolution(resolution);
  const fileCount = (assetGroups ?? []).reduce((total, group) => total + group.entries.length, 0);
  const fileWord = t`${plural(fileCount, { one: "# file", other: "# files" })}`;
  const size = file ? formatSkinFileSize(file.size) : "";

  return (
    <>
      <label className="block">
        <span className={HEADING}><Trans>Name</Trans></span>
        <input type="text" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} className={`mt-2.5 ${FIELD}`} />
      </label>
      <div>
        <label className="block">
          <span className={HEADING}><Trans>Who made it?</Trans></span>
          <input
            type="text"
            value={author}
            maxLength={SKIN_AUTHOR_MAX_LENGTH}
            onChange={(event) => setAuthor(event.target.value)}
            className={`mt-2.5 ${FIELD}`}
          />
        </label>
        <p className={`mt-2 ${HINT}`}><Trans>If you edited someone's skin, put their name here.</Trans></p>
      </div>
      <label className="block">
        <span className={HEADING}><Trans>Anything people should know?</Trans> <Optional /></span>
        <textarea
          value={description}
          maxLength={SKIN_DESCRIPTION_MAX_LENGTH}
          rows={3}
          onChange={(event) => setDescription(event.target.value)}
          placeholder={t`What you changed, whose skin it was, settings to use`}
          className={`mt-2.5 block resize-y leading-relaxed ${FIELD}`}
        />
      </label>
      <div className="flex flex-col gap-3">
        <Fact
          action={<Trans>Change</Trans>}
          open={open === "client"}
          onToggle={() => toggle("client")}
          editor={(
            <div className="flex flex-wrap gap-2">
              {(["stable", "lazer"] as const).map((option) => (
                <Pill key={option} on={client === option} onClick={() => pickClient(option)}>{CLIENT_NAMES[option]}</Pill>
              ))}
            </div>
          )}
        >
          <Trans>Made for <b>{madeFor}</b></Trans>
        </Fact>
        <Fact
          action={<Trans>Change</Trans>}
          open={open === "resolution"}
          onToggle={() => toggle("resolution")}
          editor={(
            <div className="flex flex-wrap items-center gap-2">
              <Pill on={!looksRight} onClick={() => setResolution("")}><Trans>Any</Trans></Pill>
              {SKIN_RESOLUTION_PRESETS.map((preset) => (
                <Pill key={preset} on={normalizeSkinResolution(resolution) === preset} onClick={() => setResolution(preset)}>{preset}</Pill>
              ))}
              <input
                type="text"
                value={resolution}
                maxLength={12}
                onChange={(event) => setResolution(event.target.value)}
                placeholder={t`Another one`}
                aria-label={t`Resolution`}
                aria-invalid={invalidResolution}
                className={`w-[130px] rounded-full border bg-osu-b4 px-3.5 py-1.5 text-[14px] text-white placeholder:text-osu-f1/70 focus:outline-none ${
                  invalidResolution ? "border-osu-red-light/70" : "border-transparent focus:border-osu-pink/60"
                }`}
              />
            </div>
          )}
        >
          {looksRight ? <Trans>Looks right at <b>{looksRight}</b></Trans> : <Trans>Looks right at <b>any resolution</b></Trans>}
        </Fact>
        {assetGroups && assetGroups.length > 0 && (
          <Fact
            action={<Trans>Look inside</Trans>}
            open={open === "files"}
            onToggle={() => toggle("files")}
            editor={<DetectedAssets groups={assetGroups} resolve={resolveAssetUrl} />}
          >
            <Trans><b>{fileWord}</b> in the .osk, {size}</Trans>
          </Fact>
        )}
      </div>
    </>
  );
}

function PublishPage({
  keymodes,
  previews,
  hiddenKeymodes,
  coverKeymode,
  setCoverKeymode,
  name,
  author,
  visibility,
  setVisibility,
  screenshots,
  addScreenshots,
  renameScreenshot,
  removeScreenshot,
  coverShot,
  setCoverShot,
  file,
  uploading,
}: SkinUploadFormProps & { keymodes: number[] }) {
  const { t, i18n } = useLingui();
  const shown = keymodes.filter((keys) => !hiddenKeymodes.has(keys));
  const shot = coverShot != null ? screenshots[coverShot] : undefined;
  const cover = shot ?? previews.get(coverKeymode);
  // The real card, over a skin that does not exist yet.
  const draft: SkinSummary = {
    id: "draft",
    slug: null,
    name: name.trim(),
    author: author.trim() || null,
    description: null,
    ownerUserId: 0,
    ownerUsername: "",
    keymodes: shown,
    accentColor: previews.get(coverKeymode)?.accent ?? null,
    downloadCount: 0,
    previewUrl: cover?.url ?? null,
    previewWidth: cover?.width ?? null,
    previewHeight: cover?.height ?? null,
    previews: [],
    screenshots: [],
    oskUrl: null,
    oskSizeBytes: file?.size ?? null,
    oskSha256: null,
    oskUpdatedAt: null,
    status: "pending",
    visibility,
    publishedAt: null,
  };

  return (
    <>
      <section>
        <h3 className={HEADING}><Trans>Who can see it?</Trans></h3>
        <div className="mt-3 flex gap-2.5">
          {VISIBILITY_CHOICES.map((choice) => {
            const on = visibility === choice.value;
            return (
              <button
                key={choice.value}
                type="button"
                onClick={() => setVisibility(choice.value)}
                aria-pressed={on}
                className={`flex flex-1 flex-col justify-start rounded-[14px] px-3.5 py-3 text-left transition-colors cursor-pointer disabled:cursor-default ${
                  on ? "bg-osu-pink/20" : "bg-osu-b4 enabled:hover:bg-osu-b3"
                }`}
              >
                <span className={`block text-[16px] font-bold ${on ? "text-white" : "text-osu-l2"}`}>{i18n._(choice.label)}</span>
                <span className={`mt-1 block ${HINT}`}>{i18n._(choice.hint)}</span>
              </button>
            );
          })}
        </div>
      </section>
      <SkinScreenshotFields
        screenshots={screenshots}
        onAdd={(files) => void addScreenshots(files)}
        onRename={renameScreenshot}
        onRemove={removeScreenshot}
        disabled={uploading}
        heading={(
          <div>
            <h3 className={HEADING}><Trans>Screenshots</Trans> <Optional /></h3>
            <p className={`mt-1 ${HINT}`}><Trans>Up to {SKIN_MAX_SCREENSHOTS}, from the game</Trans></p>
          </div>
        )}
      />
      <section>
        <h3 className={HEADING}><Trans>Cover picture</Trans></h3>
        <p className={`mt-1 ${HINT}`}><Trans>What people see on the skins page</Trans></p>
        {shown.length + screenshots.length > 1 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {shown.map((keys) => (
              <Pill key={keys} on={coverShot == null && coverKeymode === keys} onClick={() => setCoverKeymode(keys)}>{keys}K</Pill>
            ))}
            {screenshots.map((screenshot, index) => (
              <Pill key={screenshot.url} on={coverShot === index} onClick={() => setCoverShot(index)}>
                {screenshot.label.trim() || t`Shot ${index + 1}`}
              </Pill>
            ))}
          </div>
        )}
        <div className="mt-3 w-full max-w-[230px]" inert>
          <SkinCard skin={draft} />
        </div>
      </section>
    </>
  );
}

function FormFooter({
  page,
  setPage,
  ready,
  uploading,
  progress,
  error,
  duplicate,
  onPublish,
  onRepick,
  onDismiss,
  deadWeight,
  trimming,
  trimmedBytes,
  blockedRemoved,
  onTrim,
}: SkinUploadFormProps & { ready: boolean }) {
  const { t } = useLingui();
  const percent = progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0;
  const removedSize = trimmedBytes != null ? formatSkinFileSize(trimmedBytes) : "";
  const firstRemoved = blockedRemoved.slice(0, 3).join(", ");
  const moreRemoved = blockedRemoved.length - 3;
  const removedNames = moreRemoved > 0 ? t`${firstRemoved} and ${moreRemoved} more` : firstRemoved;

  return (
    <div className="flex shrink-0 flex-col gap-3 border-t border-white/[0.07] px-4 py-3 sm:px-7 lg:col-start-2 lg:border-t-0 lg:px-0 lg:pb-0 lg:pt-3">
      {page === "look" && blockedRemoved.length > 0 && (
        <p className={HINT}><Trans>Left out {removedNames} because skins can't include programs, shortcuts or other archives.</Trans></p>
      )}
      {page === "publish" && deadWeight && !uploading && (
        <SkinDeadWeightNotice deadWeight={deadWeight} trimming={trimming} onTrim={onTrim} />
      )}
      {page === "publish" && removedSize && !deadWeight && (
        <p className={HINT}><Trans>Removed {removedSize} of files osu! never loads.</Trans></p>
      )}
      {error && (
        <div role="alert" className="text-[14px] font-semibold text-osu-red-light">
          {error}
          {duplicate && (
            <>
              {" "}
              <Link
                to="/skins/$id"
                params={{ id: duplicate.slug ?? duplicate.id }}
                onClick={onDismiss}
                className="underline underline-offset-2 hover:text-osu-l1"
              >
                {duplicate.name || t`View it`}
              </Link>
              {duplicate.ownerUsername ? ` ${t`(uploaded by ${duplicate.ownerUsername})`}` : ""}
            </>
          )}
        </div>
      )}
      {uploading ? (
        <div className="flex flex-col gap-2 py-1.5">
          <div className="h-2 overflow-hidden rounded-full bg-osu-b4">
            <div className="h-full bg-osu-pink transition-[width] duration-150" style={{ width: `${percent}%` }} />
          </div>
          <div className="flex items-baseline justify-between gap-2 text-[13px] text-osu-f1">
            <span className="truncate">{progress.label}</span>
            <span className="shrink-0 tabular-nums">{percent}%</span>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={page === "look" ? onRepick : () => setPage(page === "publish" ? "details" : "look")}
            className="py-2 text-[14px] font-semibold text-osu-f1 transition-colors cursor-pointer hover:text-osu-l1"
          >
            {page === "look" ? <Trans>Pick a different file</Trans> : <Trans>Back</Trans>}
          </button>
          <button
            type="button"
            onClick={page === "publish" ? onPublish : () => setPage(page === "look" ? "details" : "publish")}
            disabled={page === "publish" && !ready}
            className="rounded-full bg-osu-pink px-7 py-2.5 text-[15px] font-bold text-white transition cursor-pointer enabled:hover:brightness-110 disabled:cursor-default disabled:opacity-50"
          >
            {page === "publish" ? <Trans>Upload skin</Trans> : <Trans>Next</Trans>}
          </button>
        </div>
      )}
    </div>
  );
}

// What the archive holds: a chip per group, and a chip expands into the same
// asset tiles the skin page explorer renders.
function DetectedAssets({ groups, resolve }: {
  groups: SkinAssetGroup[];
  resolve: (path: string) => Promise<string | null>;
}) {
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const open = groups.find((group) => group.key === openGroup) ?? null;
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap gap-2">
        {groups.map((group) => (
          <Pill key={group.key} on={group.key === openGroup} onClick={() => setOpenGroup(group.key === openGroup ? null : group.key)}>
            {group.title} {group.entries.length}
          </Pill>
        ))}
      </div>
      {open && <SkinAssetTiles entries={open.entries} resolve={resolve} className="flex max-h-[240px] flex-wrap gap-2 overflow-y-auto" />}
    </div>
  );
}

const DEAD_WEIGHT_LABELS = {
  archive: msg`Another skin or archive inside it`,
  leftover: msg`Editor and system files`,
  unreferenced: msg`Files in folders skin.ini doesn't use`,
  copy: msg`Copies of files`,
} as const;

// Files in the .osk that osu! never loads: one line with what they cost, the
// button that uploads a copy without them, and the files grouped by reason.
function SkinDeadWeightNotice({
  deadWeight,
  trimming,
  onTrim,
}: {
  deadWeight: SkinDeadWeight;
  trimming: boolean;
  onTrim: () => void;
}) {
  const { t, i18n } = useLingui();
  const [expanded, setExpanded] = useState(false);
  const size = formatSkinFileSize(deadWeight.bytes);
  const fileCount = deadWeight.files.length;
  const groups = (Object.keys(DEAD_WEIGHT_LABELS) as Array<keyof typeof DEAD_WEIGHT_LABELS>)
    .map((kind) => {
      const files = deadWeight.files.filter((entry) => entry.kind === kind);
      return { kind, files, bytes: files.reduce((total, entry) => total + entry.bytes, 0) };
    })
    .filter((group) => group.files.length > 0)
    .sort((a, b) => b.bytes - a.bytes);

  return (
    <div className="flex flex-col gap-2">
      <p className="text-[14px] leading-snug text-osu-l2">
        <Trans>{size} of this .osk is files osu! never loads.</Trans>
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onTrim}
          disabled={trimming}
          className="rounded-full bg-osu-b3/60 px-4 py-2 text-[13px] font-bold text-white transition cursor-pointer hover:brightness-110 disabled:cursor-default disabled:opacity-50"
        >
          {trimming ? <Trans>Removing...</Trans> : <Trans>Upload without them</Trans>}
        </button>
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
          className="flex items-center gap-1 text-[13px] font-semibold text-osu-f1 transition-colors cursor-pointer hover:text-osu-l1"
        >
          {t`${plural(fileCount, { one: "# file", other: "# files" })}`}
          <ChevronDown className={`h-3 w-3 transition-transform ${expanded ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
      </div>
      {expanded && (
        <div className="max-h-[140px] overflow-y-auto text-[12px]">
          {groups.map((group) => (
            <div key={group.kind} className="pb-1.5">
              <div className="flex justify-between gap-3 py-0.5 font-bold text-osu-l2">
                <span>{i18n._(DEAD_WEIGHT_LABELS[group.kind])}</span>
                <span className="shrink-0 tabular-nums">{formatSkinFileSize(group.bytes)}</span>
              </div>
              <ul className="text-osu-f1">
                {group.files.map((entry) => (
                  <li key={entry.path} className="flex justify-between gap-3 py-px">
                    <span className="min-w-0 truncate" title={entry.path}>{entry.path}</span>
                    <span className="shrink-0 tabular-nums">{formatSkinFileSize(entry.bytes)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

