// @vitest-environment jsdom
import { I18nProvider } from "@lingui/react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getI18n } from "../../lib/i18n";
import { OwnRemovePlayButton } from "./OwnRemovePlayButton";

const { remove } = vi.hoisted(() => ({ remove: vi.fn() }));
vi.mock("../../lib/my-data", () => ({ removeMyTrackedScores: remove }));
vi.mock("../player/ScoreRows", () => ({ FALLBACK_COVER_URL: "/none.jpg" }));
vi.mock("../../lib/ui-sounds", () => ({ startHoldToConfirmSound: () => () => {}, playHoldConfirmedSound: () => {} }));

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.resetAllMocks(); });

const show = (importId: string, onRemoved = vi.fn()) => {
  render(<I18nProvider i18n={getI18n("en")}><OwnRemovePlayButton importId={importId} title="Map [Hard]" hidden={false} onRemoved={onRemoved} /></I18nProvider>);
  return onRemoved;
};
const open = () => fireEvent.click(screen.getByRole("button", { name: "Remove" }));
const holdFor = (ms: number) => act(async () => {
  const button = screen.getByRole("button", { name: "Hold to delete" });
  fireEvent.pointerDown(button);
  await vi.advanceTimersByTimeAsync(ms);
  fireEvent.pointerUp(button);
  await vi.advanceTimersByTimeAsync(3000);
});

it("removes nothing on clicks or a short hold", async () => {
  show("import-0001");
  open();
  expect(screen.getByRole("dialog", { name: "Remove this play?" })).toBeTruthy();
  expect(screen.getByText("Map [Hard]")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Hold to delete" }));
  fireEvent.doubleClick(screen.getByRole("button", { name: "Hold to delete" }));
  await holdFor(900);
  expect(remove).not.toHaveBeenCalled();
});

it("removes the one play after the full hold, and a reopened card still says so", async () => {
  remove.mockResolvedValue({ ok: true, removed: 1 });
  const onRemoved = show("import-0002");
  open();
  await holdFor(1300);
  expect(remove).toHaveBeenCalledTimes(1);
  expect(remove).toHaveBeenCalledWith({ data: { scoreIdentities: ["companella:import-0002"] } });
  expect(onRemoved).toHaveBeenCalledWith("import-0002");
  expect(screen.queryByRole("dialog")).toBeNull();
  cleanup();
  show("import-0002");
  expect((screen.getByRole("button", { name: "Removed" }) as HTMLButtonElement).disabled).toBe(true);
});

it("says a removal failed and keeps the sheet open", async () => {
  remove.mockResolvedValue({ ok: false, removed: 0 });
  const onRemoved = show("import-0003");
  open();
  await holdFor(1300);
  expect(screen.getByText(/Couldn't remove this play/)).toBeTruthy();
  expect(onRemoved).not.toHaveBeenCalled();
});

it("closes only the sheet on Escape", () => {
  const cardEscape = vi.fn();
  document.addEventListener("keydown", cardEscape);
  show("import-0004");
  open();
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(cardEscape).not.toHaveBeenCalled();
  document.removeEventListener("keydown", cardEscape);
});
