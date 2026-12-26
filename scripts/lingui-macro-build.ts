import { availableParallelism } from "node:os";
import { Worker } from "node:worker_threads";
import type { Plugin } from "vite";
import { LINGUI_MACRO_IMPORT } from "./lingui-macro-babel";

interface Compiled {
  code: string;
  map: string;
}

interface Reply extends Partial<Compiled> {
  key: number;
  error?: string;
}

/* The Lingui macro for `vite build` and the dev server. Babel is the slowest
   thing on Vite's main thread, so it runs on worker threads here, and the
   client and server share each file's result: the macro's output only depends
   on the source. Vitest uses linguiMacroBabel instead. */
export function linguiMacroBuild(): Plugin {
  // By file, holding the source it was compiled from: the dev server compiles
  // a file again on every edit and only the newest result is worth keeping.
  const compiled = new Map<string, { code: string; result: Promise<Compiled> }>();
  const waiting = new Map<number, { resolve: (result: Compiled) => void; reject: (error: Error) => void }>();
  let workers: Worker[] = [];
  let root = process.cwd();
  let serving = false;
  let sent = 0;

  function startWorkers() {
    const count = Math.max(1, Math.min(4, availableParallelism() - 1));
    workers = Array.from({ length: count }, () => {
      const worker = new Worker(new URL("./lingui-macro-worker.mjs", import.meta.url), { workerData: { root } });
      worker.on("message", ({ key, code, map, error }: Reply) => {
        const job = waiting.get(key);
        waiting.delete(key);
        if (code === undefined || map === undefined) job?.reject(new Error(error ?? "the Lingui macro returned nothing"));
        else job?.resolve({ code, map });
      });
      // A worker that dies would otherwise leave its files waiting forever.
      worker.on("error", (error) => {
        for (const job of waiting.values()) job.reject(error instanceof Error ? error : new Error(String(error)));
        waiting.clear();
      });
      // The dev server has no end to stop them at.
      if (serving) worker.unref();
      return worker;
    });
  }

  function compile(code: string, id: string): Promise<Compiled> {
    const known = compiled.get(id);
    if (known?.code === code) return known.result;
    if (!workers.length) startWorkers();
    const key = sent++;
    const result = new Promise<Compiled>((resolve, reject) => {
      waiting.set(key, { resolve, reject });
      workers[key % workers.length].postMessage({ key, code, id });
    });
    compiled.set(id, { code, result });
    return result;
  }

  return {
    name: "lingui-macro-build",
    enforce: "pre",
    sharedDuringBuild: true,
    configResolved(config) {
      root = config.root;
      serving = config.command === "serve";
    },
    transform: {
      filter: { id: { include: /\.[tj]sx?(?:$|\?)/, exclude: /\/node_modules\// }, code: LINGUI_MACRO_IMPORT },
      handler: (code, id) => compile(code, id),
    },
    buildApp: {
      order: "post",
      async handler() {
        compiled.clear();
        await Promise.all(workers.splice(0).map((worker) => worker.terminate()));
      },
    },
  };
}
