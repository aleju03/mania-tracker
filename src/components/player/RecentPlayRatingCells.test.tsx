// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { I18nProvider } from "@lingui/react";
import { afterEach, expect, it, vi } from "vitest";
import { getI18n } from "#/lib/i18n";
import { RecentPlayRatingCells } from "./RecentPlayRatingCells";
import type { RecentPlayRatingView } from "./recent-play-ratings";

afterEach(cleanup);
function draw(rating?: RecentPlayRatingView, options: { hideDan?: boolean; compact?: boolean } = {}) {
  return render(<I18nProvider i18n={getI18n("en")}>
    <RecentPlayRatingCells rating={rating} keyCount={4} hideDan={options.hideDan ?? false} compact={options.compact} />
  </I18nProvider>);
}

it("distinguishes the initial lookup from queued analysis", () => {
  draw();
  expect(screen.getByLabelText("Rating: Loading…")).toBeTruthy();
  expect(screen.getByLabelText("Dan: Loading…")).toBeTruthy();
  expect(screen.queryByText("Pending")).toBeNull();
});

it("keeps an available dan beside pending MSD and explains the wait on tap", () => {
  draw({ msd: null, dan: { rawDan: 5.5, label: "5th", side: "rc" }, pending: true, missing: { msd: "pending" } });
  expect(screen.getByText("5th dan")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Rating: Pending" }));
  expect(screen.getByRole("tooltip").textContent).toContain("update here automatically");
  fireEvent.keyDown(screen.getByRole("button", { name: "Rating: Pending" }), { key: "Escape" });
  expect(screen.queryByRole("tooltip")).toBeNull();
});

it("explains unavailable repeats without promising they will be analyzed", () => {
  draw({ msd: null, dan: null, missing: { msd: "not_retained", dan: "not_analyzed" } }, { compact: true });
  fireEvent.click(screen.getByRole("button", { name: "No ratings" }));
  expect(screen.getByRole("tooltip").textContent).toContain("weaker repeat");
  expect(screen.queryByText("Pending")).toBeNull();
});

it("retries a failed lookup without opening the score row", () => {
  const onRetry = vi.fn();
  const rowClick = vi.fn();
  render(<I18nProvider i18n={getI18n("en")}><div onClick={rowClick}>
    <RecentPlayRatingCells rating={{ msd: null, dan: null, loadError: true, onRetry }} keyCount={4} hideDan />
  </div></I18nProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Rating: Retry" }));
  expect(onRetry).toHaveBeenCalledOnce();
  expect(rowClick).not.toHaveBeenCalled();
  expect(screen.queryByText("Dan")).toBeNull();
});

it("shows a ready MSD even while the dan is unavailable", () => {
  draw({ msd: 24.5, dan: null, missing: { dan: "unsupported" } });
  expect(screen.getByText("24.50")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Dan: Unavailable" })).toBeTruthy();
});

it("heads an LN play with its LN rating when that is higher, and shows that number alone", () => {
  const skills = { Stream: 21.4, LN: 27.14 };
  draw({ msd: 23.2, skills, dan: { rawDan: 8.62, label: "9--", side: "ln" } });
  expect(screen.getByText("27.14")).toBeTruthy();
  expect(screen.getByText("LN")).toBeTruthy();
  expect(screen.queryByText("Rating")).toBeNull();
  expect(screen.queryByText("23.20")).toBeNull();
  cleanup();
  // No dan to say which side the chart is on: it has an LN rating, so it reads as LN.
  draw({ msd: 23.2, skills, dan: null, missing: { dan: "low_od" } });
  expect(screen.getByText("27.14")).toBeTruthy();
  cleanup();
  // A rice chart with holds carries an LN number too, and never shows it.
  draw({ msd: 23.2, skills, dan: { rawDan: 8, label: "8", side: "rc" } });
  expect(screen.getByText("23.20")).toBeTruthy();
  expect(screen.getByText("Rating")).toBeTruthy();
  cleanup();
  // Tagged rice at its speed, but its dan there is LN: it reads LN, as its map does.
  draw({ msd: 23.2, skills, lnPlay: false, dan: { rawDan: 9.18, label: "9+", side: "ln" } });
  expect(screen.getByText("27.14")).toBeTruthy();
  cleanup();
  draw({ msd: 23.2, skills, lnPlay: false, dan: null, missing: { dan: "low_od" } });
  expect(screen.getByText("23.20")).toBeTruthy();
  cleanup();
  // The LN tag is enough on its own.
  draw({ msd: 23.2, skills, lnPlay: true, dan: { rawDan: 8, label: "8", side: "rc" } });
  expect(screen.getByText("27.14")).toBeTruthy();
  cleanup();
  draw({ msd: 28.3, skills, dan: { rawDan: 8, label: "8", side: "ln" } });
  expect(screen.getByText("28.30")).toBeTruthy();
});

it("shows the calculated rating of a play the ratings do not hold instead of Unavailable", () => {
  const retry = { msd: null, dan: null, missing: { msd: "not_retained" as const, dan: "below_bar" as const }, onRequest: "retry" as const };
  draw({ ...retry, calculating: true });
  expect(screen.getByLabelText("Rating: Loading…")).toBeTruthy();
  cleanup();
  draw({ ...retry, calculated: { msd: 22.44, skills: { Stream: 20, LN: 26.79 } } });
  expect(screen.getByText("26.79")).toBeTruthy();
  expect(screen.queryByText("22.44")).toBeNull();
  expect(screen.queryByLabelText("Rating: Unavailable")).toBeNull();
  cleanup();
  draw(retry);
  expect(screen.getByRole("button", { name: "No ratings" })).toBeTruthy();
});

it("says No ratings once when the dan and the rating are both missing, with both reasons on tap", () => {
  draw({ msd: null, dan: null, missing: { msd: "below_floor", dan: "below_bar" } }, { compact: true });
  expect(screen.getAllByRole("button")).toHaveLength(1);
  expect(screen.queryByText(/Unavailable/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "No ratings" }));
  const tip = screen.getByRole("tooltip").textContent;
  expect(tip).toContain("credits a dan on this chart");
  expect(tip).toContain("below the accuracy needed for a rating");
  cleanup();
  // One reason behind both is said once.
  draw({ msd: null, dan: null, missing: { msd: "failed_play", dan: "failed_play" } });
  fireEvent.click(screen.getByRole("button", { name: "No ratings" }));
  expect(screen.getByRole("tooltip").textContent).toBe("Failed plays do not receive a rating.");
  cleanup();
  // A value still on its way keeps its own cell.
  draw({ msd: null, dan: null, pending: true, missing: { msd: "pending", dan: "unsupported" } });
  expect(screen.getByRole("button", { name: "Rating: Pending" })).toBeTruthy();
  expect(screen.queryByText("No ratings")).toBeNull();
});
