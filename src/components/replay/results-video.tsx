import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { I18nProvider } from "@lingui/react";
import type { ReactNode } from "react";
import { avatarImageSrc, avatarUrlUserId } from "#/components/ui/Avatar";
import { userCoverProxyUrl } from "#/lib/team-image";
import { getI18n } from "#/lib/i18n";
import type { AppLocale } from "#/lib/locale";
import type { OskRankingArt } from "#/lib/replay-skin-import";
import { DomRasterizer } from "#/lib/replay-export/dom-raster";
import type { ResultsCue } from "#/lib/replay-export/audio/hitsounds";
import { LAZER_RESULTS_DISPLAY_DELAY_MS } from "#/lib/replay-export/results";
import {
  LAZER_RESULTS_BACKGROUND_SCALE, LAZER_RESULTS_FADE_MS, LAZER_RESULTS_SETTLE_MS, LazerResultsScreen,
  lazerResultsBackdrop, lazerResultsScale, lazerResultsSoundtrack,
  type LazerResultsBeatmap, type LazerResultsScore,
} from "./LazerResultsScreen";
import {
  RANKING_BACKGROUND_BRIGHTNESS, STABLE_OUTRO_PLAYFIELD_FADE_MS, StableResultsScreen, stableOutroFrame,
  type StableResultsBeatmap, type StableResultsScore,
} from "./StableResultsScreen";

// The score screens inside an exported video. The panels are the viewer's own
// components, mounted out of sight and rasterized; what is behind them (the
// play fading, the map's background) is drawn straight onto the video canvas.

export type ReplayExportResultsContent =
  | { screen: "stable"; score: StableResultsScore; beatmap: StableResultsBeatmap; skinArt: OskRankingArt | null }
  | { screen: "lazer"; score: LazerResultsScore; others: LazerResultsScore[]; beatmap: LazerResultsBeatmap };

type Draw = (ctx: CanvasRenderingContext2D) => void;
type Rect = { x: number; y: number; width: number; height: number };
type Size = { width: number; height: number };

export type ResultsPainter = {
  /** From here the play underneath no longer shows. */
  coversStageAtMs: number;
  cues: ResultsCue[];
  /** The frame `ms` into the score screen; null leaves the canvas as it is. */
  prepare: (ms: number) => Promise<Draw | null>;
  destroy: () => void;
};

const noop = () => {};
/** Every face the two screens draw with, loaded before the first layout. */
const FONTS = ["300 16px Torus", "400 16px Torus", "600 16px Torus", "800 16px Torus", "16px Venera", "16px Aller", "16px osu-extra"];

/** osu!'s CDN sends no CORS headers, so its pictures are read through the site. */
function readableUrl(url: string): string {
  if (avatarUrlUserId(url) != null) return avatarImageSrc(url, undefined, { proxy: true }) ?? url;
  return userCoverProxyUrl(url) ?? url;
}

function mount(viewport: Size, locale: string) {
  const host = document.createElement("div");
  host.className = "ui-scale-fixed";
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${viewport.width}px;height:${viewport.height}px;overflow:hidden;pointer-events:none`;
  host.setAttribute("aria-hidden", "true");
  host.inert = true;
  // What gets rasterized: the same box, without the host's own place off screen.
  const stage = document.createElement("div");
  stage.style.cssText = `position:relative;width:${viewport.width}px;height:${viewport.height}px;overflow:hidden`;
  host.appendChild(stage);
  document.body.appendChild(host);
  const root = createRoot(stage);
  return {
    stage,
    show: (node: ReactNode) => flushSync(() => root.render(<I18nProvider i18n={getI18n(locale as AppLocale)}>{node}</I18nProvider>)),
    destroy: () => {
      root.unmount();
      host.remove();
    },
  };
}

/** The map's background covering the picture, drawn once. */
function coverLayer(background: ImageBitmap | HTMLImageElement | null, size: Size, scale = 1, blur = 0): HTMLCanvasElement | null {
  if (!background) return null;
  const sourceWidth = background instanceof HTMLImageElement ? background.naturalWidth : background.width;
  const sourceHeight = background instanceof HTMLImageElement ? background.naturalHeight : background.height;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(size.width));
  canvas.height = Math.max(1, Math.round(size.height));
  const ctx = canvas.getContext("2d");
  if (!ctx || !(sourceWidth > 0) || !(sourceHeight > 0)) return null;
  const cover = Math.max(canvas.width / sourceWidth, canvas.height / sourceHeight) * scale;
  if (blur > 0) ctx.filter = `blur(${blur}px)`;
  ctx.drawImage(background, (canvas.width - sourceWidth * cover) / 2, (canvas.height - sourceHeight * cover) / 2, sourceWidth * cover, sourceHeight * cover);
  return canvas;
}

function blackOver(ctx: CanvasRenderingContext2D, rect: Rect, alpha: number) {
  if (alpha <= 0) return;
  ctx.fillStyle = `rgba(0, 0, 0, ${alpha})`;
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
}

function layerOver(ctx: CanvasRenderingContext2D, layer: CanvasImageSource | null, rect: Rect, alpha: number, blend: GlobalCompositeOperation = "source-over") {
  if (!layer || alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.globalCompositeOperation = blend;
  ctx.drawImage(layer, rect.x, rect.y, rect.width, rect.height);
  ctx.restore();
}

export async function createResultsPainter(options: {
  content: ReplayExportResultsContent;
  /** Logical size the screen lays out at: the captured view's. */
  viewport: Size;
  /** Where the picture sits on the video canvas, in video pixels. */
  composition: Rect;
  background: ImageBitmap | HTMLImageElement | null;
  /** The background's brightness during play, where the fade picks up. */
  startBrightness: number;
  locale: string;
}): Promise<ResultsPainter> {
  const { content, viewport, composition: rect, background, startBrightness, locale } = options;
  await Promise.all(FONTS.map((font) => document.fonts.load(font).catch(() => [])));
  const { stage, show, destroy } = mount(viewport, locale);
  const output = { width: Math.round(rect.width), height: Math.round(rect.height) };
  try {
    if (content.screen === "stable") {
      const { score, beatmap, skinArt } = content;
      show(<StableResultsScreen still score={score} beatmap={beatmap} skinArt={skinArt} backgroundUrl={null} startBrightness={startBrightness} onBack={noop} onWatchReplay={noop} />);
      const panel = await (await DomRasterizer.create(stage, viewport, output, readableUrl)).render();
      const cover = coverLayer(background, output);
      const ranking = document.createElement("canvas");
      ranking.width = output.width;
      ranking.height = output.height;
      const ctx = ranking.getContext("2d");
      if (!ctx) throw new Error("Couldn't create the score screen's canvas.");
      const full = { x: 0, y: 0, ...output };
      blackOver(ctx, full, 1);
      layerOver(ctx, cover, full, RANKING_BACKGROUND_BRIGHTNESS);
      layerOver(ctx, panel, full, 1);
      let settled = false;
      return {
        coversStageAtMs: STABLE_OUTRO_PLAYFIELD_FADE_MS,
        cues: [],
        prepare: async (ms) => {
          if (settled) return null;
          const frame = stableOutroFrame(ms, startBrightness);
          settled = frame.settled;
          return (target) => {
            blackOver(target, rect, frame.playfieldFade);
            // Added, not blended: the background fades in with the black as one layer.
            layerOver(target, cover, rect, frame.playfieldFade * frame.background, "lighter");
            blackOver(target, rect, frame.black);
            layerOver(target, ranking, rect, frame.ranking);
          };
        },
        destroy,
      };
    }

    const { score, others, beatmap } = content;
    const step = (clockMs: number) => show(
      <LazerResultsScreen
        score={score} others={others} beatmap={beatmap} backgroundUrl={null} startBrightness={startBrightness}
        volume={0} clockMs={clockMs} onBack={noop} onWatchReplay={noop}
      />,
    );
    // The finished screen first, so every style and image it uses is collected.
    step(LAZER_RESULTS_SETTLE_MS);
    const raster = await DomRasterizer.create(stage, viewport, output, readableUrl);
    await raster.render();
    const sharp = coverLayer(background, output, LAZER_RESULTS_BACKGROUND_SCALE);
    const blurred = coverLayer(background, output, LAZER_RESULTS_BACKGROUND_SCALE, 10 * lazerResultsScale(viewport) * (output.width / viewport.width));
    const behind = document.createElement("canvas");
    behind.width = output.width;
    behind.height = output.height;
    const behindCtx = behind.getContext("2d");
    if (!behindCtx) throw new Error("Couldn't create the score screen's canvas.");
    const full = { x: 0, y: 0, ...output };
    let settled = false;
    return {
      coversStageAtMs: LAZER_RESULTS_DISPLAY_DELAY_MS + LAZER_RESULTS_FADE_MS,
      cues: lazerResultsSoundtrack(score).map((cue) => ({ ...cue, atMs: cue.atMs + LAZER_RESULTS_DISPLAY_DELAY_MS })),
      prepare: async (ms) => {
        const e = ms - LAZER_RESULTS_DISPLAY_DELAY_MS;
        if (e < 0 || settled) return null;
        settled = e >= LAZER_RESULTS_SETTLE_MS;
        const backdrop = lazerResultsBackdrop(e, startBrightness);
        step(e);
        const panel = await raster.render();
        return (target) => {
          blackOver(behindCtx, full, 1);
          layerOver(behindCtx, sharp, full, 1 - backdrop.blur);
          layerOver(behindCtx, blurred, full, backdrop.blur);
          blackOver(behindCtx, full, 1 - backdrop.brightness);
          layerOver(target, behind, rect, backdrop.alpha);
          // The screen carries its own fade.
          layerOver(target, panel, rect, 1);
        };
      },
      destroy,
    };
  } catch (error) {
    destroy();
    throw error;
  }
}
