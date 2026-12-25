import { createServerFn } from "@tanstack/react-start";

import type { HashiRelease } from "./hashi-changelog";
import { readHashiReleases } from "./hashi-changelog-source";

/** Hashi's releases for the changelog, or null when GitHub could not be read and nothing is cached. */
export const fetchHashiChangelog = createServerFn({ method: "GET" })
  .handler((): Promise<HashiRelease[] | null> => readHashiReleases());
