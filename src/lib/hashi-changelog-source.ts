import { hashiReleases, type GithubRelease, type HashiRelease } from "./hashi-changelog";
import { MANIA_BRIDGE_REPO } from "./mania-bridge";

/*
 * Hashi's published releases from GitHub's API. Server only. Unauthenticated, which GitHub allows 60 times an hour,
 * so one answer is kept for ten minutes and shared by everyone. When GitHub fails the last good list stays in use, and
 * a failed read is retried after a minute.
 */

const CACHE_MS = 10 * 60_000;
const RETRY_MS = 60_000;
const PER_PAGE = 100;
const MAX_PAGES = 5;

let nextCheck = 0;
let lastGood: HashiRelease[] | null = null;
let reading: Promise<HashiRelease[] | null> | null = null;

async function readPages(): Promise<GithubRelease[]> {
  const releases: GithubRelease[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const response = await fetch(`https://api.github.com/repos/${MANIA_BRIDGE_REPO}/releases?per_page=${PER_PAGE}&page=${page}`, {
      headers: { accept: "application/vnd.github+json", "user-agent": "hashi-changelog" },
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    const list: unknown = await response.json();
    if (!Array.isArray(list)) throw new Error("GitHub sent no release list");
    releases.push(...(list as GithubRelease[]));
    if (list.length < PER_PAGE) break;
  }
  return releases;
}

export function readHashiReleases(): Promise<HashiRelease[] | null> {
  if (reading) return reading;
  if (Date.now() < nextCheck) return Promise.resolve(lastGood);
  reading = readPages()
    .then((releases) => {
      lastGood = hashiReleases(releases);
      nextCheck = Date.now() + CACHE_MS;
      return lastGood;
    })
    .catch(() => {
      nextCheck = Date.now() + RETRY_MS;
      return lastGood;
    })
    .finally(() => {
      reading = null;
    });
  return reading;
}
