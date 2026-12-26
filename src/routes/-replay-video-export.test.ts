import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Source-level guards for the boundaries the local exporter is defined by.
// The rendering itself needs WebGL and WebCodecs, so it is verified in a real
// browser; what can be asserted here is that the ordinary export path has no
// way to reach the backend.

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

const routeSource = read("./replay.tsx");
const pageSource = read("../components/replay/ReplayPage.tsx");
const viewerSource = read("../components/replay/ReplayViewer.tsx");
const managerSource = read("../lib/replay-export/manager.ts");
const runnerSource = read("../lib/replay-export/runners/local.ts");
const snapshotSource = read("../lib/replay-export/snapshot.ts");

const exportModules = [managerSource, runnerSource, snapshotSource];

describe("backend isolation", () => {
  it("leaves no replay-video job endpoint in the export flow", () => {
    for (const source of [routeSource, pageSource, viewerSource, ...exportModules]) {
      expect(source).not.toContain("/api/replay-video-job");
      expect(source).not.toContain("server-render");
      expect(source).not.toContain("upload-video");
    }
  });
});

describe("export startup", () => {
  it("opens the save dialog before anything awaited", () => {
    const handler = viewerSource.slice(
      viewerSource.indexOf("const startReplayVideoExport"),
      viewerSource.indexOf("useEffect(() => {\n    // Development-only automation hook."),
    );
    // No await before the picker: the click's transient activation has to
    // still be live when it opens.
    expect(handler).not.toContain("await ");
    expect(handler).toContain("requestExportFileHandle(spec.filename");
  });

  it("keeps the manager out of the server bundle and the encoder out of the shell", () => {
    expect(managerSource).toContain("The replay export manager is browser-only.");
    // The runner, and with it mediabunny and its WASM, loads on demand.
    expect(managerSource).toContain('await import("./runners/local")');
    expect(managerSource).not.toMatch(/^import .*from "mediabunny"/m);
  });
});

describe("privacy", () => {
  it("never uploads the replay, the video, or the assets", () => {
    for (const source of exportModules) {
      expect(source).not.toMatch(/method:\s*"POST"/);
      expect(source).not.toContain("FormData");
    }
  });
});
