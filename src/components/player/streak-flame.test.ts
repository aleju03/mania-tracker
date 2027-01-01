import { describe, expect, it } from "vitest";
import { bendFlamePoint, flameOutline, flamePath, flamePoints, flameSize, flameSparks } from "./streak-flame";

describe("streak flame", () => {
  it("is taller every day of the first 400", () => {
    for (let day = 1; day < 400; day++) {
      expect(flameSize(day + 1).height, `day ${day + 1}`).toBeGreaterThan(flameSize(day).height);
    }
  });

  it("grows by over a pixel a day through the first ten days", () => {
    for (let day = 1; day < 10; day++) {
      expect(flameSize(day + 1).height - flameSize(day).height, `day ${day + 1}`).toBeGreaterThan(1);
    }
  });

  it("never loses a spark", () => {
    for (let day = 1; day < 400; day++) expect(flameSparks(day + 1)).toBeGreaterThanOrEqual(flameSparks(day));
  });

  it("writes the same number of points on any day, and fits the header", () => {
    const length = flameOutline(1).length;
    for (const day of [0, 1, 2.5, 7, 30, 139, 365, 5000]) {
      expect(flameOutline(day)).toHaveLength(length);
      expect(flamePath(flamePoints(flameOutline(day), 1.3))).not.toMatch(/NaN|Infinity/);
      expect(flameSize(day).height).toBeLessThan(90);
    }
  });

  it("never settles into a loop, and never jumps", () => {
    const step = 1 / 60;
    const tip = Array.from({ length: 60 * 90 }, (_, frame) => bendFlamePoint(0, 70, 70, frame * step)[0]);
    const mean = tip.reduce((sum, x) => sum + x, 0) / tip.length;
    const spread = tip.reduce((sum, x) => sum + (x - mean) ** 2, 0);
    // How well the swing lines up with itself a while later: 1 is a perfect loop.
    for (let later = 60; later < 60 * 20; later += 6) {
      let match = 0;
      for (let i = 0; i + later < tip.length; i++) match += (tip[i] - mean) * (tip[i + later] - mean);
      expect(match / spread, `${later / 60}s later`).toBeLessThan(0.5);
    }
    for (let i = 1; i < tip.length; i++) expect(Math.abs(tip[i] - tip[i - 1])).toBeLessThan(1.5);
  });
});
