import { readFileSync } from "node:fs";

export const LINGUI_MACRO_IMPORT = /["']@lingui\/(?:core|react)\/macro["']/;

// Babel options for plugin-react. Naming a Babel plugin for every file sends
// the whole app through Babel, the generated catalogs included, once per
// environment; that was most of the build. Only the files that import a Lingui
// macro need it, and esbuild compiles the JSX and TypeScript either way.
export function linguiMacroBabel(id: string): { plugins?: string[] } {
  return usesLinguiMacro(id) ? { plugins: ["@lingui/babel-plugin-lingui-macro"] } : {};
}

function usesLinguiMacro(id: string): boolean {
  try {
    return LINGUI_MACRO_IMPORT.test(readFileSync(id.split("?")[0], "utf8"));
  } catch {
    // A virtual module: let the macro look at it.
    return true;
  }
}
