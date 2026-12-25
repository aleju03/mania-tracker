import { describe, expect, it } from "vitest";

import { ANONYMOUS_AUTH_STATE } from "./auth-shared";
import { canEditBacklog } from "./changelog-backlog";

const viewer = (id: number) => ({ id, username: "someone", avatarUrl: "", countryCode: "CR" });

describe("canEditBacklog", () => {
  it("lets the owner edit where admin features work", () => {
    expect(canEditBacklog({ viewer: viewer(7095193), canUseAdminFeatures: true })).toBe(true);
  });

  it("refuses the owner where they don't, which is the main site", () => {
    expect(canEditBacklog({ viewer: viewer(7095193), canUseAdminFeatures: false })).toBe(false);
  });

  it("refuses everyone else, another admin included", () => {
    expect(canEditBacklog(ANONYMOUS_AUTH_STATE)).toBe(false);
    expect(canEditBacklog({ viewer: viewer(2), canUseAdminFeatures: false })).toBe(false);
    expect(canEditBacklog({ viewer: viewer(2), canUseAdminFeatures: true })).toBe(false);
  });

  it("works in local dev without a sign-in", () => {
    expect(canEditBacklog({ viewer: null, canUseAdminFeatures: true })).toBe(true);
  });
});
