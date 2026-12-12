import { describe, expect, it } from "vitest";
import { DEFAULT_SEASONAL_APPEARANCE, isSeasonalAppearanceActive, isSeasonalAppearanceForcedOff, isValidMoscowDate, validateSeasonalAppearance } from "@/config/seasonal-appearance";

describe("seasonal appearance settings", () => {
  it("fails closed for missing, malformed, invalid-date, and enabled-without-expiry settings", () => {
    expect(validateSeasonalAppearance(null)).toBeNull();
    expect(validateSeasonalAppearance({ ...DEFAULT_SEASONAL_APPEARANCE, enabled: true, expiresOn: "" })).toBeNull();
    expect(validateSeasonalAppearance({ ...DEFAULT_SEASONAL_APPEARANCE, expiresOn: "2027-02-30" })).toBeNull();
  });
  it("starts with the master switch off and all four effects selected", () => {
    expect(DEFAULT_SEASONAL_APPEARANCE).toEqual({ enabled: false, avatarHats: true, animatedSnow: true, garlands: true, holidayBanner: true, expiresOn: "2027-01-15" });
  });
  it("validates dates and expires at Moscow end-of-day", () => {
    expect(isValidMoscowDate("2028-02-29")).toBe(true);
    expect(isValidMoscowDate("2027-02-29")).toBe(false);
    const active = { ...DEFAULT_SEASONAL_APPEARANCE, enabled: true, expiresOn: "2027-01-01" };
    expect(isSeasonalAppearanceActive(active, new Date("2027-01-01T20:59:59Z"))).toBe(true);
    expect(isSeasonalAppearanceActive(active, new Date("2027-01-01T21:00:00Z"))).toBe(false);
  });
  it("uses only explicit false values as emergency OFF, leaving unset admin-controlled", () => {
    expect(isSeasonalAppearanceForcedOff(undefined)).toBe(false);
    expect(isSeasonalAppearanceForcedOff("")).toBe(false);
    expect(isSeasonalAppearanceForcedOff("false")).toBe(true);
    expect(isSeasonalAppearanceForcedOff("off")).toBe(true);
    expect(isSeasonalAppearanceForcedOff("true")).toBe(false);
  });
});
