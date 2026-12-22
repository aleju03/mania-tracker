import { useEffect, useState } from "react";
import { openSkinHud, type SkinHud } from "./render";

// The lazer HUD in a picked .osk: null when it has none, undefined while the
// file is still being looked at, so the first render can wait for the answer.
export function useSkinHud(file: Blob | null): SkinHud | null | undefined {
  const [opened, setOpened] = useState<{ file: Blob; hud: SkinHud | null } | null>(null);
  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    void openSkinHud(file).catch(() => null).then((hud) => {
      if (!cancelled) setOpened({ file, hud });
    });
    return () => {
      cancelled = true;
    };
  }, [file]);
  return opened && opened.file === file ? opened.hud : undefined;
}
