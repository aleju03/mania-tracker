import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ extract: vi.fn(), stored: vi.fn(), put: vi.fn() }));
vi.mock("#/lib/beatmap-archive", () => ({ extractBeatmapArchiveFile: mocks.extract }));
vi.mock("#/lib/r2-cache", () => ({
  isR2ReplayCacheConfigured: () => true, getCachedBeatmapAssetUrl: mocks.stored, putBeatmapAssetAndGetUrl: mocks.put,
}));

import { Route } from "./background";

const get = (query: string): Promise<Response> => {
  const handlers = (Route.options as unknown as { server: { handlers: { GET: (input: { request: Request }) => Promise<Response> } } }).server.handlers;
  return handlers.GET({ request: new Request(`https://site.test/api/background?beatmapsetId=1&filename=bg.png${query}`) });
};
const stored = { storageKey: "k", sizeBytes: 5, mimeType: "image/png", signedUrl: "https://storage.test/bg" };

describe("/api/background", () => {
  beforeEach(() => {
    mocks.extract.mockReset().mockResolvedValue(Buffer.from("mirror"));
    mocks.stored.mockReset().mockResolvedValue(stored);
    mocks.put.mockReset().mockResolvedValue(stored);
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("sends the stored copy's bytes to an inline request, without asking a mirror", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bytes")));
    const response = await get("&inline=1");
    expect([response.status, response.headers.get("content-type"), await response.text()]).toEqual([200, "image/png", "bytes"]);
    expect(mocks.extract).not.toHaveBeenCalled();
  });

  it("redirects any other request to the stored copy", async () => {
    const response = await get("");
    expect([response.status, response.headers.get("location")]).toEqual([302, stored.signedUrl]);
    expect(mocks.extract).not.toHaveBeenCalled();
  });

  it("asks the mirrors when nothing is stored, and stores what an inline request got", async () => {
    mocks.stored.mockResolvedValue(null);
    mocks.put.mockRejectedValue(new Error("storage is down"));
    const response = await get("&inline=1");
    expect([response.status, await response.text()]).toEqual([200, "mirror"]);
    expect(mocks.put).toHaveBeenCalledTimes(1);
  });

  it("falls back to the mirrors when the stored copy cannot be read", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("gone", { status: 404 })));
    const response = await get("&inline=1");
    expect([response.status, await response.text()]).toEqual([200, "mirror"]);
  });
});
