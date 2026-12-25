import { afterEach, describe, expect, it, vi } from "vitest";

import { hashiReleases, parseHashiNotes } from "./hashi-changelog";

const DAY = "2026-12-14";
const lines = (body: string) => parseHashiNotes(body, DAY).map(({ kind, text }) => [kind, text]);

describe("parseHashiNotes", () => {
  it("reads each list under its heading", () => {
    expect(lines("### New\r\n- Added a thing\r\n\r\n### Changed\r\n- A thing moves\r\n\r\n### Fixed\r\n- A thing not opening\r\n")).toEqual([
      ["new", "Added a thing"],
      ["change", "A thing moves"],
      ["fix", "A thing not opening"],
    ]);
  });

  it("leaves out the download instructions", () => {
    expect(lines("See the assets below to download and install this version.")).toEqual([]);
    expect(lines("The first release.\n\nIt sends plays.\n\n## Download\n\n**Windows:** `Setup.exe`")).toEqual([
      ["new", "The first release."],
      ["new", "It sends plays."],
    ]);
  });

  it("keeps the words of the markdown and none of its markup", () => {
    expect(lines("- Added **bold** and `code`, see [the docs](https://example.com)\n- ![shot](https://example.com/a.png)")).toEqual([
      ["new", "Added bold and code, see the docs"],
    ]);
  });

  it("joins a line wrapped in the source", () => {
    expect(lines("- Added a thing\n  that wraps\n- Another")).toEqual([["new", "Added a thing that wraps"], ["new", "Another"]]);
  });
});

describe("hashiReleases", () => {
  const release = (tag_name: string, published_at: string, body = "- Added a thing", extra = {}) => ({ tag_name, published_at, body, ...extra });

  it("lists published releases newest first, on the site's day", () => {
    const list = hashiReleases([
      release("v1.2.0", "2026-12-04T18:00:00Z"),
      // 01:00 UTC is still the evening before on the site clock.
      release("v1.2.8", "2026-12-20T01:00:45Z"),
    ]);
    expect(list.map(({ version, date }) => [version, date])).toEqual([["1.2.8", "2026-12-19"], ["1.2.0", "2026-12-04"]]);
    expect(list[0].updates).toEqual([{ date: "2026-12-19", text: "Added a thing", kind: "new" }]);
  });

  it("skips drafts, pre-releases, releases without notes and anything malformed", () => {
    expect(hashiReleases([
      release("v2.0.0", "2026-12-04T18:00:00Z", undefined, { draft: true }),
      release("v2.0.1", "2026-12-04T18:00:00Z", undefined, { prerelease: true }),
      release("v2.0.2", "2026-12-04T18:00:00Z", ""),
      release("nightly", "2026-12-04T18:00:00Z"),
      release("v2.0.3", "soon"),
      { tag_name: "v2.0.4", published_at: null, body: null },
    ])).toEqual([]);
  });
});

describe("readHashiReleases", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  async function load(...answers: (unknown[] | Error)[]) {
    vi.resetModules();
    vi.useFakeTimers({ now: Date.parse("2026-12-25T00:00:00Z") });
    const fetch = vi.fn(async () => {
      const answer = answers.length > 1 ? answers.shift()! : answers[0];
      if (answer instanceof Error) throw answer;
      return new Response(JSON.stringify(answer));
    });
    vi.stubGlobal("fetch", fetch);
    return { read: (await import("./hashi-changelog-source")).readHashiReleases, fetch };
  }
  const one = [{ tag_name: "v1.0.0", published_at: "2026-11-27T12:00:00Z", body: "- Added a thing" }];

  it("asks GitHub once for everyone until the answer is ten minutes old", async () => {
    const { read, fetch } = await load(one);
    const [a, b] = await Promise.all([read(), read()]);
    expect(a).toEqual(b);
    expect(a?.[0].version).toBe("1.0.0");
    vi.advanceTimersByTime(9 * 60_000);
    await read();
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2 * 60_000);
    await read();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("keeps the last good list when GitHub fails, and answers null before there is one", async () => {
    const { read, fetch } = await load(new Error("down"), one, new Error("down"));
    expect(await read()).toBeNull();
    expect(await read()).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(61_000);
    const good = await read();
    expect(good).toHaveLength(1);
    vi.advanceTimersByTime(11 * 60_000);
    expect(await read()).toEqual(good);
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});
