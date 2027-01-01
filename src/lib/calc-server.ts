import { loadCalc } from "#dan/calc/runtime";

/** Loads the chart calculators in the site's own server, whose bundle has no
 * calc.wasm beside it to read: the module travels inside the bundle. */
export function loadServerCalc(): Promise<void> {
  return loadCalc(async () => {
    const { default: url } = await import("../../backend/native/wasm/calc.wasm?url&inline");
    return new Uint8Array(Buffer.from(url.slice(url.indexOf(",") + 1), "base64"));
  });
}
