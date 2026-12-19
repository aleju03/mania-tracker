import { describe, expect, it } from "vitest";
import { planExportResults } from "./results";
import { createExportTimeline, frameSourceMs, frameTailMs } from "./timeline";

const play = { notesEndMs: 60_000, durationMs: 62_000, rate: 1 };

describe("score screen placement", () => {
  it("leaves a stable play shortly after its last note, not when the recording runs out", () => {
    const plan = planExportResults({ screen: "stable", range: { startMs: 0, endMs: 62_000 }, ...play });
    expect(plan).toMatchObject({ screen: "stable", startMs: 60_330 });
  });

  it("times stable's outro in real time under a rate", () => {
    const plan = planExportResults({ screen: "stable", range: { startMs: 0, endMs: 62_000 }, ...play, rate: 1.5 });
    expect(plan?.startMs).toBe(60_495);
  });

  it("runs a lazer play to its end", () => {
    const plan = planExportResults({ screen: "lazer", range: { startMs: 0, endMs: 62_000 }, ...play });
    expect(plan?.startMs).toBe(62_000);
  });

  it("is left out when the range stops before the play does", () => {
    expect(planExportResults({ screen: "stable", range: { startMs: 0, endMs: 59_000 }, ...play })).toBeNull();
    expect(planExportResults({ screen: "lazer", range: { startMs: 0, endMs: 59_000 }, ...play })).toBeNull();
  });

  it("is left out when the range starts after the play ended", () => {
    expect(planExportResults({ screen: "stable", range: { startMs: 61_000, endMs: 62_000 }, ...play })).toBeNull();
  });
});

describe("timeline with a score screen", () => {
  const timeline = createExportTimeline({ startMs: 10_000, endMs: 13_000, rate: 1.5, fps: 60, sampleRate: 48_000, tailSeconds: 4 });

  it("adds the tail in output time, whatever the rate", () => {
    expect(timeline.outputDurationSeconds).toBe(2);
    expect(timeline.frameCount).toBe(360);
    expect(timeline.totalAudioFrames).toBe(6 * 48_000);
  });

  it("starts the tail on the frame the play ends", () => {
    expect(frameTailMs(timeline, 119)).toBeLessThan(0);
    expect(frameTailMs(timeline, 120)).toBe(0);
    expect(frameTailMs(timeline, 180)).toBeCloseTo(1000);
  });

  it("keeps the play running underneath, and clamps it without a tail", () => {
    expect(frameSourceMs(timeline, 180)).toBeCloseTo(14_500);
    const plain = createExportTimeline({ startMs: 10_000, endMs: 13_000, rate: 1.5, fps: 60, sampleRate: 48_000 });
    expect(plain.frameCount).toBe(120);
    expect(frameSourceMs(plain, 180)).toBe(13_000);
    expect(frameTailMs(plain, 119)).toBeLessThan(0);
  });
});
