import { describe, expect, it } from "vitest";
import { Route } from "./changelog";
import { UPDATES } from "../../data/changelog";

type Entry = { key: string; date: string };

async function read(): Promise<Entry[]> {
  const handler = (Route.options as unknown as { server: { handlers: { GET: (ctx: { request: Request }) => Response } } }).server.handlers.GET;
  return (await handler({ request: new Request("https://mania-tracker.com/api/changelog") }).json()).entries;
}

describe("/api/changelog", () => {
  it("leaves quiet lines out without changing the other lines' keys", async () => {
    const shown = await read();
    const window = UPDATES.slice(0, 30);
    expect(shown).toHaveLength(window.filter((update) => !update.quiet).length);

    // the same lines with no quiet flag: every key the feed sees must match
    const quiet = new Set(window.filter((update) => update.quiet));
    const original = UPDATES.splice(0, UPDATES.length, ...UPDATES.map((update) => ({ ...update, quiet: undefined })));
    try {
      const all = await read();
      expect(shown).toEqual(all.filter((_, i) => !quiet.has(window[i])));
    } finally {
      UPDATES.splice(0, UPDATES.length, ...original);
    }
  });
});
