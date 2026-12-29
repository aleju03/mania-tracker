import { describe, expect, it } from "vitest";

import { parseBeatmapIdInput, parseBeatmapsetIdInput } from "./rating-disabled-charts";

describe("parseBeatmapIdInput", () => {
  it("reads a difficulty id from an id, an osu! link or a site map link", () => {
    expect(parseBeatmapIdInput(" 123456 ")).toBe(123456);
    expect(parseBeatmapIdInput("https://osu.ppy.sh/beatmapsets/99#mania/123456")).toBe(123456);
    expect(parseBeatmapIdInput("https://osu.ppy.sh/beatmaps/123456")).toBe(123456);
    expect(parseBeatmapIdInput("https://example.test/maps?map=123456")).toBe(123456);
    expect(parseBeatmapIdInput("https://example.test/maps?rate=1.1&map=123456")).toBe(123456);
  });

  it("reads nothing from a set link or a name", () => {
    expect(parseBeatmapIdInput("https://osu.ppy.sh/beatmapsets/99")).toBeNull();
    expect(parseBeatmapIdInput("some map name")).toBeNull();
  });

  it("reads a mapset id only from a link without a difficulty", () => {
    expect(parseBeatmapsetIdInput("https://osu.ppy.sh/beatmapsets/99")).toBe(99);
    expect(parseBeatmapsetIdInput("https://osu.ppy.sh/beatmapsets/99#mania/123456")).toBeNull();
    expect(parseBeatmapsetIdInput("99")).toBeNull();
  });
});
