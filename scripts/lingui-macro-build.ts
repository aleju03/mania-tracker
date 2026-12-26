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

/* The Lingui macro for `vite build`. Babel is the slowest thing left on the
   build's main thread, so it runs on worker threads here, and the client and
   server builds share each file's result: the macro's output only depends on
   the source. The dev server and vitest use linguiMacroBabel instead. */
export function linguiMacroBuild(): Plugin {
  const compiled = new Map<string, Promise<Compiled>>();
  const waiting = new Map<number, { resolve: (result: Compiled) => void; reject: (error: Error) => void }>();
  let workers: Worker[] = [];
  let root = process.cwd();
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
      return worker;
    });
  }

  function compile(code: string, id: string): Promise<Compiled> {
    const cacheKey = `${id}\0${code}`;
    let result = compiled.get(cacheKey);
    if (!result) {
      if (!workers.length) startWorkers();
      const key = sent++;
      result = new Promise((resolve, reject) => {
        waiting.set(key, { resolve, reject });
        workers[key % workers.length].postMessage({ key, code, id });
      });
      compiled.set(cacheKey, result);
    }
    return result;
  }

  return {
    name: "lingui-macro-build",
    apply: "build",
    enforce: "pre",
    sharedDuringBuild: true,
    configResolved(config) {
      root = config.root;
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
