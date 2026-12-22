import { describe, expect, it, vi } from "vitest";
import { ADVENT_2026_DAYS, DEFAULT_ADVENT_2026_CONFIG, validateAdvent2026Config } from "@/config/advent-2026";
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

  it("stores tournament benefits but rejects activating them before rule approval", () => {
    const config = structuredClone(DEFAULT_ADVENT_2026_CONFIG);
    config.days[1] = { ...config.days[1], published: true, title: "Бонус", gifts: [{ id: "stack", type: "stack_5000", title: "+5 000 фишек", description: "", imageUrl: "", active: false, weight: 0, maxIssues: null, estimatedCost: 0, maxDiscount: null, validDays: 30, eventCode: "" }, { id: "tea", type: "free_tea", title: "Чай", description: "", imageUrl: "", active: true, weight: 1, maxIssues: null, estimatedCost: 1, maxDiscount: null, validDays: 30, eventCode: "" }] };
    expect(validateAdvent2026Config(config)).toEqual(config);
    config.days[1].gifts[0].active = true;
    expect(validateAdvent2026Config(config)).toBeNull();
  });
});
