// Server-only: deletes a taken-down theme's image files from the public bucket
// and drops them out of Cloudflare's edge cache.
//
// A takedown used to leave the files where they were: the theme was hidden and
// its images could not be saved into a theme again, but each one stayed at its
// cdn.mania-tracker.com link for anyone who had it. The backend lists a
// taken-down theme's images (features/custom-themes.ts,
// listTakenDownThemeImages); this module holds the bucket, so it does the
// deleting.
//
// The files are content addressed, so another theme using the very same image
// loses it too. Only theme-assets/ is ever touched: every other prefix of the
// bucket is permanent by design (public-image-store.ts).

import { DeleteObjectsCommand } from "@aws-sdk/client-s3";

import { purgeCloudflareUrls } from "./cloudflare-purge";
import { getPublicBucketClient, getPublicBucketName } from "./public-image-store";

const THEME_ASSET_URL = /^https:\/\/cdn\.mania-tracker\.com\/(theme-assets\/[a-f0-9]{64}\.webp)$/;
/* S3's limit on one DeleteObjects call. */
const MAX_KEYS_PER_CALL = 1000;

export type ThemeAssetRemoval =
  | { status: "removed"; files: number }
  | { status: "failed"; error: string }
  /* not_live: a dev server shares the live site's bucket, and its database
     copy names files the live site still serves, so only production deletes. */
  | { status: "skipped"; reason: "not_live" | "not_configured" };

export interface ThemeAssetRemovalSeams {
  live?: boolean;
  bucket?: { client: { send: (command: DeleteObjectsCommand) => Promise<{ Errors?: { Key?: string; Code?: string; Message?: string }[] }> }; name: string } | null;
  purge?: (urls: string[]) => Promise<unknown>;
}

/* The bucket key of a theme image link, null for anything else. */
export function themeAssetKey(url: unknown): string | null {
  return typeof url === "string" ? THEME_ASSET_URL.exec(url)?.[1] ?? null : null;
}

function publicBucket(): ThemeAssetRemovalSeams["bucket"] {
  const client = getPublicBucketClient();
  const name = getPublicBucketName();
  return client && name ? { client, name } : null;
}

/* Deletes the files behind these theme image links. Links that are not theme
   images are left alone. Deleting a file that is already gone succeeds, so a
   failed run can simply be repeated. */
export async function removeThemeAssets(urls: unknown[], seams: ThemeAssetRemovalSeams = {}): Promise<ThemeAssetRemoval> {
  const files = new Map<string, string>();
  for (const url of urls) {
    const key = themeAssetKey(url);
    if (key) files.set(key, url as string);
  }
  if (files.size === 0) return { status: "removed", files: 0 };
  if (!(seams.live ?? process.env.NODE_ENV === "production")) return { status: "skipped", reason: "not_live" };
  const bucket = seams.bucket === undefined ? publicBucket() : seams.bucket;
  if (!bucket) return { status: "skipped", reason: "not_configured" };

  const keys = [...files.keys()];
  try {
    for (let index = 0; index < keys.length; index += MAX_KEYS_PER_CALL) {
      const response = await bucket.client.send(new DeleteObjectsCommand({
        Bucket: bucket.name,
        Delete: { Objects: keys.slice(index, index + MAX_KEYS_PER_CALL).map((Key) => ({ Key })), Quiet: true },
      }));
      const first = response.Errors?.[0];
      if (first) return { status: "failed", error: `${first.Key ?? "a file"}: ${first.Message ?? first.Code ?? "unknown error"}` };
    }
  } catch (cause) {
    return { status: "failed", error: cause instanceof Error ? cause.message : String(cause) };
  }
  // Best effort, like every purge: the files are gone either way, and an edge
  // that still holds a copy lets go of it when its own cache entry runs out.
  await (seams.purge ?? purgeCloudflareUrls)([...files.values()]).catch(() => undefined);
  return { status: "removed", files: keys.length };
}
