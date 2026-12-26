import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";

type Handler = (this: unknown, code: string, id: string, ...rest: unknown[]) => unknown;

interface Splitter {
  reference?: Handler;
}

interface SourceMap extends Record<string, unknown> {
  sourcesContent?: unknown;
}

interface Stored {
  key: string;
  code: string | null;
  map?: SourceMap | null;
  ownSource?: boolean;
}

const KINDS = {
  "tanstack-router:code-splitter:compile-reference-file": "reference",
  "tanstack-router:code-splitter:compile-virtual-file": "virtual",
  "tanstack-router:code-splitter:compile-shared-file": "shared",
} as const;

type Kind = (typeof KINDS)[keyof typeof KINDS];

const sha = (...parts: string[]) => createHash("sha256").update(parts.join("\0")).digest("hex");

/* Keeps what TanStack Router's code splitter made of each route file, on disk.
   The splitter parses a route file with Babel four times, and the route files
   hold whole pages (3.4 MB of source), so it was about half of the client
   build and half of the server build, and a fifth of the dev server's first
   page. Its output depends only on the file's source, its path and the
   installed packages, so an unchanged file reads its result back instead.

   The cache folder is ROUTE_SPLITTER_CACHE_DIR, or node_modules/.cache. One
   entry per module: an edit replaces it. A build drops the entries it did not
   use; the dev server's are in a folder of their own. */
export function routeSplitterCache(): Plugin {
  const used = new Set<string>();
  // The splitter remembers what the reference compile found for a file and
  // reuses it for that file's split modules. A file whose reference result
  // came from disk has nothing remembered, so the reference compile runs once
  // more before the first split module that is not on disk.
  const compiledHere = new Set<string>();
  let dir = "";
  let salt = "";
  let hits = 0;
  let misses = 0;

  // Stored without the source map's copy of the source, which is the code the
  // splitter was given; it is put back on the way out.
  function read(name: string, key: string, code: string): { code: string; map?: SourceMap | null } | null | undefined {
    try {
      const stored = JSON.parse(readFileSync(join(dir, `${name}.json`), "utf8")) as Stored;
      if (stored.key !== key) return undefined;
      if (stored.code === null) return null;
      if (stored.ownSource && stored.map) stored.map.sourcesContent = [code];
      return { code: stored.code, map: stored.map };
    } catch {
      return undefined;
    }
  }

  function write(name: string, key: string, code: string, result: unknown) {
    try {
      // Babel's result also carries its mappings decoded, behind getters,
      // six times the size of everything else.
      const { code: output, map } = (result ?? {}) as { code?: unknown; map?: SourceMap | null };
      let stored: Stored = { key, code: null };
      if (typeof output === "string") {
        const content = map?.sourcesContent;
        const ownSource = !!map && Array.isArray(content) && content.length === 1 && content[0] === code;
        stored = { key, code: output, map: map && ownSource ? { ...map, sourcesContent: undefined } : (map ?? null), ownSource };
      } else if (result !== null && result !== undefined) {
        return;
      }
      const file = join(dir, `${name}.json`);
      writeFileSync(`${file}.tmp`, JSON.stringify(stored));
      renameSync(`${file}.tmp`, file);
    } catch {
      // nothing fails over its cache
    }
  }

  function cached(kind: Kind, original: Handler, splitter: Splitter): Handler {
    return async function (this: unknown, code, id, ...rest) {
      const environment = (this as { environment?: { name?: string } }).environment?.name ?? "";
      const name = sha(environment, kind, id);
      const key = sha(salt, code);
      used.add(name);
      const stored = read(name, key, code);
      if (stored !== undefined) {
        hits++;
        return stored;
      }
      misses++;
      const base = `${environment}\0${id.split("?")[0]}`;
      if (kind !== "reference" && !compiledHere.has(base) && splitter.reference) {
        await splitter.reference.call(this, code, id.split("?")[0]);
      }
      compiledHere.add(base);
      const result = await original.call(this, code, id, ...rest);
      write(name, key, code, result);
      return result;
    };
  }

  return {
    name: "route-splitter-cache",
    sharedDuringBuild: true,
    configResolved(config) {
      const root = process.env.ROUTE_SPLITTER_CACHE_DIR || join(config.root, "node_modules/.cache/route-splitter");
      dir = join(root, config.command === "build" ? "build" : "dev");
      mkdirSync(dir, { recursive: true });
      // Every package version and the build config: either can change what the
      // splitter writes.
      const hash = createHash("sha256");
      for (const file of ["package-lock.json", "vite.config.ts", "scripts/route-splitter-cache.ts"]) {
        hash.update(readFileSync(join(config.root, file)));
      }
      salt = hash.digest("hex");

      // Start adds the splitter twice, once for the client and once for the
      // server, each with its own options.
      let splitter: Splitter = {};
      for (const plugin of config.plugins) {
        const kind = KINDS[plugin.name as keyof typeof KINDS];
        const hook = plugin.transform as { handler?: Handler } | Handler | undefined;
        if (!kind || !hook) continue;
        const original = typeof hook === "function" ? hook : hook.handler;
        if (!original) continue;
        if (kind === "reference") splitter = { reference: original };
        const wrapped = cached(kind, original, splitter);
        if (typeof hook === "function") (plugin as { transform: unknown }).transform = wrapped;
        else hook.handler = wrapped;
      }
    },
    buildApp: {
      order: "post",
      async handler() {
        if (!hits && !misses) {
          console.warn("route-splitter-cache: the code splitter never ran through the cache");
          return;
        }
        for (const file of readdirSync(dir)) {
          if (!used.has(file.replace(/\.json(?:\.tmp)?$/, ""))) rmSync(join(dir, file), { force: true });
        }
        console.log(`route-splitter-cache: ${hits} from disk, ${misses} compiled`);
      },
    },
  };
}
