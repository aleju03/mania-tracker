import type { OskArchive } from "../replay-skin-import";
import { anchorFraction } from "./box";
import { readHudLayout, type HudLayout } from "./layout-file";
import { HUD_PIECES, usesInter, type HudPieceContext, type HudPieceInfo } from "./pieces";
import { loadHudFonts } from "./text";
import { readHudSkin, type HudSkin } from "./textures";

// lazer lays its HUD out on a screen 768 units tall, whatever the window.
export const HUD_HEIGHT = 768;

export interface LazerHud {
  layout: HudLayout;
  skin: HudSkin;
  keyCount: number;
  uiScale: number;
}

// Some layouts are made for a UI scale other than lazer's default, and fall
// apart without it: panels meant to frame the stage drift off it. The file does
// not say, so their makers put it in the name or the description ("[UI scale
// 0.95x]", "use UI scaling of 0.95x").
export function hudUiScale(words: string): number {
  const match = /\bscal(?:e|ing)\b[^\d\n]{0,8}([01][.,]\d{1,2})/i.exec(words)
    ?? /([01][.,]\d{1,2})\s*x?\s*(?:ui\s*)?scal(?:e|ing)\b/i.exec(words);
  const scale = match ? Number(match[1].replace(",", ".")) : 1;
  // The range of lazer's own setting.
  return scale >= 0.8 && scale <= 1.6 ? scale : 1;
}

export async function openLazerHud(archive: OskArchive, ini: string, keyCount: number, uiScale = 1): Promise<LazerHud | null> {
  const skin = readHudSkin(archive, ini, keyCount);
  const layout = await readHudLayout(archive, skin.comboPosition);
  return layout && { layout, skin, keyCount, uiScale };
}

// Draws the HUD over a finished stage. The stage is where the playfield sits on
// the canvas, for the pieces pinned to it.
export async function drawLazerHud(
  ctx: CanvasRenderingContext2D,
  hud: LazerHud,
  canvas: { width: number; height: number },
  stage: { x: number; width: number },
): Promise<void> {
  await loadHudFonts({ inter: [...hud.layout.screen, ...hud.layout.stage].some(usesInter) });
  const unit = (canvas.height / HUD_HEIGHT) * hud.uiScale;
  const height = canvas.height / unit;
  const base = { skin: hud.skin, keyCount: hud.keyCount, screenScale: (1080 / HUD_HEIGHT) * hud.uiScale };
  const layers = [
    { pieces: hud.layout.screen, x: 0, context: { ...base, layer: { w: canvas.width / unit, h: height } } },
    { pieces: hud.layout.stage, x: stage.x, context: { ...base, layer: { w: stage.width / unit, h: height } } },
  ];
  for (const layer of layers) {
    // Built side by side, since most wait on images, and drawn in order.
    const built = await Promise.all(layer.pieces.map((info) => buildPiece(info, layer.context)));
    ctx.save();
    ctx.setTransform(unit, 0, 0, unit, layer.x, 0);
    built.forEach((piece) => piece?.(ctx));
    ctx.restore();
  }
}

async function buildPiece(info: HudPieceInfo, context: HudPieceContext): Promise<((ctx: CanvasRenderingContext2D) => void) | null> {
  const build = Object.hasOwn(HUD_PIECES, info.type) ? HUD_PIECES[info.type] : null;
  if (!build || info.scale.x === 0 || info.scale.y === 0) return null;
  // One piece failing leaves the rest of the HUD standing.
  const piece = await Promise.resolve(build(info, context)).catch(() => null);
  if (!piece) return null;
  const { box, margin = {}, shear = 0, move } = piece;
  const anchor = anchorFraction(move?.anchor ?? info.anchor);
  const origin = anchorFraction(info.origin);
  const position = move?.position ?? info.position;
  const { left = 0, right = 0, top = 0, bottom = 0 } = margin;
  return (ctx) => {
    ctx.save();
    ctx.translate(anchor.x * context.layer.w + position.x, anchor.y * context.layer.h + position.y);
    ctx.rotate((info.rotation * Math.PI) / 180);
    if (shear) ctx.transform(1, 0, -shear, 1, 0, 0);
    ctx.scale(info.scale.x, info.scale.y);
    // The origin counts the margin, so a piece pinned to the right edge stops
    // short of it.
    ctx.translate(left - origin.x * (box.w + left + right), top - origin.y * (box.h + top + bottom));
    box.draw(ctx);
    ctx.restore();
  };
}
