import { expect, it } from "vitest";

import { looksLikeLink, parsePlayLink } from "./player-report-link";

const SITE = "https://mania-tracker.com";
const IMPORT = "abcdefghijklmnop1234";

it("reads every kind of play link", () => {
  expect(parsePlayLink(`${SITE}/player/someone?scoreId=123`)).toEqual({ scoreId: 123 });
  expect(parsePlayLink(` ${SITE}/player/someone/skills?play=7k-123-ln-dan `)).toEqual({ scoreId: 123, keyCount: 7 });
  expect(parsePlayLink(`${SITE}/player/someone/skills?import=${IMPORT}&play=4k-tech`)).toEqual({ importId: IMPORT, keyCount: 4 });
  expect(parsePlayLink(`${SITE}/player/someone/skills?score=123&keys=4&map=5&rating=Overall`)).toEqual({ scoreId: 123, keyCount: 4 });
  expect(parsePlayLink(`${SITE}/player/someone/recent?import=${IMPORT}`)).toEqual({ importId: IMPORT });
  expect(parsePlayLink(`${SITE}/replay?scoreId=123&t=9.5`)).toEqual({ scoreId: 123 });
  expect(parsePlayLink(`${SITE}/replay?importId=${IMPORT}`)).toEqual({ importId: IMPORT });
  expect(parsePlayLink("https://osu.ppy.sh/scores/123")).toEqual({ scoreId: 123 });
  expect(parsePlayLink("osu.ppy.sh/scores/mania/123")).toEqual({ scoreId: 123 });
});

it("finds no play in other links", () => {
  for (const link of [`${SITE}/player/someone`, `${SITE}/maps?map=5`, `${SITE}/player/someone/skills?import=x&play=4k`]) expect(parsePlayLink(link)).toBeNull();
});

it("tells a link from a search", () => {
  for (const link of [`${SITE}/player/a?scoreId=1`, "mania-tracker.com/replay?scoreId=1", "/replay?scoreId=1"]) expect(looksLikeLink(link)).toBe(true);
  for (const text of ["727", "AC/DC", "who? what", "vol. 2/3"]) expect(looksLikeLink(text)).toBe(false);
});
