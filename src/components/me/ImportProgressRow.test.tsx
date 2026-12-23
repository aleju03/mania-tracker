// @vitest-environment jsdom
import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ fetchMyImportProgress: vi.fn(), changeMyImport: vi.fn() }));
vi.mock("../../lib/my-data", () => api);
vi.mock("../ui/CompanellaMark", () => ({ CompanellaMark: () => null }));

import { messages } from "../../locales/en/messages";
import { ImportProgressRow, useImportProgress } from "./ImportProgressRow";

const running = { done: 3120, total: 10737, paused: false, minutesLeft: 184 };

beforeEach(() => i18n.loadAndActivate({ locale: "en", messages }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function row(progress = running, onChange = vi.fn(async () => true)) {
  const { container } = render(
    <I18nProvider i18n={i18n}><ImportProgressRow progress={progress} covers={[]} busy={false} failed={false} onChange={onChange} /></I18nProvider>,
  );
  return { container, onChange };
}

it("shows how far the import is, and pauses it", () => {
  const { container, onChange } = row();
  expect(container.textContent).toBe("Importing your plays3,120 of 10,73729%3 h left");
  fireEvent.click(screen.getByLabelText("Pause the import"));
  expect(onChange).toHaveBeenCalledWith("pause");
});

it("resumes a paused one, and says minutes when it is under an hour", () => {
  const { container, onChange } = row({ ...running, paused: true, minutesLeft: null as never });
  expect(container.textContent).toContain("Import paused");
  fireEvent.click(screen.getByLabelText("Resume the import"));
  expect(onChange).toHaveBeenCalledWith("resume");
  cleanup();
  expect(row({ ...running, done: 10737 - 1, minutesLeft: 4 }).container.textContent).toContain("99%4 min left");
});

it("asks before cancelling", () => {
  const { onChange } = row();
  fireEvent.click(screen.getByLabelText("Cancel the import"));
  expect(document.body.textContent).toContain("7,617 plays are still waiting and won't be imported.");
  fireEvent.click(screen.getByText("Go back"));
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText("Cancel the import"));
  fireEvent.click(screen.getByText("Cancel the import"));
  expect(onChange).toHaveBeenCalledWith("cancel");
});

it("reloads the list when the import ends, and keeps what it shows when a read fails", async () => {
  api.fetchMyImportProgress.mockResolvedValue(running);
  const added = vi.fn();
  const { result } = renderHook(() => useImportProgress(added));
  await waitFor(() => expect(result.current.progress).toEqual(running));
  expect(added).not.toHaveBeenCalled();
  api.changeMyImport.mockResolvedValueOnce(undefined);
  await act(async () => { expect(await result.current.change("pause")).toBe(false); });
  expect(result.current).toMatchObject({ progress: running, failed: true, busy: false });
  api.fetchMyImportProgress.mockResolvedValue(null);
  api.changeMyImport.mockResolvedValueOnce(null);
  await act(async () => { await result.current.change("cancel"); });
  expect(result.current).toMatchObject({ progress: null, failed: false });
  expect(added).toHaveBeenCalledTimes(1);
});
