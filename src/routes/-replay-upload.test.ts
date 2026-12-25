import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("replay upload mode", () => {
  it("deletes an upload only after the backend authorized its owner", () => {
    const uploadServerSource = fs.readFileSync(path.resolve(__dirname, "../lib/replay-upload-server.ts"), "utf8");
    const uploadsSource = fs.readFileSync(path.resolve(__dirname, "../lib/uploaded-replays.ts"), "utf8");

    // The row is written before the response, because the viewer asks whether
    // it may delete the upload as soon as that response lands.
    expect(uploadServerSource).toContain("? recordUploadedReplayOwner({");
    const postHandler = uploadServerSource.slice(uploadServerSource.indexOf("export async function handleReplayUploadPost"));
    expect(postHandler.indexOf("recordUploadedReplayOwner({")).toBeLessThan(postHandler.indexOf("ownerUserId: uploaderId,"));

    // Ownership is the backend's call, and the file only goes after the row it
    // was authorized against. The server fn hands the delete to
    // removeUploadedReplay, shared with the admin takedown.
    const deleteServerSource = fs.readFileSync(path.resolve(__dirname, "../lib/uploaded-replay-delete-server.ts"), "utf8");
    expect(uploadsSource).toContain("return removeUploadedReplay(data.id, { userId: auth.viewer?.id ?? null, asAdmin });");
    const deleteHandler = deleteServerSource.slice(
      deleteServerSource.indexOf("export async function removeUploadedReplay("),
      deleteServerSource.indexOf("export async function removeUploadedReplayObjectsFirst("),
    );
    expect(deleteHandler.indexOf("deleteUploadedReplayIndexRow")).toBeGreaterThan(-1);
    expect(deleteHandler.indexOf("deleteUploadedReplayIndexRow"))
      .toBeLessThan(deleteHandler.indexOf("deleteUploadedReplayObjects"));
    expect(deleteHandler).toContain("if (!authorized.ok) return { ok: false, error: authorized.error };");
    // A signed-out visitor has no shelf, and only an admin sees everyone's.
    expect(uploadsSource).toContain("const allOwners = data.allOwners && auth.canUseAdminFeatures;");
  });
});
