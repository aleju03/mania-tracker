import { importReplaySkinFromOsk, openOskArchive } from "../replay-skin-import";
import { skinLayoutKitUrl } from "../skin-layout";
import { loadSkinPreviewBackgroundForSet, renderSkinPreview } from "../skin-preview-render";
import type { SkinSummary } from "../skins";
import { drawLazerHud, hudUiScale, openLazerHud } from "./render";

// One calm, dark cover behind every HUD, so two skins side by side differ only
// where the skins do.
const BACKDROP_SET = 2556057;
// 1080p: HUD text is set for it, and half of it is unreadable any smaller.
const DETAIL = 1.5;

// The skin's stage with its lazer HUD over it, or null when the archive turns
// out to have no HUD layout.
export async function renderLazerHudPreview(skin: SkinSummary, keys: number): Promise<Blob | null> {
  const url = skinLayoutKitUrl(skin, keys, "hud");
  if (!url) return null;
  const response = await fetch(url);
  if (!response.ok) return null;
  const kit = await response.arrayBuffer();
  const archive = await openOskArchive(kit);
  const iniPath = [...archive.lookup.keys()].filter((path) => /(^|\/)skin\.ini$/.test(path)).sort((a, b) => a.length - b.length)[0];
  const ini = iniPath ? await archive.lookup.get(iniPath)?.async("string") ?? "" : "";
  const hud = await openLazerHud(archive, ini, keys, hudUiScale(`${skin.name}\n${skin.description ?? ""}`));
  if (!hud) return null;
  try {
    const [{ settings }, background] = await Promise.all([
      importReplaySkinFromOsk(new File([kit], `${skin.name}.osk`), { targetKeyCount: keys, archive, lazerBodies: true }),
      loadSkinPreviewBackgroundForSet(BACKDROP_SET),
    ]);
    const { blob } = await renderSkinPreview(settings, keys, {
      background,
      detail: DETAIL,
      hud: (ctx, stage) => drawLazerHud(ctx, hud, ctx.canvas, stage),
    });
    return blob;
  } finally {
    hud.skin.dispose();
  }
}
