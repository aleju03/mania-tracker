import { expect, it } from "vitest";

import { uploadLabel } from "./ImportUploads";

it("names an upload by its day, with the year only when it is another one", () => {
  const now = new Date(2026, 11, 22, 21, 0);
  const label = (date: Date, locale = "en-US") => uploadLabel({ startedAt: date.toISOString() }, locale, now).replace(/\u202f/g, " ");
  expect(label(new Date(2026, 11, 22, 20, 24))).toBe("Today, 8:24 PM");
  expect(label(new Date(2026, 11, 21, 23, 59))).toBe("Yesterday, 11:59 PM");
  expect(label(new Date(2026, 11, 20, 22, 32))).toBe("Dec 20, 10:32 PM");
  expect(label(new Date(2025, 11, 20, 22, 32))).toBe("Dec 20, 2025, 10:32 PM");
  expect(label(new Date(2026, 11, 22, 20, 24), "es")).toBe("Hoy, 20:24");
});
