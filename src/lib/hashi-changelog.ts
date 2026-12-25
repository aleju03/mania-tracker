import type { ChangelogUpdate } from "../data/changelog";
import { siteDay } from "./changelog";

/*
 * Hashi's changelog, read from the notes of its GitHub releases, so publishing a release updates it with no
 * site deploy. The notes are a markdown list under "### New", "### Changed" and "### Fixed"; everything is shown as
 * plain text, so nothing written in a release can put markup on the site.
 */

export interface HashiRelease {
  /** Without the v, e.g. "1.3.2". */
  version: string;
  /** Day it was published on the site clock, as YYYY-MM-DD. */
  date: string;
  updates: ChangelogUpdate[];
}

/** The parts of a GitHub release this reads. */
export interface GithubRelease {
  tag_name?: unknown;
  published_at?: unknown;
  body?: unknown;
  draft?: unknown;
  prerelease?: unknown;
}

/** Pictures for lines whose release notes have none, by version and how the line starts. */
const PICTURES: Record<string, { line: string; image: NonNullable<ChangelogUpdate["image"]> }[]> = {
  "1.0.0": [
    { line: "Added overlay mode", image: { src: "/images/hashi/overlay.webp", alt: "Hashi's overlay", width: 524, height: 190 } },
  ],
  "0.1.5": [
    { line: "Play analysis", image: { src: "/images/changelog/2026-11-01-hashi-analysis.webp", alt: "Hashi's analysis of a play, with each key's timing and the long note releases", width: 660, height: 448 } },
    { line: "A skin editor", image: { src: "/images/changelog/2026-11-01-hashi-skin-editor.webp", alt: "Hashi's skin editor on the long notes tab", width: 660, height: 431 } },
  ],
};

type Kind = NonNullable<ChangelogUpdate["kind"]>;

function headingKind(heading: string): Kind {
  if (/^fix/i.test(heading)) return "fix";
  if (/^(chang|improv)/i.test(heading)) return "change";
  return "new";
}

/** Markdown down to its words: links keep their text, pictures and comments go. */
function plainText(markdown: string): string {
  return markdown
    .replace(/<!--.*?-->/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|__|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** A release's notes as changelog lines, without the download instructions some of them end with. */
export function parseHashiNotes(body: string, date: string): ChangelogUpdate[] {
  const updates: ChangelogUpdate[] = [];
  let kind: Kind = "new";
  let joins = false;
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      joins = false;
      continue;
    }
    const heading = /^#{1,6}\s+(.+)$/.exec(line)?.[1];
    if (heading) {
      if (/^download/i.test(heading)) break;
      kind = headingKind(heading);
      joins = false;
      continue;
    }
    if (/^see the assets below/i.test(line)) continue;
    const bullet = /^[-*+]\s+(.+)$/.exec(line)?.[1];
    const text = plainText(bullet ?? line);
    if (!text) continue;
    const last = updates[updates.length - 1];
    // A line wrapped in the source belongs to the one above it.
    if (!bullet && joins && last) last.text = `${last.text} ${text}`;
    else updates.push({ date, text, kind });
    joins = true;
  }
  return updates;
}

/** GitHub's release list as the changelog shows it, newest first. Releases with no notes are left out. */
export function hashiReleases(releases: readonly GithubRelease[]): HashiRelease[] {
  const result: (HashiRelease & { at: number })[] = [];
  for (const release of releases) {
    if (release.draft || release.prerelease) continue;
    if (typeof release.tag_name !== "string" || typeof release.published_at !== "string") continue;
    const at = Date.parse(release.published_at);
    const version = release.tag_name.replace(/^v/, "");
    if (!Number.isFinite(at) || !/^\d+\.\d+/.test(version)) continue;
    const date = siteDay(at);
    const updates = parseHashiNotes(typeof release.body === "string" ? release.body : "", date);
    if (updates.length === 0) continue;
    for (const picture of PICTURES[version] ?? []) {
      const update = updates.find((entry) => entry.text.startsWith(picture.line));
      if (update) update.image = picture.image;
    }
    result.push({ version, date, updates, at });
  }
  return result.sort((a, b) => b.at - a.at).map(({ at: _at, ...release }) => release);
}
