// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { BanhammerReportCase, BanhammerReportPlay } from "../../../lib/banhammer";

const mocks = vi.hoisted(() => ({ getScore: vi.fn(), fetchImport: vi.fn(), toast: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({ Link: ({ children }: { children: ReactNode }) => <a href="/x">{children}</a> }));
vi.mock("../../../lib/osu", () => ({ getScore: mocks.getScore }));
vi.mock("../../../lib/live-backend", () => ({ fetchLivePlayerSharedImportDirect: mocks.fetchImport }));
vi.mock("../../../lib/companella-scores", () => ({ companellaRowToOsuScore: (row: unknown) => row }));
vi.mock("../AdminToasts", () => ({ showAdminToast: mocks.toast }));
vi.mock("./CaseView", () => ({ ACTION: "", STEP: "" }));
vi.mock("../../player/ScorePlayDetailModal", () => ({
  ScorePlayDetailModal: ({ score }: { score: { id: number } }) => <div role="dialog">score {score.id}</div>,
}));

import { ReportView } from "./ReportCases";

const play = (playKey: string, title: string, extra: Partial<BanhammerReportPlay> = {}): BanhammerReportPlay => ({
  playKey, title, keyCount: 4, beatmapId: 5, beatmapsetId: 6, version: "Hard", rating: 10, accuracy: 0.95,
  replay: false, reports: 1, gone: false, ...extra,
});
const entry: BanhammerReportCase = {
  userId: 7, username: "player", avatarUrl: null, countryCode: null, active: true, hasImports: true,
  reporters: 1, cheating: 1, notTheirs: 0, notes: [], reportedAt: "2026-12-01T00:00:00.000Z",
  plays: [play("osu:11", "Stable play", { watchId: 99 }), play("import:abcdefghijklmnop", "Imported play")],
};

let host: HTMLDivElement;
let root: Root;
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(
    <ReportView entry={entry} position={1} total={1} busy={false} onStep={() => {}} onList={() => {}} onDecide={() => {}} />,
  ));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const click = async (title: string) => {
  const row = [...host.querySelectorAll("button")].find((button) => button.textContent?.includes(title));
  await act(async () => { row!.click(); });
};
const dialog = () => host.querySelector("[role=dialog]")?.textContent;

describe("a reported play", () => {
  it("opens its score card on the page", async () => {
    mocks.getScore.mockResolvedValue({ id: 99, user_id: 7 });
    await click("Stable play");
    expect(mocks.getScore).toHaveBeenCalledWith({ data: { scoreId: 99, mode: "mania" } });
    expect(dialog()).toBe("score 99");
    expect(host.querySelector('a[href^="/maps"]')).toBeNull();
  });

  it("opens an import by its import id", async () => {
    mocks.fetchImport.mockResolvedValue({ id: 3 });
    await click("Imported play");
    expect(mocks.fetchImport).toHaveBeenCalledWith(7, "abcdefghijklmnop");
    expect(dialog()).toBe("score 3");
  });

  it("never opens another player's score", async () => {
    mocks.getScore.mockResolvedValue({ id: 99, user_id: 8 });
    await click("Stable play");
    expect(dialog()).toBeUndefined();
    expect(mocks.toast).toHaveBeenCalledWith("This score is no longer available.", "error");
  });
});
