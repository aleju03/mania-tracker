// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { I18nProvider } from "@lingui/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const submit = vi.hoisted(() => vi.fn());
const fetchPlays = vi.hoisted(() => vi.fn());
const getScore = vi.hoisted(() => vi.fn());
const fetchImport = vi.hoisted(() => vi.fn());
vi.mock("../../lib/osu", async (original) => ({ ...(await original<object>()), getScore }));
vi.mock("../../lib/player-reports", async (original) => ({ ...(await original<object>()), submitPlayerReport: submit }));
vi.mock("../../lib/live-backend", async (original) => ({
  ...(await original<object>()),
  fetchLivePlayerSkillsDirect: async () => ({ modes: [{ keyCount: 7, analyzedPlays: 9 }, { keyCount: 4, analyzedPlays: 20 }], mainKeyCount: null }),
  fetchLivePlayerSkillPlaysDirect: fetchPlays,
  fetchLivePlayerSharedImportDirect: fetchImport,
}));

import { AuthContext } from "../../lib/auth-context";
import type { AuthState } from "../../lib/auth-shared";
import { getI18n } from "../../lib/i18n";
import { PlayerReportModal, type ReportablePlay } from "./PlayerReportModal";

const play = (title: string, source: object) => ({ title, artist: "Artist", creator: "Mapper", version: "Hard", beatmapsetId: null, coverUrl: null, overallRating: 30, scoreId: null, ...source });

function show(options: { signedIn?: boolean; play?: ReportablePlay } = {}) {
  const auth = { viewer: options.signedIn === false ? null : { id: 1, username: "me" } } as unknown as AuthState;
  render(
    <I18nProvider i18n={getI18n("en")}>
      <AuthContext.Provider value={auth}>
        <PlayerReportModal userId={2} name="someone" play={options.play} open onClose={() => undefined} />
      </AuthContext.Provider>
    </I18nProvider>,
  );
}
const send = () => screen.getByRole<HTMLButtonElement>("button", { name: "Send report" });

const search = (value: string) => fireEvent.change(screen.getByRole("textbox", { name: "Search or paste a score link" }), { target: { value } });

beforeEach(() => {
  submit.mockReset().mockResolvedValue({ ok: true });
  fetchPlays.mockReset().mockImplementation(async (_user: number, keys: number) => ({
    items: [play(`${keys}K osu`, { scoreId: keys * 10 }), play(`${keys}K import`, { importId: `imp${keys}` })],
    total: 2,
  }));
});
afterEach(cleanup);

it("sends the reason and the plays picked across keymodes", async () => {
  show();
  expect(send().disabled).toBe(true);
  fireEvent.click(screen.getByRole("radio", { name: "Plays that aren't theirs" }));
  // The keymode with the most plays opens first.
  fireEvent.click(await screen.findByRole("checkbox", { name: /4K osu/ }));
  fireEvent.click(screen.getByRole("button", { name: "7K" }));
  fireEvent.click(await screen.findByRole("checkbox", { name: /7K import/ }));
  // Plays already picked stay in view under the other reason.
  fireEvent.click(screen.getByRole("radio", { name: "Cheating" }));
  expect(screen.getAllByRole("checkbox")).toHaveLength(2);
  fireEvent.click(send());
  await screen.findByText("Report sent.");
  expect(submit).toHaveBeenCalledWith({ data: { userId: 2, reason: "cheating", note: "", plays: [{ scoreId: 40 }, { importId: "imp7" }] } });
});

it("needs a play or a note", async () => {
  show();
  fireEvent.click(screen.getByRole("radio", { name: "Plays that aren't theirs" }));
  expect(send().disabled).toBe(true);
  fireEvent.change(screen.getByRole("textbox", { name: "Why are you reporting this player?" }), { target: { value: "  all of them " } });
  expect(send().disabled).toBe(false);
  submit.mockResolvedValue({ ok: false, reason: "failed" });
  fireEvent.click(send());
  expect((await screen.findByRole("alert")).textContent).toContain("could not be sent");
  expect(submit.mock.calls[0]![0].data).toMatchObject({ note: "all of them", plays: [] });
});

it("starts with the replay's play picked, and lists it once", async () => {
  show({ play: { scoreId: 40, title: "4K osu", version: "Hard", beatmapsetId: null, coverUrl: null, rating: null } });
  expect(screen.getByRole<HTMLInputElement>("checkbox").checked).toBe(true);
  expect(fetchPlays).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("radio", { name: "Plays that aren't theirs" }));
  fireEvent.click(screen.getByRole("button", { name: "Show more plays" }));
  await screen.findByText("4K import");
  await waitFor(() => expect(screen.getAllByText("4K osu")).toHaveLength(1));
});

it("asks a signed-out visitor to sign in", () => {
  show({ signedIn: false });
  expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toContain("/api/auth/osu?next=");
  expect(screen.queryByRole("radio")).toBeNull();
});

it("lists plays only for a report about plays, and takes some as proof of cheating", async () => {
  show();
  expect(screen.queryByText("Any specific play(s)?")).toBeNull();
  fireEvent.click(screen.getByRole("radio", { name: "Cheating" }));
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.queryByRole("button", { name: "Show more plays" })).toBeNull();
  expect(fetchPlays).not.toHaveBeenCalled();
  search("4k");
  fireEvent.click(await screen.findByRole("checkbox", { name: /4K osu/ }));
  search("7k import");
  fireEvent.click(await screen.findByRole("checkbox", { name: /7K import/ }));
  search("");
  // Only the proof is left in view.
  expect(screen.getAllByRole("checkbox")).toHaveLength(2);
  fireEvent.click(send());
  await screen.findByText("Report sent.");
  expect(submit.mock.calls[0]![0].data).toMatchObject({ reason: "cheating", plays: [{ scoreId: 40 }, { importId: "imp7" }] });
});

it("searches every keymode and keeps what was picked", async () => {
  show();
  fireEvent.click(screen.getByRole("radio", { name: "Plays that aren't theirs" }));
  search("mapper import");
  fireEvent.click(await screen.findByRole("checkbox", { name: /7K import/ }));
  expect(screen.queryByText("4K osu")).toBeNull();
  search("nothing like it");
  expect(await screen.findByText(/^No plays found/)).toBeTruthy();
  search("");
  expect(screen.getByRole<HTMLInputElement>("checkbox", { name: /7K import/ }).checked).toBe(true);
});

it("adds the play a score link opens", async () => {
  getScore.mockResolvedValue({ id: 99, user_id: 2, beatmapset: { id: 5, title: "Linked" }, beatmap: { version: "Hard" } });
  show();
  fireEvent.click(screen.getByRole("radio", { name: "Plays that aren't theirs" }));
  search("https://mania-tracker.com/player/someone?scoreId=99");
  expect((await screen.findByRole<HTMLInputElement>("checkbox", { name: /Linked/ })).checked).toBe(true);
  fireEvent.click(send());
  await screen.findByText("Report sent.");
  expect(submit.mock.calls[0]![0].data.plays).toEqual([{ scoreId: 99 }]);
});

it("says when a link's play is someone else's or no play at all", async () => {
  getScore.mockResolvedValue({ id: 99, user_id: 3 });
  show();
  fireEvent.click(screen.getByRole("radio", { name: "Plays that aren't theirs" }));
  search("https://osu.ppy.sh/scores/99");
  expect(await screen.findByText("This play isn't on someone's profile.")).toBeTruthy();
  search("https://mania-tracker.com/maps?map=5");
  expect(await screen.findByText("This link doesn't open a play.")).toBeTruthy();
  fetchImport.mockResolvedValue(null);
  search("https://mania-tracker.com/replay?importId=abcdefghijklmnop");
  expect(await screen.findByText("This play isn't on someone's profile.")).toBeTruthy();
  expect(send().disabled).toBe(true);
});

it("does not call a failed request an empty search, and tries again", async () => {
  fetchPlays.mockRejectedValueOnce(new Error("503"));
  show();
  fireEvent.click(screen.getByRole("radio", { name: "Cheating" }));
  search("import");
  expect((await screen.findByRole("alert")).textContent).toContain("Could not load the plays.");
  expect(screen.queryByText(/^No plays found/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText("4K import")).toBeTruthy();
});

it("tells osu! being down from a play that is not theirs", async () => {
  getScore.mockRejectedValue(new Error("[osu:getScore] 503 /scores/5404123 - down"));
  show();
  fireEvent.click(screen.getByRole("radio", { name: "Cheating" }));
  search("https://osu.ppy.sh/scores/5404123");
  expect(await screen.findByText("Could not load this score.")).toBeTruthy();
});

it("keeps its keys from the page under it", () => {
  const under = vi.fn();
  window.addEventListener("keydown", under);
  show();
  fireEvent.keyDown(screen.getByRole("radio", { name: "Cheating" }), { key: "Tab" });
  window.removeEventListener("keydown", under);
  expect(under).not.toHaveBeenCalled();
});
