import { afterEach, describe, expect, it, vi } from "vitest";
import { getWinterEditionConfig } from "@/config/winter-edition";

describe("winter edition server switch", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("is off by default", () => {
    vi.stubEnv("RERAISE_WINTER_EDITION", "");
    expect(getWinterEditionConfig().enabled).toBe(false);
  });
  it("requires opt-in and a future expiry", () => {
    vi.stubEnv("RERAISE_WINTER_EDITION", "on");
    vi.stubEnv("RERAISE_WINTER_EDITION_EXPIRES_AT", "2999-01-01T00:00:00Z");
    expect(getWinterEditionConfig().enabled).toBe(true);
    vi.stubEnv("RERAISE_WINTER_EDITION_EXPIRES_AT", "2020-01-01T00:00:00Z");
    expect(getWinterEditionConfig().enabled).toBe(false);
  });
});
