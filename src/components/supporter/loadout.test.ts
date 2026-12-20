import { describe, expect, it } from "vitest";
import { FRAME_CATEGORIES, FRAME_GROUPS, frameMatches, NAME_STYLE_GROUPS, searchMatches, withSlot, type Loadout } from "./loadout";

describe("withSlot", () => {
  it("starts another theme with no dim or blur, and keeps them on the same theme", () => {
    const loadout = { theme: "galaxy", themeOptions: { rows: true, dim: 0.5, blur: 0.2 } } as unknown as Loadout;
    expect(withSlot(loadout, "theme", "aurora").themeOptions).toEqual({ rows: true });
    expect(withSlot(loadout, "theme", "galaxy").themeOptions).toEqual({ rows: true, dim: 0.5, blur: 0.2 });
    expect(withSlot(loadout, "frame", null).themeOptions).toEqual({ rows: true, dim: 0.5, blur: 0.2 });
  });
});

describe("frame categories", () => {
  it("put every frame group in exactly one category", () => {
    expect(FRAME_CATEGORIES.flatMap((category) => category.groups).sort()).toEqual(FRAME_GROUPS.map((group) => group.key).sort());
  });
});

describe("frameMatches", () => {
  const entry = (id: string) => FRAME_GROUPS.flatMap((group) => group.entries).find((e) => ("id" in e ? e.id : e.set) === id)!;

  it("finds a frame by its shown name, without case or accents", () => {
    expect(frameMatches(entry("clockwork"), "relojeria", { label: "Relojería" })).toBe(true);
    expect(frameMatches(entry("clockwork"), "sakura", { label: "Relojería" })).toBe(false);
  });

  it("finds it by its English words, a set's variants, its maker and its category", () => {
    expect(frameMatches(entry("blue-screen"), "blue scr", { label: "蓝屏" })).toBe(true);
    expect(frameMatches(entry("7k-orbit"), "stellium", { label: "7K orbit" })).toBe(true);
    expect(frameMatches(entry("neon-ears"), "cats", { label: "Neon ears", category: "Cats" })).toBe(true);
    expect(frameMatches({ ...entry("crown"), by: "Somebody" } as never, "somebody", { label: "Crown" })).toBe(true);
  });

  it("needs every word, and takes an empty search as everything", () => {
    expect(frameMatches(entry("flames-blue"), "blue flames", { label: "Blue flames" })).toBe(true);
    expect(frameMatches(entry("flames-blue"), "red flames", { label: "Blue flames" })).toBe(false);
    expect(frameMatches(entry("flames-blue"), "  ", { label: "Blue flames" })).toBe(true);
  });
});

describe("searchMatches", () => {
  it("compares words without case, accents or hyphens", () => {
    expect(searchMatches("COLOR solido", ["Color sólido"])).toBe(true);
    expect(searchMatches("long note", ["long-note"])).toBe(true);
    expect(searchMatches("rusty gold", ["Rusty", "rusty", "Effects"])).toBe(false);
  });

  it("reaches name styles in every group by their ids", () => {
    const found = NAME_STYLE_GROUPS.flatMap((group) => group.styles).filter((id) => searchMatches("gold", [id]));
    expect(found).toEqual(["molten-gold", "gold"]);
  });
});
