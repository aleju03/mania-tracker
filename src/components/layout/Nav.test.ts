import { describe, expect, it } from "vitest";
import { freshMapsSearch } from "./Nav";

describe("maps navigation search", () => {
  it("starts with only the selected country instead of inheriting the current route's filters", () => {
    expect(freshMapsSearch("GLOBAL")).toEqual({ country: "GLOBAL" });
  });
});
