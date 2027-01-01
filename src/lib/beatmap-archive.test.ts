import JSZip from "jszip";
import { afterEach, describe, expect, it, vi } from "vitest";
import { extractBeatmapArchiveFile } from "./beatmap-archive";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/* Each archive source is paced (one request per 2.5s), and a set fetched by
   range and then whole asks the same mirror twice. Fake clocks let the wait
   pass at once; setImmediate stays real so module loads and stream reads
   still get their turn. */
async function settle<T>(work: Promise<T>): Promise<T> {
  let done = false;
  work.then(() => { done = true; }, () => { done = true; });
  while (!done) {
    await vi.advanceTimersByTimeAsync(500);
    await new Promise((resolve) => setImmediate(resolve));
  }
  return work;
}

describe("extractBeatmapArchiveFile", () => {
  it("asks osu.direct last, once, and reads every range from the presigned redirect target", async () => {
    const zip = new JSZip();
    zip.file("bg.jpg", "background bytes");
    const archive = await zip.generateAsync({ type: "nodebuffer" });
    const storage = "https://storage.osu.direct/osudirect/osz/1.osz?X-Amz-Expires=15";
    const apiCalls: string[] = [];
    const storageRanges: string[] = [];

    vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const range = new Headers(init?.headers).get("range") ?? "";
      if (url.startsWith("https://osu.direct/api/d/")) {
        apiCalls.push(range);
        return new Response(null, { status: 302, headers: { location: storage } });
      }
      if (url === storage) {
        storageRanges.push(range);
        const suffix = /^bytes=-(\d+)$/.exec(range);
        const span = /^bytes=(\d+)-(\d+)$/.exec(range);
        const start = suffix ? Math.max(0, archive.length - Number(suffix[1])) : Number(span![1]);
        const end = suffix ? archive.length - 1 : Math.min(Number(span![2]), archive.length - 1);
        const body = archive.subarray(start, end + 1);
        return new Response(new Uint8Array(body), {
          status: 206,
          headers: { "content-range": `bytes ${start}-${end}/${archive.length}`, "content-length": String(body.length) },
        });
      }
      // Two free mirrors say they do not have it, each in its own way; the others are failing.
      if (url.startsWith("https://mirror.nekoha.moe/")) return new Response("missing", { status: 404 });
      if (url.startsWith("https://mirror.hinamizawa.ai/")) {
        return new Response('{"error":"mirrors temporarily unavailable for this beatmapset, retry"}', { status: 503 });
      }
      return new Response("down", { status: 500 });
    }));

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const file = await settle(extractBeatmapArchiveFile("1", "bg.jpg"));
    expect(file.toString()).toBe("background bytes");
    expect(apiCalls).toHaveLength(1);
    expect(storageRanges.length).toBeGreaterThan(1);
  });

  it("leaves osu.direct alone while a free mirror has the set", async () => {
    vi.resetModules();
    const fresh = await import("./beatmap-archive");
    const zip = new JSZip();
    zip.file("bg.jpg", "background bytes");
    const archive = await zip.generateAsync({ type: "nodebuffer" });
    const osuDirectCalls: string[] = [];

    vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.startsWith("https://osu.direct/")) {
        osuDirectCalls.push(url);
        throw new Error("osu.direct must not be asked");
      }
      if (url.startsWith("https://mirror.lisek.cc/")) {
        return new Response(new Uint8Array(archive), { headers: { "content-length": String(archive.length) } });
      }
      return new Response("missing", { status: 404 });
    }));

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const file = await settle(fresh.extractBeatmapArchiveFile("2", "bg.jpg"));
    expect(file.toString()).toBe("background bytes");
    expect(osuDirectCalls).toEqual([]);
    // The whole-archive pass asks each mirror the range pass just missed
    // again, after its 2.5s spacing, so this runs about 7.5s for real.
  }, 20_000);

  it("leaves osu.direct alone while the mirrors are failing or resting, and asks them again once all rest", async () => {
    vi.resetModules();
    const fresh = await import("./beatmap-archive");
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
      calls.push(new URL(String(input)).host);
      return new Response("slow down", { status: 429 });
    }));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    await expect(settle(fresh.extractBeatmapArchiveFile("3", "bg.jpg"))).rejects.toThrow(/returned 429/);
    const first = calls.length;
    await expect(settle(fresh.extractBeatmapArchiveFile("4", "bg.jpg"))).rejects.toThrow(/returned 429/);
    expect(calls.length).toBeGreaterThan(first);
    expect(calls).not.toContain("osu.direct");
  });

  it("does not rest a mirror for lacking one set", async () => {
    vi.resetModules();
    const fresh = await import("./beatmap-archive");
    const zip = new JSZip();
    zip.file("bg.jpg", "background bytes");
    const archive = await zip.generateAsync({ type: "nodebuffer" });
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.startsWith("https://txy1.sayobot.cn/")) {
        return url.endsWith("/6")
          ? new Response(new Uint8Array(archive))
          : new Response("<html>error code -3</html>", { status: 503 });
      }
      return url.startsWith("https://osu.direct/") ? new Response(null, { status: 429 }) : new Response("missing", { status: 404 });
    }));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    await expect(settle(fresh.extractBeatmapArchiveFile("5", "bg.jpg"))).rejects.toThrow();
    expect((await settle(fresh.extractBeatmapArchiveFile("6", "bg.jpg"))).toString()).toBe("background bytes");
  });
});
