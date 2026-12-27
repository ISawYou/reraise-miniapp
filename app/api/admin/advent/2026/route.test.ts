import { beforeEach, describe, expect, it, vi } from "vitest";
import { ForbiddenActionError } from "@/lib/admin-auth";
import { DEFAULT_ADVENT_2026_CONFIG, type Advent2026Config } from "@/config/advent-2026";

const h = vi.hoisted(() => ({ actor: vi.fn(), config: vi.fn(), overview: vi.fn(), previewReplacement: vi.fn(), replaceClaims: vi.fn(), save: vi.fn(), applyPreset: vi.fn(), refreshBindings: vi.fn() }));
vi.mock("@/lib/admin-auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/admin-auth")>("@/lib/admin-auth");
  return { ...actual, assertServerActorRole: h.actor };
});
vi.mock("@/lib/repositories/advent-2026/PostgresAdvent2026Repository", () => ({ advent2026Repository: { getConfig: h.config, getAdminOverview: h.overview, previewDecember28AnnualCollectibleReplacement: h.previewReplacement, replaceDecember28ClaimsWithAnnualCollectible: h.replaceClaims, saveConfig: h.save, applyPreset: h.applyPreset, refreshTournamentBindings: h.refreshBindings } }));
const { GET, PUT } = await import("./route");
const request = (body: unknown) => new Request("https://example.test/api/admin/advent/2026", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("admin Advent 2026 controls", () => {
  beforeEach(() => {
    h.actor.mockReset().mockResolvedValue({ id: "admin-1", role: "admin" });
    h.config.mockReset(); h.overview.mockReset().mockResolvedValue({ claims: [], audit: [], opensByDay: [] }); h.previewReplacement.mockReset().mockResolvedValue({ total: 0, replaceable: 0, preservedUsed: 0, other: 0 }); h.replaceClaims.mockReset(); h.save.mockReset(); h.applyPreset.mockReset(); h.refreshBindings.mockReset();
  });
  it("requires a global admin and exposes settings, opens, and audit history", async () => {
    h.actor.mockRejectedValueOnce(new ForbiddenActionError());
    expect((await GET()).status).toBe(403);
    h.config.mockResolvedValue({ enabled: false, days: [] });
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ config: { enabled: false }, claims: [], audit: [], opensByDay: [], annualCollectibleReplacement: { total: 0, replaceable: 0 } });
    expect(h.actor).toHaveBeenLastCalledWith(["admin"]);
  });
  it("validates all days before writing and stores the actor plus audit action", async () => {
    const config = { ...DEFAULT_ADVENT_2026_CONFIG, enabled: false };
    expect((await PUT(request({ config: { enabled: true, days: [] } }) as never)).status).toBe(400);
    expect(h.save).not.toHaveBeenCalled();
    h.config.mockResolvedValue(config);
    const response = await PUT(request({ config, action: "enable" }) as never);
    expect(response.status).toBe(200);
    expect(h.save).toHaveBeenCalledWith("admin-1", { ...config, enabled: true }, "enable");
  });
  it("applies disable server-side even when a stale client submits enabled=true", async () => {
    const config = { ...DEFAULT_ADVENT_2026_CONFIG, enabled: true };
    h.config.mockResolvedValue(config);
    const response = await PUT(request({ config, action: "disable" }) as never);
    expect(response.status).toBe(200);
    expect(h.save).toHaveBeenCalledWith("admin-1", { ...config, enabled: false }, "disable");
  });
  it("publishes only titled schedule entries in one audited admin save", async () => {
    const config = structuredClone(DEFAULT_ADVENT_2026_CONFIG);
    config.days[0] = { ...config.days[0], title: "RERAISE WRAPPED 2026" };
    config.days[1] = { ...config.days[1], title: "Клубный день", description: "День клуба", gifts: [{ id: "tea", type: "free_tea", title: "Чай", description: "Предъявить в клубе", imageUrl: "", active: true, weight: 4, maxIssues: 8, estimatedCost: 0, maxDiscount: null, validDays: 30, eventCode: "" }] };
    h.config.mockResolvedValue(config);
    const response = await PUT(request({ config, action: "publish_ready_days" }) as never);
    expect(response.status).toBe(200);
    const saved = h.save.mock.calls[0][1] as Advent2026Config;
    expect(saved.days.filter((day) => day.published).map((day) => day.day)).toEqual([22, 23]);
    expect(h.save).toHaveBeenCalledWith("admin-1", saved, "publish_ready_days");
  });
  it("applies the server-owned full preset with one explicit admin action", async () => {
    const config = { ...DEFAULT_ADVENT_2026_CONFIG, enabled: true };
    h.applyPreset.mockResolvedValue(config);
    const response = await PUT(request({ action: "apply_preset" }) as never);
    expect(response.status).toBe(200);
    expect(h.applyPreset).toHaveBeenCalledWith("admin-1");
    expect(await response.json()).toMatchObject({ config: { enabled: true } });
  });
  it("refreshes only approved tournament bindings through the existing admin role", async () => {
    const config = { ...DEFAULT_ADVENT_2026_CONFIG, enabled: true, distributionVersion: 2 as const, tournamentBindingVersion: 1 as const };
    h.refreshBindings.mockResolvedValue(config);
    const response = await PUT(request({ action: "refresh_tournament_bindings" }) as never);
    expect(response.status).toBe(200);
    expect(h.refreshBindings).toHaveBeenCalledWith("admin-1");
    expect(await response.json()).toMatchObject({ config: { enabled: true, distributionVersion: 2, tournamentBindingVersion: 1 } });
    expect(h.applyPreset).not.toHaveBeenCalled();
    expect(h.save).not.toHaveBeenCalled();
  });
  it("replaces only the expected number of unused December 28 claims and returns a fresh preview", async () => {
    h.replaceClaims.mockResolvedValue({ replaced: 3, preservedUsed: 2 });
    h.previewReplacement.mockResolvedValue({ total: 5, replaceable: 0, preservedUsed: 2, other: 3 });
    const response = await PUT(request({ action: "replace_december_28_collectible_claims", expectedCount: 3 }) as never);
    expect(response.status).toBe(200);
    expect(h.replaceClaims).toHaveBeenCalledWith("admin-1", 3);
    expect(await response.json()).toMatchObject({ replacement: { replaced: 3, preservedUsed: 2 }, annualCollectibleReplacement: { replaceable: 0, preservedUsed: 2 } });
  });
  it("rejects an invalid replacement count without calling the repository", async () => {
    const response = await PUT(request({ action: "replace_december_28_collectible_claims", expectedCount: -1 }) as never);
    expect(response.status).toBe(400);
    expect(h.replaceClaims).not.toHaveBeenCalled();
  });
});
