import { describe, expect, it } from "vitest";
import type { LiveMapSearchEntry } from "../../lib/live-backend";
import { chartFamily, patternMix, stripKeymodePrefix, subPatternTags } from "./SearchCard";

describe("stripKeymodePrefix", () => {
  it("drops a leading keymode, bracketed or not", () => {
    expect(stripKeymodePrefix("[4K] Easy")).toBe("Easy");
    expect(stripKeymodePrefix("7K Another")).toBe("Another");
    expect(stripKeymodePrefix("[10K] - Final")).toBe("Final");
    expect(stripKeymodePrefix("(4k) Hard")).toBe("Hard");
  });

  it("leaves names where the keymode is not a prefix, or is the whole name", () => {
    expect(stripKeymodePrefix("Dain's 7K Light")).toBe("Dain's 7K Light");
    expect(stripKeymodePrefix("4Keys Insane")).toBe("4Keys Insane");
    expect(stripKeymodePrefix("[4K]")).toBe("[4K]");
  });
});

function entryOf(over: Partial<LiveMapSearchEntry>): LiveMapSearchEntry {
  return { keyCount: 7, primaryPattern: "handstream", patterns: { handstream: 1, stream: 0.4 }, lnShare: 0, dan: null, msd: null, ...over } as LiveMapSearchEntry;
}

describe("6K-8K pattern names", () => {
  // Prism slots: Jumpstream = Chordstream, Handstream = Bracket, Chordjack = Jack, Speed = Delay.
  const msd = { Jumpstream: 30.5, Handstream: 25.3, Chordjack: 23.9, Speed: 30.7, Technical: 33.4 };

  it("builds a 7K mix from Prism's skillsets, never the 4K families", () => {
    const mix = patternMix(entryOf({ msd }));
    expect(mix.map((m) => m.pattern)).toEqual(["tech", "delay", "chordstream", "bracket", "jack"]);
    expect(mix.some((m) => ["handstream", "jumpstream", "stamina", "chordjack"].includes(m.pattern))).toBe(false);
  });

  it("leads an LN-filed 7K chart with LN, tied with its strongest skillset", () => {
    const mix = patternMix(entryOf({ msd, primaryPattern: "ln", lnShare: 0.36 }));
    expect(mix[0]).toMatchObject({ pattern: "ln", share: mix[1].share });
    expect(chartFamily(entryOf({ msd, dan: { label: "11", family: "ln", rawDan: 11 } }))).toBe("ln");
  });

  it("names a 7K rice chart by its strongest Prism skillset and drops 4K family tags", () => {
    const entry = entryOf({ msd, patternTags: ["chordjack", "handstream", "bracket", "jack"] });
    expect(chartFamily(entry)).toBe("tech");
    expect(subPatternTags([entry], ["tech"], Infinity)).toEqual(["bracket", "jack"]);
  });

  it("names nothing on a 7K chart with no Prism values and a 4K-only primary", () => {
    expect(chartFamily(entryOf({}))).toBe("");
    expect(chartFamily(entryOf({ primaryPattern: "jack" }))).toBe("jack");
  });

  it("keeps the 4K mix on 4K", () => {
    const mix = patternMix(entryOf({ keyCount: 4, msd }));
    expect(mix.map((m) => m.pattern)).toEqual(["handstream"]);
    expect(chartFamily(entryOf({ keyCount: 4 }))).toBe("handstream");
  });
});
