import { describe, expect, it, vi } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ADVENT_2026_DAYS, DEFAULT_ADVENT_2026_CONFIG, validateAdvent2026Config, isAdventTournamentGiftCompatible } from "@/config/advent-2026";
import { ADVENT_2026_CAMPAIGN_PRESET, ADVENT_2026_PRESET_CATALOG } from "@/config/advent-2026-preset";
import { ADVENT_2026_CLAIM_END_UTC, advent2026DoorStartUtc, moscowDateParts } from "@/lib/advent-2026-time";
const h = vi.hoisted(() => ({ config: vi.fn(), claims: vi.fn() }));
vi.mock("@/lib/repositories/advent-2026/PostgresAdvent2026Repository", () => ({ advent2026Repository: { getConfig: h.config, getClaims: h.claims } }));
const { getAdventDoorState, getAdvent2026Calendar } = await import("@/features/advent-2026");

describe("RERAISE Advent 2026 calendar rules", () => {
  it("uses Moscow day boundaries for every door and calendar end", () => {
    expect(advent2026DoorStartUtc(22).toISOString()).toBe("2026-12-21T21:00:00.000Z");
    expect(advent2026DoorStartUtc(23).toISOString()).toBe("2026-12-22T21:00:00.000Z");
    expect(advent2026DoorStartUtc(30).toISOString()).toBe("2026-12-29T21:00:00.000Z");
    expect(ADVENT_2026_CLAIM_END_UTC.toISOString()).toBe("2026-12-31T21:00:00.000Z");
    expect(moscowDateParts(new Date("2026-12-22T21:00:00.000Z"))).toEqual({ year: 2026, month: 12, day: 23 });
    expect(moscowDateParts(new Date("2026-12-31T21:00:00.000Z"))).toEqual({ year: 2027, month: 1, day: 1 });
  });

  it("keeps future doors closed, missed published doors available, and opened gifts replayable", () => {
    expect(getAdventDoorState({ day: 23, now: new Date("2026-12-22T20:59:59Z"), opened: false, published: true })).toBe("closed");
    expect(getAdventDoorState({ day: 23, now: new Date("2026-12-26T12:00:00Z"), opened: false, published: true })).toBe("available");
    expect(getAdventDoorState({ day: 24, now: new Date("2026-12-23T12:00:00Z"), opened: false, published: true })).toBe("closed");
    expect(getAdventDoorState({ day: 23, now: ADVENT_2026_CLAIM_END_UTC, opened: true, published: true })).toBe("opened");
    expect(getAdventDoorState({ day: 23, now: ADVENT_2026_CLAIM_END_UTC, opened: false, published: true })).toBe("expired");
  });

  it("defaults OFF with nine unpublished drafts and rejects invalid/public external URLs", () => {
    expect(DEFAULT_ADVENT_2026_CONFIG.enabled).toBe(false);
    expect(DEFAULT_ADVENT_2026_CONFIG.days.map((item) => item.day)).toEqual([...ADVENT_2026_DAYS]);
    expect(DEFAULT_ADVENT_2026_CONFIG.days.some((item) => item.published)).toBe(false);
    expect(validateAdvent2026Config(DEFAULT_ADVENT_2026_CONFIG)).toEqual(DEFAULT_ADVENT_2026_CONFIG);
    const invalid = structuredClone(DEFAULT_ADVENT_2026_CONFIG);
    invalid.days[0].targetUrl = "https://example.com";
    expect(validateAdvent2026Config(invalid)).toBeNull();
    expect(validateAdvent2026Config({ enabled: true, days: [] })).toBeNull();
  });

  it("keeps incomplete drafts valid but requires a weighted gift before publishing non-Wrapped days", () => {
    const emptyMessage = structuredClone(DEFAULT_ADVENT_2026_CONFIG);
    emptyMessage.days[1] = { ...emptyMessage.days[1], published: true, title: "Подарок" };
    expect(validateAdvent2026Config(emptyMessage)).toBeNull();
    const configured = structuredClone(DEFAULT_ADVENT_2026_CONFIG);
    configured.days[1] = { ...configured.days[1], published: true, title: "Подарок клуба", gifts: [{ id: "tea", type: "free_tea", title: "Чай", description: "Выдача в клубе", imageUrl: "", active: true, weight: 7, maxIssues: 12, estimatedCost: 80, maxDiscount: null, validDays: 30, eventCode: "" }] };
    expect(validateAdvent2026Config(configured)).toEqual(configured);
  });

  it("keeps all nine number-only doors visible after unpublished dates pass", async () => {
    h.config.mockResolvedValue({ ...DEFAULT_ADVENT_2026_CONFIG, enabled: true });
    h.claims.mockResolvedValue([]);
    const calendar = await getAdvent2026Calendar("synthetic-player", new Date("2026-12-28T12:00:00Z"));
    expect(calendar.doors.map((door) => door.day)).toEqual([...ADVENT_2026_DAYS]);
    expect(calendar.doors.every((door) => door.state === "closed" && door.gift === null && door.published === false)).toBe(true);
  });

  it("requires a linked real tournament ID for enabled tournament gifts and keeps an ordinary gift pool", () => {
    const config = structuredClone(ADVENT_2026_CAMPAIGN_PRESET);
    const day = config.days[1];
    const tournamentGift = day.gifts.find((gift) => gift.type === "stack_5000")!;
    tournamentGift.active = true;
    expect(validateAdvent2026Config(config)).toBeNull();
    tournamentGift.eventCode = "63639482-f75a-4686-8d3d-d2edaf073ca6";
    expect(validateAdvent2026Config(config)).toEqual(config);
    for (const gift of day.gifts) if (!["stack_5000", "stack_10000", "free_entry", "free_reentry", "free_addon"].includes(gift.type)) gift.active = false;
    expect(validateAdvent2026Config(config)).toBeNull();
  });

  it("filters tournament bonus formats using explicit tournament facts", () => {
    const base = { id: "63639482-f75a-4686-8d3d-d2edaf073ca6", startingStack: 50000, maxReEntries: 1, reentryFeeRub: 1500, isFinal: false };
    expect(isAdventTournamentGiftCompatible("stack_5000", { ...base, kind: "free", tournamentType: "classic" })).toBe(true);
    expect(isAdventTournamentGiftCompatible("stack_10000", { ...base, kind: "cash", tournamentType: "classic" })).toBe(false);
    expect(isAdventTournamentGiftCompatible("free_entry", { ...base, kind: "paid", tournamentType: "classic" })).toBe(true);
    expect(isAdventTournamentGiftCompatible("free_reentry", { ...base, kind: "paid", tournamentType: "classic" })).toBe(true);
    expect(isAdventTournamentGiftCompatible("free_reentry", { ...base, kind: "paid", maxReEntries: 0, tournamentType: "classic" })).toBe(false);
    expect(isAdventTournamentGiftCompatible("free_reentry", { ...base, kind: "paid", reentryFeeRub: null, tournamentType: "classic" })).toBe(false);
    expect(isAdventTournamentGiftCompatible("free_addon", { ...base, kind: "free", tournamentType: "phoenix" })).toBe(false);
    expect(isAdventTournamentGiftCompatible("free_addon", { ...base, kind: "free", tournamentType: "classic" })).toBe(false);
    expect(isAdventTournamentGiftCompatible("free_addon", { ...base, kind: "free", tournamentType: "classic", supportsAddons: true })).toBe(true);
  });

  it("provides the guaranteed-gift preset with exactly 100 weight, no caps, and no digital or memorial rewards", () => {
    expect(ADVENT_2026_CAMPAIGN_PRESET.enabled).toBe(true);
    expect(ADVENT_2026_CAMPAIGN_PRESET.distributionVersion).toBe(2);
    expect(ADVENT_2026_CAMPAIGN_PRESET.days).toHaveLength(9);
    expect(ADVENT_2026_CAMPAIGN_PRESET.days.map((day) => day.day)).toEqual([...ADVENT_2026_DAYS]);
    expect(ADVENT_2026_CAMPAIGN_PRESET.days[0]).toMatchObject({ day: 22, contentType: "wrapped", targetUrl: "/wrapped/2026" });
    expect(ADVENT_2026_CAMPAIGN_PRESET.days[8]).toMatchObject({ day: 30, contentType: "message", title: "Праздничный подарок · 30 декабря" });
    expect(ADVENT_2026_PRESET_CATALOG.map((item) => item.type)).toEqual(expect.arrayContaining([
      "stack_5000", "stack_10000", "free_entry", "free_reentry", "free_addon", "free_tea", "free_coffee",
      "free_soft_drink", "bar_discount_10", "bar_discount_20", "bar_discount_30",
    ]));
    expect(ADVENT_2026_PRESET_CATALOG).toHaveLength(11);
    expect(ADVENT_2026_PRESET_CATALOG.reduce((sum, item) => sum + item.weight, 0)).toBe(100);
    const artwork = ADVENT_2026_PRESET_CATALOG.map((item) => item.imageUrl);
    expect(new Set(artwork).size).toBe(11);
    expect(artwork.every((imageUrl) => existsSync(join(process.cwd(), "public", imageUrl.slice(1))))).toBe(true);
    const gifts = ADVENT_2026_CAMPAIGN_PRESET.days.slice(1).flatMap((day) => day.gifts);
    expect(gifts).toHaveLength(8 * 11);
    expect(gifts.every((gift) => gift.maxIssues === null && gift.validDays === 30)).toBe(true);
    expect(gifts.every((gift) => gift.type !== "digital_surprise")).toBe(true);
    expect(ADVENT_2026_CAMPAIGN_PRESET.days.slice(1).every((day) => day.dailyBudget === null)).toBe(true);
    expect(validateAdvent2026Config(ADVENT_2026_CAMPAIGN_PRESET)).toEqual(ADVENT_2026_CAMPAIGN_PRESET);
  });
});
