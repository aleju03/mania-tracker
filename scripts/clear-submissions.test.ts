import { describe, expect, it } from "vitest";

// @ts-expect-error plain .mjs script without types
import { checkDraft, countNotes, parseCounts } from "./clear-submissions.mjs";

const draft = { accuracy: 96, client: "stable", mods: ["MR"], counts: parseCounts("5657,2890,545,84,6,130"), omitCounts: false };
const map = { objects: 9312, holds: 80 };

describe("clear submissions command", () => {
  it("counts a file's notes and holds", () => {
    expect(countNotes("[General]\n\n[HitObjects]\n64,192,100,1,0,0:0:0:0:\n192,192,200,128,0,300:0:0:0:0:\n")).toEqual({ objects: 2, holds: 1 });
  });

  it("refuses counts that are not six whole numbers", () => {
    expect(() => parseCounts("1,2,3")).toThrow();
    expect(() => parseCounts("1,2,3,4,5,x")).toThrow();
  });

  it("notes a shown accuracy the counts fall just under", () => {
    const rounded = checkDraft(draft, map);
    expect(rounded.problems).toEqual([]);
    expect(rounded.warnings).toHaveLength(1);
    expect(checkDraft({ ...draft, omitCounts: true }, map)).toEqual({ problems: [], warnings: [] });
  });

  it("refuses another version of the map and an accuracy the counts do not give", () => {
    expect(checkDraft(draft, { objects: 6683, holds: 34 }).problems).toHaveLength(1);
    expect(checkDraft({ ...draft, accuracy: 96.4 }, map).problems).toHaveLength(1);
  });

  it("counts a hold twice on lazer", () => {
    const counts = parseCounts("12,0,0,0,0,0");
    expect(checkDraft({ ...draft, accuracy: 100, client: "lazer", mods: [], counts }, { objects: 10, holds: 2 }).problems).toEqual([]);
    expect(checkDraft({ ...draft, accuracy: 100, mods: [], counts }, { objects: 10, holds: 2 }).problems).toHaveLength(1);
  });
});
