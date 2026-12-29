// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AuthContext } from "../../lib/auth-context";
import { ANONYMOUS_AUTH_STATE } from "../../lib/auth-shared";
import { AdminRefreshMapButton } from "./AdminRefreshMapButton";

const { refreshAdminMapSet } = vi.hoisted(() => ({ refreshAdminMapSet: vi.fn() }));
vi.mock("../../lib/admin-map-refresh", () => ({ refreshAdminMapSet }));

afterEach(() => { cleanup(); vi.resetAllMocks(); });

const show = (beatmapsetId: number, admin = true) => render(
  <AuthContext.Provider value={{ ...ANONYMOUS_AUTH_STATE, canUseAdminFeatures: admin }}>
    <AdminRefreshMapButton beatmapsetId={beatmapsetId} />
  </AuthContext.Provider>,
);

it("is only there for an admin, on a map with a set", () => {
  show(7, false);
  expect(screen.queryByRole("button")).toBeNull();
  cleanup();
  show(0);
  expect(screen.queryByRole("button")).toBeNull();
});

it.each([
  [{ status: "updated", changed: 1, added: 0, removed: 1 }, "Updated, reload to see it"],
  [{ status: "updated", changed: 0, added: 0, removed: 0 }, "Already up to date"],
  [{ status: "not_found", changed: 0, added: 0, removed: 0 }, "Not on osu! anymore"],
])("says what came back", async (result, label) => {
  refreshAdminMapSet.mockResolvedValue(result);
  show(7);
  fireEvent.click(screen.getByRole("button", { name: "Update from osu!" }));
  await waitFor(() => expect(screen.getByRole("button", { name: label })).toBeTruthy());
  expect(refreshAdminMapSet).toHaveBeenCalledWith({ data: { beatmapsetId: 7 } });
});

it("shows a failure and can be tried again", async () => {
  refreshAdminMapSet.mockRejectedValue(new Error("Server 502"));
  show(7);
  fireEvent.click(screen.getByRole("button"));
  expect((await screen.findByRole("alert")).textContent).toBe("Server 502");
  expect((screen.getByRole("button") as HTMLButtonElement).disabled).toBe(false);
});
