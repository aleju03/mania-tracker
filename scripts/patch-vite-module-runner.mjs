#!/usr/bin/env node
// Fix `getRequest is not a function` on the first dev request after an edit.
//
// Vite's SSR module runner hands out a module's half-filled exports when it is
// already on the import chain that led to the request, since waiting for it
// would deadlock. But that chain is kept for as long as the module lives, so a
// dynamic import() made after everything on it finished loading still counts
// them all as loading. TanStack Start imports the app's server functions like
// that, per request, from a module @tanstack/react-start/server re-exports: when
// an edit makes that module load again, the second file importing it is taken
// for a cycle and gets it empty.
//
// Patched, a finished module no longer counts as part of the chain. Real cycles
// behave as before. Dev only: builds don't use the module runner.
//
// Still needed in Vite 8.4.6. Anchor-based and idempotent; if an anchor is gone
// this warns, and scripts/dev/vite-module-runner.test.mjs says whether the bug is.

import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";

const marker = "/* mania-hub: finished modules leave the callstack */";

const EDITS = [
  [
    "callstack = [..._callstack, moduleId], request = async (dep, metadata) => {",
    `callstack = [..._callstack, moduleId], ${marker} frame = { done: !1 }, frames = [..._callstack.frames ?? [], frame], request = async (dep, metadata) => {`,
  ],
  [
    "return depMod.importers.add(moduleId), mod.imports.add(depMod.id), this.cachedRequest(dep, depMod, callstack, metadata);",
    `let loading = callstack.filter((_, index) => !frames[index].done);
			loading.frames = frames.filter((entry) => !entry.done);
			return depMod.importers.add(moduleId), frame.done || mod.imports.add(depMod.id), this.cachedRequest(dep, depMod, loading, metadata);`,
  ],
  [
    "await this.evaluator.runInlinedModule(context, code, mod), exports;",
    "await this.evaluator.runInlinedModule(context, code, mod), frame.done = !0, exports;",
  ],
];

async function main() {
  let file;
  try {
    file = createRequire(import.meta.url).resolve("vite/module-runner");
  } catch (error) {
    if (error.code === "MODULE_NOT_FOUND") return; // Production install without dev dependencies.
    throw error;
  }
  let source = await readFile(file, "utf8");
  if (source.includes(marker)) return;
  for (const [anchor, replacement] of EDITS) {
    if (source.split(anchor).length !== 2) {
      console.warn("[patch] Vite's module runner changed; its hot-reload fix was not applied. See scripts/patch-vite-module-runner.mjs.");
      return;
    }
    source = source.replace(anchor, () => replacement);
  }
  await writeFile(file, source);
  console.log("[patch] fixed Vite's SSR hot reload");
}

await main();
