// @vitest-environment node
/* Deleting from the public bucket is the one destructive thing a takedown
   does, so what matters is what it refuses: anything outside theme-assets/,
   and any run that is not the live site. The bucket here is always a fake. */
import { describe, expect, it, vi } from "vitest";

import { removeThemeAssets, themeAssetKey } from "./theme-asset-removal";

const asset = (letter: string) => `https://cdn.mania-tracker.com/theme-assets/${letter.repeat(64)}.webp`;

function fakeBucket(errors: { Key?: string; Message?: string }[] = []) {
  const send = vi.fn(async (_command: unknown) => ({ Errors: errors }));
  return { bucket: { client: { send }, name: "mania-hub-public" }, send };
}

const deletedKeys = (send: ReturnType<typeof fakeBucket>["send"]) =>
  send.mock.calls.flatMap(([command]) => (command as { input: { Delete: { Objects: { Key: string }[] } } }).input.Delete.Objects.map((object) => object.Key));

describe("removeThemeAssets", () => {
  it("deletes each theme image once and purges its link", async () => {
    const { bucket, send } = fakeBucket();
    const purge = vi.fn(async () => undefined);
    const result = await removeThemeAssets([asset("a"), asset("b"), asset("a")], { live: true, bucket, purge });
    expect(result).toEqual({ status: "removed", files: 2 });
    expect(deletedKeys(send)).toEqual([`theme-assets/${"a".repeat(64)}.webp`, `theme-assets/${"b".repeat(64)}.webp`]);
    expect(purge).toHaveBeenCalledWith([asset("a"), asset("b")]);
  });

  it("never touches a link that is not a theme image", async () => {
    const { bucket, send } = fakeBucket();
    const others = [
      `https://cdn.mania-tracker.com/bbcode/${"a".repeat(64)}.webp`,
      `https://cdn.mania-tracker.com/theme-assets/../bbcode/${"a".repeat(64)}.webp`,
      `https://cdn.mania-tracker.com/theme-assets/${"a".repeat(64)}.webp?x=1`,
      `https://example.com/theme-assets/${"a".repeat(64)}.webp`,
      null,
      42,
    ];
    expect(others.map(themeAssetKey)).toEqual(others.map(() => null));
    expect(await removeThemeAssets(others, { live: true, bucket })).toEqual({ status: "removed", files: 0 });
    expect(send).not.toHaveBeenCalled();
  });

  it("deletes nothing outside the live site or without a bucket", async () => {
    const { bucket, send } = fakeBucket();
    expect(await removeThemeAssets([asset("a")], { live: false, bucket })).toEqual({ status: "skipped", reason: "not_live" });
    expect(await removeThemeAssets([asset("a")], { live: true, bucket: null })).toEqual({ status: "skipped", reason: "not_configured" });
    expect(send).not.toHaveBeenCalled();
  });

  it("reports a failed delete and does not purge", async () => {
    const purge = vi.fn(async () => undefined);
    const refused = fakeBucket([{ Key: "theme-assets/x.webp", Message: "AccessDenied" }]);
    expect(await removeThemeAssets([asset("a")], { live: true, bucket: refused.bucket, purge })).toEqual({ status: "failed", error: "theme-assets/x.webp: AccessDenied" });
    const down = { client: { send: vi.fn(async () => { throw new Error("socket hang up"); }) }, name: "mania-hub-public" };
    expect(await removeThemeAssets([asset("a")], { live: true, bucket: down, purge })).toEqual({ status: "failed", error: "socket hang up" });
    expect(purge).not.toHaveBeenCalled();
  });

  it("counts the delete as done when only the purge fails", async () => {
    const { bucket } = fakeBucket();
    const purge = vi.fn(async () => { throw new Error("cloudflare down"); });
    expect(await removeThemeAssets([asset("a")], { live: true, bucket, purge })).toEqual({ status: "removed", files: 1 });
  });
});
