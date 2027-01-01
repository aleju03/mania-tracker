import { describe, expect, it } from "vitest";
import { parseManiaBeatmap } from "./beatmap-parser";
import { classifyChartWithCompanella } from "./companella";

const values = { Overall: 20, Stream: 20, Jumpstream: 19, Handstream: 18,
  Stamina: 20, JackSpeed: 19, Chordjack: 18, Technical: 19 };

function chart(span: number, keys = 4): string {
  return ["osu file format v14", "[General]", "Mode:3", "[Difficulty]", `CircleSize:${keys}`,
    "OverallDifficulty:8", "[TimingPoints]", "0,350,4,2,0,100,1,0", "[HitObjects]",
    ...Array.from({ length: 2801 }, (_, i) => `${Math.floor((i % keys + .5) * 512 / keys)},192,${1000 + Math.round(i * span * 1000 / 2800)},1,0,0:0:0:0:`),
  ].join("\n");
}

describe("the classifier run in the page", () => {
  it("floors a Companella verdict by the rates just below", async () => {
    const text = chart(115);
    const map = parseManiaBeatmap(text);
    const unfloored = await Promise.all([1, 0.95, 0.9].map((rate) =>
      classifyChartWithCompanella(map, text, { rate }, { rateFloor: false })));
    const floored = await classifyChartWithCompanella(map, text, { rate: 1 });
    expect(floored.companellaPending).toBe(false);
    expect(floored.rc?.source).toBe("leoblack-companella");
    expect(floored.rc?.rawDan).toBe(Math.max(...unfloored.map((result) => result.rc!.rawDan)));
  }, 30_000);

  it("leaves Companella out when asked", async () => {
    const text = chart(115);
    const result = await classifyChartWithCompanella(parseManiaBeatmap(text), text, {}, { skipCompanella: true });
    expect(result.rc?.source).toBe("leoblack-mixed");
  }, 30_000);

  it("reads the supplied MSD for a marathon and ignores it on a short chart", async () => {
    const rate = async (span: number, msdValues?: typeof values) => {
      const text = chart(span);
      return (await classifyChartWithCompanella(parseManiaBeatmap(text), text, {}, { skipCompanella: true, msdValues })).rc?.rawDan;
    };
    // Unbalanced skills earn no marathon correction, balanced ones do.
    const lopsided = { ...values, Jumpstream: 1, Handstream: 1, Stamina: 1, JackSpeed: 1, Chordjack: 1, Technical: 1 };
    expect(await rate(420, values)).not.toBe(await rate(420, lopsided));
    expect(await rate(300, values)).toBe(await rate(300, lopsided));
  }, 30_000);

  it("rates 7K from the Sunny table", async () => {
    const text = chart(420, 7);
    const result = await classifyChartWithCompanella(parseManiaBeatmap(text), text);
    expect(result.companellaPending).toBe(false);
    expect(result.rc?.source).toBe("leoblack-sunny-table");
  }, 30_000);
});
