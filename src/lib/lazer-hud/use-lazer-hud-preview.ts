import { useEffect, useMemo, useState } from "react";
import type { SkinSummary } from "../skins";

export interface LazerHudPreview {
  // "none" when the skin has no lazer HUD, or it could not be drawn.
  status: "none" | "drawing" | "ready";
  url: string | null;
  keys: number | null;
}

const NONE: LazerHudPreview = { status: "none", url: null, keys: null };

// The keymode a skin is recognised by: the one on its card, then 4K.
function hudKeymode(skin: SkinSummary): number | null {
  const cover = skin.previews.find((preview) => preview.url === skin.previewUrl)?.keys;
  return cover ?? (skin.keymodes.includes(4) ? 4 : skin.keymodes[0] ?? null);
}

// Draws a skin's lazer HUD once its page is open. The files behind it are a few
// hundred KB; the drawing code only loads for skins that have a HUD.
export function useLazerHudPreview(skin: SkinSummary | null): LazerHudPreview {
  const keys = skin?.lazerHud && skin.visibility === "public" && skin.status === "published" && skin.oskUrl ? hudKeymode(skin) : null;
  const source = skin && keys != null ? `${skin.id}:${keys}:${skin.oskUrl}` : null;
  const [drawn, setDrawn] = useState<{ source: string; url: string | null } | null>(null);

  useEffect(() => {
    if (!source || !skin || keys == null) return;
    let cancelled = false;
    let url: string | null = null;
    void import("./preview")
      .then(({ renderLazerHudPreview }) => renderLazerHudPreview(skin, keys))
      .catch(() => null)
      .then((blob) => {
        if (cancelled) return;
        url = blob ? URL.createObjectURL(blob) : null;
        setDrawn({ source, url });
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
    // The source names everything about the skin this depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);

  return useMemo(() => {
    if (!source) return NONE;
    if (drawn?.source !== source) return { status: "drawing", url: null, keys };
    return drawn.url ? { status: "ready", url: drawn.url, keys } : NONE;
  }, [source, drawn, keys]);
}
