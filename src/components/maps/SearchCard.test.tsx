// @vitest-environment jsdom
import { I18nProvider } from "@lingui/react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { getI18n } from "../../lib/i18n";
import type { LiveMapSearchEntry } from "../../lib/live-backend";
import { SearchCard } from "./SearchCard";

afterEach(cleanup);

const ENTRY = {
  beatmapId: 1, beatmapsetId: 10, title: "Title", artist: "Artist", creator: "Mapper", version: "Another", status: "ranked",
  keyCount: 4, stars: 5, starsHt: 4, starsDt: 7, bpm: 180, length: 100, playCount: 1, lnCount: 0,
  primaryPattern: "stream", patterns: { stream: 1 }, covers: null,
  dan: { label: "10", family: "dan", rawDan: 10 }, msd: { Overall: 22.5, Stream: 22 },
} as LiveMapSearchEntry;

function msdOn(entry: LiveMapSearchEntry, rate: "ht" | "dt" | ""): string | null {
  const { container } = render(<I18nProvider i18n={getI18n("en")}><SearchCard entry={entry} rate={rate} /></I18nProvider>);
  return container.querySelector('[title="MSD"]')?.textContent ?? null;
}

describe("SearchCard MSD", () => {
  it("shows the rating at the chosen speed", () => {
    const entry = { ...ENTRY, atRate: { dan: { family: "dan", rawDan: 13 }, msd: { Overall: 31.8 } } };
    expect(msdOn(entry, "dt")).toBe("31.8");
    cleanup();
    expect(msdOn(entry, "ht")).toBe("31.8");
  });

  it("shows the 1.0x rating without a speed mod", () => {
    expect(msdOn(ENTRY, "")).toBe("22.5");
  });

  it("shows none for a chart not rated at that speed", () => {
    expect(msdOn({ ...ENTRY, atRate: { dan: null, msd: null } }, "dt")).toBeNull();
  });
});
