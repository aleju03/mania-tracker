// One thread of the pool in lingui-macro-build.ts: compiles the Lingui macros
// in a file and leaves its JSX and TypeScript for Vite.
import { transformAsync } from "@babel/core";
import { parentPort, workerData } from "node:worker_threads";

parentPort.on("message", async ({ key, code, id }) => {
  try {
    const file = id.split("?")[0];
    const parserPlugins = [];
    if (!file.endsWith(".ts")) parserPlugins.push("jsx");
    if (/\.tsx?$/.test(file)) parserPlugins.push("typescript");
    const result = await transformAsync(code, {
      babelrc: false,
      configFile: false,
      root: workerData.root,
      filename: id,
      sourceFileName: file,
      parserOpts: { sourceType: "module", allowAwaitOutsideFunction: true, plugins: parserPlugins },
      generatorOpts: { importAttributesKeyword: "with", decoratorsBeforeExport: true },
      plugins: ["@lingui/babel-plugin-lingui-macro"],
      sourceMaps: true,
    });
    parentPort.postMessage({ key, code: result.code, map: JSON.stringify(result.map) });
  } catch (error) {
    parentPort.postMessage({ key, error: error instanceof Error ? error.message : String(error) });
  }
});
