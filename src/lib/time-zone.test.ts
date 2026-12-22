import { afterEach, describe, expect, it, vi } from "vitest";
import { browserTimeZone } from "./time-zone";

function reportZone(timeZone: string): void {
  const resolved = new Intl.DateTimeFormat("en-US").resolvedOptions();
  vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({ ...resolved, timeZone });
}

describe("browserTimeZone", () => {
  afterEach(() => vi.restoreAllMocks());

  it("returns the zone the browser reports", () => {
    reportZone("America/Costa_Rica");
    expect(browserTimeZone()).toBe("America/Costa_Rica");
  });

  it.each(["", "Etc/Unknown"])("falls back to UTC when the browser reports %j", (zone) => {
    reportZone(zone);
    expect(browserTimeZone()).toBe("UTC");
    expect(() => new Date(0).toLocaleDateString("en-US", { timeZone: browserTimeZone() })).not.toThrow();
  });
});
