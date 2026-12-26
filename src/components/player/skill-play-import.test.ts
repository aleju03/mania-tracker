import { expect, it } from "vitest";
import { getI18n } from "../../lib/i18n";
import { skillPlayImportSource, skillPlayReplayTarget } from "./skill-play-import";

const importId = "Ab3dK9x-Qw_7sLmPq4wZA0";

it("opens an import's replay by its import id, and an osu! play's by its score id", () => {
  expect(skillPlayReplayTarget({ scoreId: null, score: null, companella: { importId, replay: true, client: "lazer" } })).toEqual({ importId });
  expect(skillPlayReplayTarget({ scoreId: null, score: null, companella: { importId, replay: false, client: "lazer" } })).toBeNull();
  expect(skillPlayReplayTarget({ scoreId: 12, score: { statistics: null, maxCombo: null, totalScore: null, rank: null, scoreUrl: null, hasReplay: true } })).toEqual({ scoreId: 12 });
  expect(skillPlayReplayTarget({ scoreId: 12, score: null })).toBeNull();
});

it("gives an import the Recent card's source line", () => {
  const i18n = getI18n("en");
  expect(skillPlayImportSource(i18n, { companella: { importId, replay: true, app: "mania-bridge", client: "lazer" } })).toEqual({
    sourceLabel: "played on Lazer",
    sentThrough: { name: "Hashi", to: "/hashi" },
    replayImportId: importId,
  });
  expect(skillPlayImportSource(i18n, { companella: { importId, replay: false, app: "mania-bridge", imported: true, client: "stable" } })).toEqual({
    sourceLabel: "played on Stable",
    sentThrough: { name: "Hashi", to: "/hashi", later: true },
  });
  expect(skillPlayImportSource(i18n, {})).toEqual({});
});
