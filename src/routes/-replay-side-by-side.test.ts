import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const pickerSource = fs.readFileSync(path.resolve(__dirname, "../components/replay/ReplaySideBySidePicker.tsx"), "utf8");
const searchSource = fs.readFileSync(path.resolve(__dirname, "../lib/player-search.ts"), "utf8");

describe("side by side tab", () => {
  // Browsing must not spend the osu! API budget: only committing to a run does,
  // and only because the projection can't know the rate a run was played at.
  it("browses entirely off stored data, with getScore the only osu! call", () => {
    const osuImport = /import \{([^}]*)\} from "#\/lib\/osu";/.exec(pickerSource);
    expect(osuImport?.[1].trim()).toBe("getScore");
    expect(pickerSource).toContain('searchPlayers(trimmedQuery, { fallbackToOsu: false })');
    expect(pickerSource).toContain('fetchLiveMapsPlayersSnapshot("GLOBAL", "farmed", beatmapId');
    // The nav and the By Player box reach any osu! account, so they keep the
    // API as a last resort; the picker cannot use a player it holds no data on.
    expect(searchSource).toContain("if (options.fallbackToOsu === false) return [];");
    expect(searchSource).toContain("const stored = await fetchLiveUserSearch(trimmed, limit);");
  });
});
