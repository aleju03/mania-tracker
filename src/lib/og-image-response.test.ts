import { createElement as h } from "react";
import sharp, { type OverlayOptions } from "sharp";
import { describe, expect, it } from "vitest";

import { renderOgLayer, renderOgPng } from "./og-image-response";

describe("renderOgLayer", () => {
  it("lands on a picture as the PNG of the same drawing does, see-through parts too", async () => {
    const drawing = h("div", { style: { display: "flex", width: "40px", height: "20px" } },
      h("div", { style: { width: "20px", height: "20px", background: "rgba(255,102,170,0.4)" } }),
      h("div", { style: { width: "12px", height: "12px", borderRadius: "6px", background: "#fff" } }));
    const options = { width: 40, height: 20, scale: 2 };
    const over = (layer: OverlayOptions) =>
      sharp({ create: { width: 80, height: 40, channels: 3, background: "#204060" } }).composite([{ ...layer, left: 0, top: 0 }]).removeAlpha().raw().toBuffer();
    const [png, raw] = await Promise.all([
      renderOgPng(drawing, options).then((input) => over({ input })),
      renderOgLayer(drawing, options).then(over),
    ]);
    expect(raw.length).toBe(png.length);
    // Rounding only: a wrongly read alpha is off by dozens.
    expect(Math.max(...raw.map((value, index) => Math.abs(value - png[index]!)))).toBeLessThanOrEqual(2);
  });
});
