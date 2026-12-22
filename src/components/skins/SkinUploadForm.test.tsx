// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@lingui/react";
import { useState } from "react";
import { getI18n } from "../../lib/i18n";
import type { ReplaySkinImportResult } from "../../lib/replay-skin-import";
import type { SkinPreviewChartSnippet } from "../../lib/skin-preview-patterns";
import { SkinUploadForm, type SkinUploadFormProps, type SkinUploadPage } from "./SkinUploadForm";

vi.mock("./SkinCard", () => ({ SkinCard: ({ skin }: { skin: { name: string } }) => <div data-testid="card">{skin.name}</div> }));

const column = (tap: string | null) => ({ tap, lnHead: null, lnBody: null });
const imported = {
  summary: { keymodes: [4, 7], name: "Skin" },
  settings: { keymodeProfiles: { 4: { assets: { columns: [column("x")] } }, 7: { assets: { columns: [column(null)] } } } },
} as unknown as ReplaySkinImportResult;
const snippet = (beatmapId: number) => ({ beatmapId, keys: 4, label: `chart ${beatmapId}`, notes: [] }) as unknown as SkinPreviewChartSnippet;
const preview = { blob: new Blob(), width: 1, height: 1, url: "blob:x", accent: "#fff" };

function show(overrides: Partial<SkinUploadFormProps> = {}) {
  const props = {
    imported, file: null, uploading: false, previews: new Map([[4, preview], [7, preview]]), previewBusy: false,
    backdrop: "flat", pickBackdrop: vi.fn(), backdropScope: "all", setBackdropScope: vi.fn(),
    backdropPool: { candidates: [], drawing: false, shuffle: vi.fn(), drop: vi.fn(), prefetch: vi.fn() },
    patternPool: { candidates: [snippet(1), snippet(2)], keys: 4, drawing: false, shuffle: vi.fn(async () => [snippet(9)]), ensure: vi.fn() },
    pattern: snippet(1), pickPattern: vi.fn(), assetGroups: null, resolveAssetUrl: vi.fn(),
    selectedKeymode: 4, setSelectedKeymode: vi.fn(), hiddenKeymodes: new Set<number>(), toggleHiddenKeymode: vi.fn(), hideKeymodes: vi.fn(),
    coverKeymode: 4, setCoverKeymode: vi.fn(), name: "Skin", setName: vi.fn(), author: "", setAuthor: vi.fn(), description: "", setDescription: vi.fn(),
    resolution: "", setResolution: vi.fn(), visibility: "public", setVisibility: vi.fn(), client: "lazer", pickClient: vi.fn(),
    screenshots: [], addScreenshots: vi.fn(), renameScreenshot: vi.fn(), removeScreenshot: vi.fn(), coverShot: null, setCoverShot: vi.fn(),
    error: null, duplicate: null, progress: { done: 0, total: 0, label: "" }, onPublish: vi.fn(), onRepick: vi.fn(), onDismiss: vi.fn(),
    deadWeight: null, trimming: false, trimmedBytes: null, blockedRemoved: [], onTrim: vi.fn(),
    ...overrides,
  } as unknown as SkinUploadFormProps;
  function Host() {
    const [page, setPage] = useState<SkinUploadPage>("look");
    return <SkinUploadForm {...props} page={page} setPage={setPage} />;
  }
  render(<I18nProvider i18n={getI18n("en")}><Host /></I18nProvider>);
  return props;
}
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

afterEach(cleanup);

describe("SkinUploadForm", () => {
  it("walks look, details and publish, and uploads only from the last", () => {
    const props = show();
    expect(screen.queryByRole("button", { name: "Upload skin" })).toBeNull();
    press("Next");
    expect(screen.getByText("Who made it?")).toBeTruthy();
    press("Next");
    expect(screen.getByTestId("card").textContent).toBe("Skin");
    press("Upload skin");
    expect(props.onPublish).toHaveBeenCalledTimes(1);
    press("Back");
    expect(screen.getByText("Who made it?")).toBeTruthy();
  });

  it("waits for the renders before it can upload", () => {
    show({ previewBusy: true });
    press("Next");
    press("Next");
    expect((screen.getByRole("button", { name: "Upload skin" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("offers to turn off the keymodes with no note images", () => {
    const props = show();
    expect(screen.getByText(/No note images found for 7K/)).toBeTruthy();
    press("Turn off");
    expect(props.hideKeymodes).toHaveBeenCalledWith([7]);
  });

  it("keeps the last keymode on", () => {
    show({ hiddenKeymodes: new Set([7]) });
    const pill = screen.getAllByRole("button", { name: "4K" }).find((button) => button.className.includes("rounded-full"));
    expect((pill as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows the HUD switch only for a skin that has a HUD", () => {
    show();
    expect(screen.queryByRole("switch", { name: "Show your lazer HUD" })).toBeNull();
    cleanup();
    const onChange = vi.fn();
    show({ hud: { shown: true, onChange } });
    fireEvent.click(screen.getByRole("switch", { name: "Show your lazer HUD" }));
    expect(onChange).toHaveBeenCalledWith(false);
  });

  it("lets a pattern be picked from the ones on offer", () => {
    const props = show();
    press("Use the notes from chart 2");
    expect(props.pickPattern).toHaveBeenCalledWith(expect.objectContaining({ beatmapId: 2 }));
    press("Use the notes from Built-in layout");
    expect(props.pickPattern).toHaveBeenLastCalledWith(null);
  });

  it("locks the fields while uploading", () => {
    show({ uploading: true, progress: { done: 1, total: 2, label: "Uploading" } });
    expect(screen.getByText("50%")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    expect((document.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(true);
  });
});
