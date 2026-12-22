// @vitest-environment jsdom
import { I18nProvider } from "@lingui/react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { getI18n } from "../../lib/i18n";
import { ChartLabelForm, type ChartLabelContext } from "./ChartLabelReport";
import type { ChartLabelReport, ChartLabelReportDraft } from "../../lib/chart-label-reports";

const submit = vi.hoisted(() => vi.fn());
vi.mock("../../lib/chart-label-reports", () => ({
  submitChartLabelReport: submit,
  getMyChartLabelReport: vi.fn(),
  withdrawChartLabelReport: vi.fn(),
}));
vi.mock("../../lib/auth-context", () => ({ useAuth: () => ({ viewer: { id: 1 } }) }));

const CONTEXT: ChartLabelContext = {
  beatmapId: 10, rate: 1, keyCount: 4, unrated: false, filedTile: "lntechnical",
  dan: { label: "12+", family: "ln", rawDan: 12.2 }, otherDan: null,
};

beforeEach(() => {
  submit.mockResolvedValue({ ok: false, reason: "failed" });
});
afterEach(() => {
  cleanup();
  submit.mockReset();
});

const show = (existing: ChartLabelReport | null = null) =>
  render(
    <I18nProvider i18n={getI18n("en")}>
      <ChartLabelForm context={CONTEXT} existing={existing} onSaved={() => {}} onWithdrawn={() => {}} onCancel={() => {}} />
    </I18nProvider>,
  );
const click = (name: string, index = 0) => fireEvent.click(screen.getAllByRole("button", { name })[index]);
async function sent(button = "Send"): Promise<ChartLabelReportDraft> {
  click(button);
  await waitFor(() => expect(submit).toHaveBeenCalled());
  return submit.mock.calls[0][0].data;
}

it("sends a hybrid with a level on each ladder", async () => {
  show();
  expect(screen.getByText("Level")).toBeTruthy();
  click("Hybrid");
  expect(screen.getByText("Rice level")).toBeTruthy();
  click("Stamina");
  click("Technical");
  click("Alpha");
  click("Alpha--");
  // The rice ladder has a 12 only as Beta, so the bare number is the LN one.
  click("12");
  expect(await sent()).toMatchObject({
    suggestedHybrid: true,
    suggestedTile: "stamina", suggestedLevel: 11, suggestedTier: "--", suggestedFamily: "dan",
    // The filed level starts on its filed tier.
    suggestedLnTile: "lntechnical", suggestedLnLevel: 12, suggestedLnTier: "+",
  });
});

it("keeps one side at a time without Hybrid", async () => {
  show();
  click("Technical");
  click("12");
  click("Stamina");
  // The level moves to the rice ladder with the pick, as Beta.
  expect(await sent()).toMatchObject({
    suggestedHybrid: false, suggestedTile: "stamina", suggestedLevel: 12, suggestedFamily: "dan", suggestedLnTile: null, suggestedLnLevel: null,
  });
});

it("reopens a saved hybrid as it was sent, and drops the other half when it is turned off", async () => {
  show({
    id: "a", beatmapId: 10, rate: 1, updatedAt: 1, rateable: null, rateableReasons: [], note: null,
    suggestedHybrid: true, suggestedTile: "stamina", suggestedLevel: 11, suggestedTier: "--", suggestedFamily: "dan",
    suggestedLnTile: "lntechnical", suggestedLnLevel: 12, suggestedLnTier: "+",
  });
  expect(screen.getByRole("button", { name: "Alpha--" }).getAttribute("aria-pressed")).toBe("true");
  click("Hybrid");
  expect(await sent("Update")).toMatchObject({
    suggestedHybrid: false, suggestedTile: "lntechnical", suggestedLevel: 12, suggestedTier: "+", suggestedFamily: "ln", suggestedLnTile: null,
  });
});
