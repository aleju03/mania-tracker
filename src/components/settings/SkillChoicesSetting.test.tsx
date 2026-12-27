// @vitest-environment jsdom
import { I18nProvider } from "@lingui/react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getI18n } from "#/lib/i18n";

const getChoices = vi.fn();
const setMinimum = vi.fn();

vi.mock("../../lib/auth-context", () => ({ useAuth: () => ({ viewer: { id: 7 } }) }));
vi.mock("../../lib/skill-privacy", () => ({
  getMySkillChoices: getChoices,
  setMyDanMinimum: setMinimum,
}));

const { SkillChoicesSetting } = await import("./SkillChoicesSetting");

const dan = (keyCount: number, side: "rc" | "ln", minAccuracy: number | null = null) => ({
  keyCount, side, minAccuracy, floor: keyCount === 4 ? 0.91 : 0.9, ceiling: keyCount === 4 && side === "ln" ? 0.97 : 0.96,
});
const choices = (minimum: number | null = null) => ({ ok: true, dans: [dan(4, "rc", minimum), dan(4, "ln"), dan(7, "rc")] });
const show = (keyCounts: number[] | null = [4]) => render(<I18nProvider i18n={getI18n("en")}><SkillChoicesSetting keyCounts={keyCounts} /></I18nProvider>);
const cell = (name = "4K Regular") => screen.getByRole("slider", { name: `Minimum accuracy for ${name}` });
const cells = () => screen.getAllByRole("slider").map((slider) => slider.textContent);
const loaded = () => waitFor(() => cell());
/** Drags by a share of the cell's width, which spans the dan's whole range. */
const drag = (target: HTMLElement, ...shares: number[]) => {
  Object.defineProperty(target, "clientWidth", { value: 100, configurable: true });
  target.setPointerCapture = () => {};
  fireEvent.pointerDown(target, { button: 0, clientX: 0, pointerId: 1 });
  for (const share of shares) fireEvent.pointerMove(target, { clientX: share * 100, pointerId: 1 });
  fireEvent.pointerUp(target, { pointerId: 1 });
};
const type = (text: string, name = "4K Regular") => {
  const target = cell(name);
  drag(target);
  const input = screen.getByRole("textbox", { name: `Minimum accuracy for ${name}` });
  fireEvent.change(input, { target: { value: text } });
  return input;
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  for (const mock of [getChoices, setMinimum]) mock.mockReset();
});

describe("SkillChoicesSetting", () => {
  it("saves each dan on its own, once per drag, and the far left as the dan's own rules", async () => {
    getChoices.mockResolvedValue(choices());
    setMinimum.mockResolvedValue({ ok: true });
    show();
    await loaded();
    expect(cells()).toEqual(["91.00%", "91.00%"]);
    vi.useFakeTimers();
    drag(cell("4K LN"), 0.25, 0.5);
    drag(cell(), 0.8);
    expect(cells()).toEqual(["95.00%", "94.00%"]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(setMinimum.mock.calls.map(([call]) => call.data)).toEqual([
      { keyCount: 4, side: "ln", minAccuracy: 0.94 }, { keyCount: 4, side: "rc", minAccuracy: 0.95 },
    ]);
    drag(cell("4K LN"), -2);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(setMinimum).toHaveBeenLastCalledWith({ data: { keyCount: 4, side: "ln", minAccuracy: null } });
  });

  it("opens to type on a click, held to what the dan offers", async () => {
    getChoices.mockResolvedValue(choices(0.95));
    setMinimum.mockResolvedValue({ ok: true });
    show();
    await loaded();
    for (const [typed, value] of [["0.955", "95.50%"], ["94,25", "94.25%"], ["99", "96.00%"], ["what", "96.00%"], ["80", "91.00%"], ["95.1%", "95.10%"], ["", "91.00%"]] as const) {
      fireEvent.blur(type(typed));
      expect(cell().textContent).toBe(value);
    }
    fireEvent.keyDown(type("93"), { key: "Escape" });
    expect(cell().textContent).toBe("91.00%");
    fireEvent.keyDown(type("93"), { key: "Enter" });
    expect(cell().textContent).toBe("93.00%");
    expect(document.activeElement).toBe(cell());
  });

  it("moves with the keyboard", async () => {
    getChoices.mockResolvedValue(choices(0.95));
    setMinimum.mockResolvedValue({ ok: true });
    show();
    await loaded();
    for (const [key, value] of [["ArrowRight", "95.01%"], ["ArrowDown", "95.00%"], ["PageDown", "94.50%"], ["End", "96.00%"], ["Home", "91.00%"]] as const) {
      fireEvent.keyDown(cell(), { key });
      expect(cell().textContent).toBe(value);
    }
  });

  it("shows a keymode the player is not rated in only while it has a minimum", async () => {
    getChoices.mockResolvedValue({ ok: true, dans: [dan(4, "rc"), dan(4, "ln"), dan(6, "rc"), dan(6, "ln"), dan(7, "rc", 0.95), dan(7, "ln")] });
    show([4]);
    await loaded();
    expect(cells()).toEqual(["91.00%", "91.00%", "95.00%", "90.00%"]);
    expect(screen.queryByText("6K")).toBeNull();
  });

  it("goes back to the stored value when a save fails", async () => {
    getChoices.mockResolvedValue(choices(0.945));
    setMinimum.mockResolvedValue({ ok: false });
    show();
    await loaded();
    fireEvent.keyDown(cell(), { key: "End" });
    await screen.findByText("Could not save that. Try again in a bit.", undefined, { timeout: 2_000 });
    expect(cell().textContent).toBe("94.50%");
  });

  it("saves a change still waiting when settings closes", async () => {
    getChoices.mockResolvedValue(choices());
    setMinimum.mockResolvedValue({ ok: true });
    const view = show();
    await loaded();
    fireEvent.keyDown(cell(), { key: "PageUp" });
    view.unmount();
    expect(setMinimum).toHaveBeenCalledWith({ data: { keyCount: 4, side: "rc", minAccuracy: 0.915 } });
  });
});
