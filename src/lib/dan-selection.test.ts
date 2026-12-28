import { describe, expect, it } from "vitest";
import { danLevels, danRuns, danSelectionOf, parseDanSkip } from "./dan-selection";

describe("dan selection", () => {
  it("keeps any set of levels as bounds plus the gaps between them", () => {
    expect(danSelectionOf([5, 1, 4])).toEqual({ danMin: 1, danMax: 5, danSkip: [2, 3] });
    expect(danSelectionOf([3, 4])).toEqual({ danMin: 3, danMax: 4, danSkip: [] });
    expect(danSelectionOf([])).toEqual({ danMin: null, danMax: null, danSkip: [] });
    expect(danLevels(danSelectionOf([1, 4, 5]))).toEqual([1, 4, 5]);
  });

  it("joins neighbours into runs", () => {
    expect(danRuns([1, 4, 5, 6, 9])).toEqual([[1, 1], [4, 6], [9, 9]]);
  });

  it("reads only whole levels between the bounds from a URL", () => {
    expect(parseDanSkip("3,2,2,9,1,x,2.5", 1, 5)).toEqual([2, 3]);
    // A single skipped level comes back from the router as a number.
    expect(parseDanSkip(2, 1, 5)).toEqual([2]);
    expect(parseDanSkip("2", null, 5)).toEqual([]);
  });
});
