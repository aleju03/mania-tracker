// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { I18nProvider } from "@lingui/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { region, viewer, tracked, check, connection } = vi.hoisted(() => ({
  region: { value: { lavaFirst: false, crypto: true, cryptoFirst: false } },
  viewer: { value: null as { id: number; username: string } | null },
  tracked: [] as string[],
  check: vi.fn(),
  connection: vi.fn(),
}));

// the checkout's own server functions: where the visitor is, the one asked on opening
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const call = Object.assign(async () => region.value, { handler: () => call, validator: () => call, inputValidator: () => call });
    return call;
  },
}));
vi.mock("@tanstack/react-start/server", () => ({ getRequest: () => null }));
vi.mock("../../lib/supporter-look-settings", async (original) => ({
  ...(await original<typeof import("../../lib/supporter-look-settings")>()),
  readCryptoOptions: async () => ({ networks: ["tron"] }),
  checkWalletTransfer: check,
  readPatreonConnection: connection,
}));
vi.mock("../../lib/auth-context", () => ({ useAuth: () => ({ viewer: viewer.value, isAdmin: false }) }));
vi.mock("../../lib/analytics", () => ({ track: (event: string) => tracked.push(event) }));
vi.mock("./SupportShowcase", () => ({ useShowcaseViewer: () => ({ avatar: "/a.png", name: "Player" }) }));

import { getI18n } from "../../lib/i18n";
import { SupportPayBar, SupportPayCard, SupportPayWindow, useSupportPay } from "./SupportPay";

const WALLET_KEY = "mania-wallet-transfer";
const transfer = (expiresAt = Date.now() + 60 * 60_000) => JSON.stringify({ id: 7, network: "tron", address: "TWallet", amount: "4.0042", expiresAt });

function Page() {
  const pay = useSupportPay();
  const card = useRef<HTMLDivElement>(null);
  return (
    <I18nProvider i18n={getI18n("en")}>
      <SupportPayCard pay={pay} cardRef={card} />
      <SupportPayBar pay={pay} cardRef={card} />
      <SupportPayWindow pay={pay} />
    </I18nProvider>
  );
}

/** Opens /support at a URL and waits until the visitor's country has answered. */
async function visit(url = "/support") {
  window.history.replaceState(null, "", url);
  render(<Page />);
  await screen.findByRole("button", { name: /^Continue with / });
}
const dialog = () => screen.queryByRole("dialog");
const picked = (name: RegExp | string, scope: ParentNode = document.querySelector("#checkout")!) =>
  [...scope.querySelectorAll('[role="radio"]')].find((radio) => (typeof name === "string" ? radio.textContent === name : name.test(radio.textContent ?? "")))?.getAttribute("aria-checked");
const close = () => fireEvent.click(screen.getByRole("button", { name: "Close" }));

beforeEach(() => {
  region.value = { lavaFirst: false, crypto: true, cryptoFirst: false };
  viewer.value = { id: 4242, username: "Player" };
  tracked.length = 0;
  check.mockReset().mockResolvedValue({ paid: false });
  connection.mockReset().mockResolvedValue({ connected: true });
  window.localStorage.clear();
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private readonly tell: (entries: { isIntersecting: boolean }[]) => void) {}
    observe() { this.tell([{ isIntersecting: true }]); }
    disconnect() {}
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("coming back to pay", () => {
  it("stays closed on an ordinary visit, on Monthly and Ko-fi", async () => {
    await visit();
    expect(dialog()).toBeNull();
    expect(picked("Monthly")).toBe("true");
    expect(screen.getByRole("button", { name: "Continue with Ko-fi" })).toBeTruthy();
  });

  it.each([
    ["/support#checkout", "Ko-fi", "Monthly"],
    ["/support?patreon=signin", "Patreon", "Monthly"],
    ["/support?patreon=connected", "Patreon", "Monthly"],
    ["/support?lava=signin", "lava.top", "Monthly"],
    ["/support?crypto=signin", "Crypto", "One-time"],
  ])("%s opens the window on %s, %s", async (url, method, plan) => {
    await visit(url);
    expect(dialog()).toBeTruthy();
    expect(screen.getByRole("button", { name: `Continue with ${method}`, hidden: true })).toBeTruthy();
    expect(picked(plan)).toBe("true");
    expect(tracked).toEqual([]);
  });

  it("says why Patreon could not be connected", async () => {
    await visit("/support?patreon=failed");
    expect(await screen.findByText("Couldn't connect Patreon. Try again.")).toBeTruthy();
  });

  it.each([
    ["Patreon", "/support?patreon=signin"],
    ["lava.top", "/support?lava=signin"],
  ])("sends a signed-out buyer on %s to a sign-in that returns to it", async (method, back) => {
    viewer.value = null;
    await visit();
    fireEvent.click([...document.querySelectorAll("#checkout [role=radio]")].find((radio) => radio.textContent?.startsWith(method))!);
    fireEvent.click(screen.getByRole("button", { name: `Continue with ${method}` }));
    expect((await screen.findByRole("link", { name: "Log in with osu!" })).getAttribute("href")).toBe(`/api/auth/osu?next=${encodeURIComponent(back)}`);
  });

  it("sends a signed-out crypto buyer to a sign-in that returns to crypto", async () => {
    viewer.value = null;
    region.value = { lavaFirst: false, crypto: true, cryptoFirst: true };
    await visit();
    fireEvent.click(screen.getByRole("button", { name: "Continue with Crypto" }));
    expect((await screen.findByRole("link", { name: "Log in with osu!" })).getAttribute("href")).toBe(`/api/auth/osu?next=${encodeURIComponent("/support?crypto=signin")}`);
  });
});

describe("the payment window", () => {
  it("keeps Ko-fi's form and a typed email when it is closed and opened again", async () => {
    await visit();
    fireEvent.click(screen.getByRole("button", { name: "Continue with Ko-fi" }));
    const frame = await waitFor(() => {
      const found = document.querySelector("iframe");
      expect(found).toBeTruthy();
      return found;
    });
    const email = screen.getByPlaceholderText<HTMLInputElement>("Email");
    fireEvent.change(email, { target: { value: "a@example.com" } });
    close();
    expect(dialog()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Continue with Ko-fi" }));
    expect(document.querySelector("iframe")).toBe(frame);
    expect(screen.getByPlaceholderText<HTMLInputElement>("Email").value).toBe("a@example.com");
  });

  it("starts on crypto and One-time where crypto comes first, and follows the visitor's own pick", async () => {
    region.value = { lavaFirst: false, crypto: true, cryptoFirst: true };
    await visit();
    expect(picked("One-time")).toBe("true");
    expect(screen.getByRole("button", { name: "Continue with Crypto" })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Monthly" }));
    expect(picked("Monthly")).toBe("true");
    expect(screen.queryByRole("button", { name: "Continue with Crypto" })).toBeNull();
  });

  it("tracks the plan, the method and opening", async () => {
    await visit();
    fireEvent.click(screen.getByRole("radio", { name: "One-time" }));
    fireEvent.click([...document.querySelectorAll("#checkout [role=radio]")].find((radio) => radio.textContent?.startsWith("Crypto"))!);
    fireEvent.click(screen.getByRole("button", { name: "Continue with Crypto" }));
    expect(tracked).toEqual(["support_plan_once", "support_method_crypto", "support_open"]);
  });
});

describe("a crypto transfer still waiting", () => {
  it("is asked about with the window closed, and ends in the thank-you", async () => {
    window.localStorage.setItem(WALLET_KEY, transfer());
    const welcome = vi.fn();
    window.addEventListener("mania-hub:supporter-welcome", welcome);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await visit();
    expect(dialog()).toBeNull();
    expect(screen.getByRole("button", { name: "Continue with Crypto" })).toBeTruthy();
    await waitFor(() => expect(document.body.textContent).toContain("4.0042 USDT"));
    await act(() => vi.advanceTimersByTimeAsync(20_500));
    expect(check).toHaveBeenCalledWith({ data: { id: 7 } });
    check.mockResolvedValue({ paid: true });
    await act(() => vi.advanceTimersByTimeAsync(20_500));
    expect(welcome).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(WALLET_KEY)).toBeNull();
    window.removeEventListener("mania-hub:supporter-welcome", welcome);
  });

  it("keeps being asked about after the window is closed", async () => {
    window.localStorage.setItem(WALLET_KEY, transfer());
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await visit("/support?crypto=signin");
    await waitFor(() => expect(document.body.textContent).toContain("4.0042 USDT"));
    close();
    await act(() => vi.advanceTimersByTimeAsync(41_000));
    expect(check.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("does not take over once it has run out, or when Patreon sent the visitor back", async () => {
    window.localStorage.setItem(WALLET_KEY, transfer(Date.now() - 1));
    await visit();
    expect(screen.getByRole("button", { name: "Continue with Ko-fi" })).toBeTruthy();
    cleanup();
    window.localStorage.setItem(WALLET_KEY, transfer());
    await visit("/support?patreon=connected");
    expect(screen.getByRole("button", { name: "Continue with Patreon", hidden: true })).toBeTruthy();
  });
});
