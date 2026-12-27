import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { and, eq, inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import * as schema from "@/lib/db/schema";
import type { db as Database } from "@/lib/db";
import { DEFAULT_ADVENT_2026_CONFIG, ADVENT_2026_SETTING_KEY, RERAISE_2026_COLLECTIBLE_DAY, withReraise2026CollectibleDay, type Advent2026Config } from "@/config/advent-2026";
import { ADVENT_2026_CAMPAIGN_PRESET } from "@/config/advent-2026-preset";

const url = process.env.RERAISE_ADVENT_TEST_DATABASE_URL;
if (url) {
  const parsed = new URL(url);
  if (process.env.ADVENT_DISPOSABLE_DATABASE !== "true" || !["localhost", "127.0.0.1"].includes(parsed.hostname) || parsed.pathname !== "/reraise") {
    throw new Error("Advent integration tests require the explicit disposable localhost PostgreSQL database");
  }
}
const h = vi.hoisted(() => ({ db: null as unknown as typeof Database }));
vi.mock("@/lib/db", () => ({ db: new Proxy({}, { get(_target, key) { const value = Reflect.get(h.db, key); return typeof value === "function" ? value.bind(h.db) : value; } }) }));
const { PostgresAdvent2026Repository, Advent2026DoorClosedError } = await import("../PostgresAdvent2026Repository");
const { getAdvent2026Calendar } = await import("@/features/advent-2026");
const repo = new PostgresAdvent2026Repository();
const p1 = randomUUID(), p2 = randomUUID(), admin = randomUUID(), cutoffPlayer = randomUUID(), afterCutoffPlayer = randomUUID(), mergedPlayer = randomUUID(), tournament = randomUUID();
let client: ReturnType<typeof postgres>;

function campaign(enabled = true): Advent2026Config {
  return {
    enabled,
    days: DEFAULT_ADVENT_2026_CONFIG.days.map((day) => day.day === 22
      ? { ...day, published: true, title: "Wrapped sample", description: "Personal story" }
      : day.day >= 23
      ? { ...day, published: true, title: day.day === 30 ? "RERAISE 2026" : "Клубный подарок", contentType: day.day === 30 ? "memorial_trophy" as const : "message" as const, gifts: [{ id: `gift_${day.day}`, type: "free_tea", title: "Чай клуба", description: "Предъявить сотруднику", imageUrl: "", active: true, weight: 1, maxIssues: null, estimatedCost: 100, maxDiscount: null, validDays: 30, eventCode: "" }] }
        : day),
  };
}

describe.runIf(!!url)("Advent 2026 durable claims on disposable PostgreSQL", () => {
  beforeAll(async () => {
    client = postgres(url!, { max: 12, onnotice: () => {} });
    h.db = drizzle(client, { schema });
    await h.db.insert(schema.players).values([
      { id: p1, displayName: "Synthetic Advent 1", createdAt: new Date("2026-12-31T20:59:59.999Z") },
      { id: p2, displayName: "Synthetic Advent 2", createdAt: new Date("2026-12-28T12:00:00.000Z") },
      { id: admin, displayName: "Synthetic Admin", role: "admin", isBlocked: true, createdAt: new Date("2026-12-28T12:00:00.000Z") },
      { id: cutoffPlayer, displayName: "Synthetic At Cutoff", role: "operator", createdAt: new Date("2026-12-31T21:00:00.000Z") },
      { id: afterCutoffPlayer, displayName: "Synthetic After Cutoff", createdAt: new Date("2026-12-31T21:00:00.001Z") },
      { id: mergedPlayer, displayName: "Synthetic Merged", mergedIntoPlayerId: p1, mergedAt: new Date("2026-12-28T12:00:00.000Z"), createdAt: new Date("2026-12-28T12:00:00.000Z") },
    ]);
    await h.db.insert(schema.tournaments).values({ id: tournament, title: "Synthetic completed tournament", startAt: new Date("2026-06-10T16:00:00Z"), maxPlayers: 40, kind: "free", status: "completed", tournamentType: "classic" });
    await h.db.insert(schema.results).values({ tournamentId: tournament, playerId: p1, place: 1, ratingPoints: 10, arrived: true });
  });
  beforeEach(async () => {
    // The database completion guard is intentionally active for completed
    // tournaments. Reopen this synthetic fixture before removing its
    // dependent attendance rows; each test can then set the state it needs.
    await h.db.update(schema.tournaments).set({ status: "open" }).where(eq(schema.tournaments.id, tournament));
    await h.db.delete(schema.advent2026AdminAudit);
    await h.db.delete(schema.advent2026Claims);
    await h.db.delete(schema.tournamentLateRegistration).where(eq(schema.tournamentLateRegistration.tournamentId, tournament));
    await h.db.delete(schema.tournamentAttendance).where(eq(schema.tournamentAttendance.tournamentId, tournament));
    await h.db.delete(schema.tournamentRebuyState).where(eq(schema.tournamentRebuyState.tournamentId, tournament));
    await h.db.delete(schema.registrations).where(eq(schema.registrations.tournamentId, tournament));
    await h.db.delete(schema.results).where(eq(schema.results.playerId, p2));
    await h.db.update(schema.tournaments).set({ status: "completed", lateRegistrationEndsAt: null }).where(eq(schema.tournaments.id, tournament));
    await h.db.delete(schema.appSettings).where(eq(schema.appSettings.key, ADVENT_2026_SETTING_KEY));
    await h.db.insert(schema.appSettings).values({ key: ADVENT_2026_SETTING_KEY, value: campaign() });
  });
  afterAll(async () => {
    if (!client) return;
    await h.db.delete(schema.advent2026AdminAudit);
    await h.db.delete(schema.advent2026Claims);
    await h.db.delete(schema.tournaments).where(eq(schema.tournaments.id, tournament));
    await h.db.delete(schema.players).where(eq(schema.players.id, p1));
    await h.db.delete(schema.players).where(eq(schema.players.id, p2));
    await h.db.delete(schema.players).where(eq(schema.players.id, admin));
    await h.db.delete(schema.players).where(inArray(schema.players.id, [cutoffPlayer, afterCutoffPlayer, mergedPlayer]));
    await client.end({ timeout: 3 });
  });

  it("serializes concurrent claims into one durable gift receipt and repeated opens replay the original", async () => {
    const now = new Date("2026-12-21T21:05:00Z");
    const [left, right] = await Promise.all([repo.claim(p1, 22, now), repo.claim(p1, 22, now)]);
    expect(left.id).toBe(right.id);
    expect(left.rewardSnapshot).toMatchObject({ title: "Wrapped sample", targetUrl: "/wrapped/2026" });
    const updated = campaign();
    updated.days[0] = { ...updated.days[0], title: "Edited after opening" };
    await h.db.update(schema.appSettings).set({ value: updated }).where(eq(schema.appSettings.key, ADVENT_2026_SETTING_KEY));
    const repeated = await repo.claim(p1, 22, new Date("2026-12-23T12:00:00Z"));
    expect(repeated.id).toBe(left.id);
    expect(repeated.rewardSnapshot).toMatchObject({ title: "Wrapped sample" });
    expect(await h.db.select().from(schema.advent2026Claims)).toHaveLength(1);
  });

  it("rejects future and expired doors and does not create claims", async () => {
    await expect(repo.claim(p1, 30, new Date("2026-12-23T12:00:00Z"))).rejects.toBeInstanceOf(Advent2026DoorClosedError);
    await expect(repo.claim(p1, 22, new Date("2026-12-31T21:00:00Z"))).rejects.toBeInstanceOf(Advent2026DoorClosedError);
    expect(await h.db.select().from(schema.advent2026Claims)).toHaveLength(0);
  });

  it("opens the annual medal door as an idempotent presentation without issuing another achievement", async () => {
    const now = new Date("2026-12-28T12:05:00.000Z");
    const [first, repeated] = await Promise.all([repo.claim(p2, 28, now), repo.claim(p2, 28, now)]);
    expect(first.id).toBe(repeated.id);
    expect(first).toMatchObject({ day: 28, status: "used", redemptionCode: null, rewardGranted: true, rewardSnapshot: { itemCode: "reraise_2026", contentType: "annual_collectible", targetUrl: `/players/${p2}` } });
    expect(await h.db.select().from(schema.advent2026Claims).where(and(eq(schema.advent2026Claims.playerId, p2), eq(schema.advent2026Claims.day, 28)))).toHaveLength(1);
    expect(await h.db.select().from(schema.playerAchievements).where(and(eq(schema.playerAchievements.playerId, p2), eq(schema.playerAchievements.achievementCode, "reraise_2026")))).toHaveLength(1);
  });

  it("awards one permanent collectible to canonical accounts before the strict Moscow cutoff, independent of history or role", async () => {
    const rows = await h.db.select({ playerId: schema.playerAchievements.playerId, completedAt: schema.playerAchievements.completedAt, currentValue: schema.playerAchievements.currentValue })
      .from(schema.playerAchievements)
      .where(and(eq(schema.playerAchievements.achievementCode, "reraise_2026"), inArray(schema.playerAchievements.playerId, [p1, p2, admin, cutoffPlayer, afterCutoffPlayer, mergedPlayer])));
    const byPlayer = new Map(rows.map((row) => [row.playerId, row]));
    expect(byPlayer.get(p1)).toMatchObject({ currentValue: 1 });
    expect(byPlayer.get(p2)).toMatchObject({ currentValue: 1 }); // no tournament history
    expect(byPlayer.get(admin)).toMatchObject({ currentValue: 1 }); // blocked, but still a real account
    expect(byPlayer.has(cutoffPlayer)).toBe(false); // exactly 00:00 Moscow is exclusive
    expect(byPlayer.has(afterCutoffPlayer)).toBe(false);
    expect(byPlayer.has(mergedPlayer)).toBe(false);

    // Re-running the migration's idempotent backfill statement leaves each
    // account with exactly one completed row and preserves the first date.
    const before = byPlayer.get(p1)?.completedAt?.toISOString();
    await client`INSERT INTO public.player_achievements (player_id, achievement_code, current_value, completed_at, updated_at)
      SELECT player.id, 'reraise_2026', 1, player.created_at, statement_timestamp()
      FROM public.players AS player
      WHERE player.id = ${p1}::uuid AND player.merged_into_player_id IS NULL
        AND player.created_at < TIMESTAMPTZ '2026-12-31 21:00:00+00'
      ON CONFLICT (player_id, achievement_code) DO UPDATE
        SET current_value = GREATEST(public.player_achievements.current_value, EXCLUDED.current_value),
            completed_at = COALESCE(public.player_achievements.completed_at, EXCLUDED.completed_at),
            updated_at = statement_timestamp()`;
    const replayRows = await h.db.select().from(schema.playerAchievements)
      .where(and(eq(schema.playerAchievements.playerId, p1), eq(schema.playerAchievements.achievementCode, "reraise_2026")));
    expect(replayRows).toHaveLength(1);
    expect(replayRows[0].completedAt?.toISOString()).toBe(before);
  });

  it("replaces only unused December 28 gifts atomically and preserves redeemed gifts plus audit history", async () => {
    const openedAt = new Date("2026-12-28T12:00:00.000Z");
    const [available, expired, used] = await h.db.insert(schema.advent2026Claims).values([
      { playerId: p1, day: 28, openedAt, rewardSnapshot: { day: 28, giftType: "free_coffee", title: "Coffee", giftId: "coffee" }, redemptionCode: "RR28-AVAILABLE", status: "available", estimatedCost: 200 },
      { playerId: p2, day: 28, openedAt, rewardSnapshot: { day: 28, giftType: "free_tea", title: "Tea", giftId: "tea" }, redemptionCode: "RR28-EXPIRED", status: "expired", expiredAt: new Date("2026-12-28T18:00:00.000Z"), estimatedCost: 100 },
      { playerId: admin, day: 28, openedAt, rewardSnapshot: { day: 28, giftType: "free_soft_drink", title: "Drink", giftId: "drink" }, redemptionCode: "RR28-USED", status: "used", usedAt: new Date("2026-12-28T16:00:00.000Z"), usedBy: admin, estimatedCost: 250 },
    ]).returning();
    const outside = await h.db.insert(schema.advent2026Claims).values([
      { playerId: cutoffPlayer, day: 27, openedAt, rewardSnapshot: { giftType: "free_tea", title: "Other day" }, redemptionCode: "RR27-KEEP", status: "available" },
      { playerId: afterCutoffPlayer, day: 29, openedAt: new Date("2026-12-29T12:00:00.000Z"), rewardSnapshot: { giftType: "free_tea", title: "Other day" }, redemptionCode: "RR29-KEEP", status: "available" },
    ]).returning();
    const preview = await repo.previewDecember28AnnualCollectibleReplacement();
    expect(preview).toEqual({ total: 3, replaceable: 2, preservedUsed: 1, other: 0 });

    await expect(repo.replaceDecember28ClaimsWithAnnualCollectible(admin, 1)).rejects.toThrow("Количество неиспользованных подарков изменилось");
    expect((await h.db.select().from(schema.advent2026Claims).where(eq(schema.advent2026Claims.id, available.id)))[0].redemptionCode).toBe("RR28-AVAILABLE");

    const result = await repo.replaceDecember28ClaimsWithAnnualCollectible(admin, 2);
    expect(result).toEqual({ replaced: 2, preservedUsed: 1 });
    for (const original of [available, expired]) {
      const [claim] = await h.db.select().from(schema.advent2026Claims).where(eq(schema.advent2026Claims.id, original.id));
      expect(claim).toMatchObject({ status: "expired", redemptionCode: null, estimatedCost: 0, rewardSnapshot: { itemCode: "reraise_2026", contentType: "annual_collectible", granted: true } });
      expect(claim.rewardSnapshot).not.toHaveProperty("giftType");
      await expect(repo.redeemGiftClaim(claim.id, admin, openedAt)).rejects.toThrow();
    }
    const calendar = await getAdvent2026Calendar(p1, openedAt);
    expect(calendar.doors.find((door) => door.day === 28)).toMatchObject({ state: "opened", gift: { itemCode: "reraise_2026", title: "РЕРЕЙЗ 2026", status: "used", redemptionCode: null } });
    expect(calendar.history.find((item) => item.day === 28)?.rewardSnapshot).toMatchObject({ itemCode: "reraise_2026", title: "РЕРЕЙЗ 2026", redemptionCode: null });
    const [preserved] = await h.db.select().from(schema.advent2026Claims).where(eq(schema.advent2026Claims.id, used.id));
    expect(preserved).toMatchObject({ status: "used", redemptionCode: "RR28-USED", estimatedCost: 250 });
    expect(preserved.usedAt).toEqual(used.usedAt);
    expect(await h.db.select().from(schema.advent2026Claims).where(inArray(schema.advent2026Claims.id, outside.map((claim) => claim.id)))).toHaveLength(2);

    const audits = await h.db.select().from(schema.advent2026AdminAudit).where(eq(schema.advent2026AdminAudit.actorId, admin));
    expect(audits).toHaveLength(2);
    expect(audits.map((row) => row.beforeState)).toEqual(expect.arrayContaining([
      expect.objectContaining({ redemptionCode: "RR28-AVAILABLE" }),
      expect.objectContaining({ redemptionCode: "RR28-EXPIRED" }),
    ]));
    expect(await repo.previewDecember28AnnualCollectibleReplacement()).toEqual({ total: 3, replaceable: 0, preservedUsed: 1, other: 2 });
    expect(await repo.replaceDecember28ClaimsWithAnnualCollectible(admin, 0)).toEqual({ replaced: 0, preservedUsed: 1 });
    expect((await h.db.select().from(schema.advent2026AdminAudit).where(eq(schema.advent2026AdminAudit.actorId, admin)))).toHaveLength(2);
  });

  it("serializes staff redemption against the 28 December replacement without reviving or losing a claim", async () => {
    const [claim] = await h.db.insert(schema.advent2026Claims).values({
      playerId: p1,
      day: 28,
      openedAt: new Date("2026-12-28T12:00:00.000Z"),
      rewardSnapshot: { day: 28, giftType: "free_coffee", title: "Coffee" },
      redemptionCode: "RR28-RACE",
      status: "available",
      estimatedCost: 200,
    }).returning();
    const outcomes = await Promise.allSettled([
      repo.replaceDecember28ClaimsWithAnnualCollectible(admin, 1),
      repo.redeemGiftClaim(claim.id, admin, new Date("2026-12-28T18:00:00.000Z")),
    ]);
    const [finalClaim] = await h.db.select().from(schema.advent2026Claims).where(eq(schema.advent2026Claims.id, claim.id));
    expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
    expect(
      (finalClaim.status === "expired" && finalClaim.redemptionCode === null && (finalClaim.rewardSnapshot as Record<string, unknown>).itemCode === "reraise_2026") ||
      (finalClaim.status === "used" && finalClaim.redemptionCode === "RR28-RACE"),
    ).toBe(true);
  });

  it("issues the memorial item only for a valid finalized 2026 result and stores an immutable separate award", async () => {
    const now = new Date("2026-12-29T21:05:00Z");
    const eligible = await repo.claim(p1, 30, now);
    const ineligible = await repo.claim(p2, 30, now);
    expect(eligible.rewardGranted).toBe(true);
    expect(eligible.rewardSnapshot).toMatchObject({ giftType: "free_tea", memorialAwardGranted: true, redemptionCode: expect.stringMatching(/^RR26-/) });
    expect(ineligible.rewardGranted).toBe(true);
    expect(ineligible.memorialAwardGranted).toBe(false);
    expect(await h.db.select().from(schema.results)).toHaveLength(1);
    expect((await h.db.select().from(schema.tournaments).where(eq(schema.tournaments.id, tournament)))[0].status).toBe("completed");
    expect(await repo.getGrantedMemorialAwards(p1)).toMatchObject([{ itemCode: "reraise-2026-memorial", title: "Памятная награда RERAISE 2026" }]);
  });

  it("matches Wrapped participation semantics and promotes the existing claim after canonical result correction", async () => {
    const now = new Date("2026-12-29T21:05:00Z");
    await h.db.insert(schema.results).values({ tournamentId: tournament, playerId: p2, place: 2, ratingPoints: 20, arrived: false });
    const initial = await repo.claim(p2, 30, now);
    expect(initial.rewardGranted).toBe(true);
    expect(initial.memorialAwardGranted).toBe(false);
    expect(await repo.getGrantedMemorialAwards(p2)).toEqual([]);

    // Wrapped accepts arrived=true or its legacy NULL + positive-points
    // fallback. A corrected false -> NULL result now makes this receipt eligible.
    await h.db.update(schema.results).set({ arrived: null }).where(eq(schema.results.playerId, p2));
    expect(await repo.getGrantedMemorialAwards(p2)).toMatchObject([{ itemCode: "reraise-2026-memorial" }]);
    const replay = await repo.claim(p2, 30, new Date("2026-12-30T12:00:00Z"));
    expect(replay.id).toBe(initial.id);
    expect(replay.rewardGranted).toBe(true);
    expect(replay.memorialAwardGranted).toBe(true);
    expect(await h.db.select().from(schema.advent2026Claims).where(eq(schema.advent2026Claims.playerId, p2))).toHaveLength(1);
    expect(await repo.getGrantedMemorialAwards(p2)).toMatchObject([{ itemCode: "reraise-2026-memorial" }]);
  });

  it("promotes the same opened receipt when the tournament is finalized later", async () => {
    await h.db.insert(schema.results).values({ tournamentId: tournament, playerId: p2, place: 2, ratingPoints: 20, arrived: true });
    await h.db.update(schema.tournaments).set({ status: "open" }).where(eq(schema.tournaments.id, tournament));
    const pending = await repo.claim(p2, 30, new Date("2026-12-29T21:05:00Z"));
    expect(pending.rewardGranted).toBe(true);
    expect(pending.memorialAwardGranted).toBe(false);

    await h.db.update(schema.tournaments).set({ status: "completed" }).where(eq(schema.tournaments.id, tournament));
    const finalized = await repo.claim(p2, 30, new Date("2026-12-30T12:00:00Z"));
    expect(finalized.id).toBe(pending.id);
    expect(finalized.memorialAwardGranted).toBe(true);
    expect(await h.db.select().from(schema.advent2026Claims).where(eq(schema.advent2026Claims.playerId, p2))).toHaveLength(1);
  });

  it("serializes physical gift caps and gives a digital fallback to the next player", async () => {
    const limited = campaign();
    const day = limited.days.find((item) => item.day === 23)!;
    day.dailyBudget = 100;
    day.gifts[0].maxIssues = 1;
    await h.db.update(schema.appSettings).set({ value: limited }).where(eq(schema.appSettings.key, ADVENT_2026_SETTING_KEY));
    const now = new Date("2026-12-22T21:05:00Z");
    const outcomes = await Promise.allSettled([repo.claim(p1, 23, now), repo.claim(p2, 23, now)]);
    expect(outcomes.filter((result) => result.status === "fulfilled")).toHaveLength(2);
    expect(outcomes.filter((result) => result.status === "rejected")).toHaveLength(0);
    const rows = await h.db.select().from(schema.advent2026Claims).where(eq(schema.advent2026Claims.day, 23));
    const giftTypes = rows.map((row) => (row.rewardSnapshot as Record<string, unknown>).giftType);
    expect(rows).toHaveLength(2);
    expect(giftTypes.filter((type) => type === "free_tea")).toHaveLength(1);
    expect(giftTypes.filter((type) => type === "digital_surprise")).toHaveLength(1);
    expect(rows.reduce((sum, row) => sum + row.estimatedCost, 0)).toBe(100);
  });

  it("v2 always draws a real gift and filters an ineligible tournament bonus", async () => {
    const config = structuredClone(ADVENT_2026_CAMPAIGN_PRESET);
    const day = config.days.find((item) => item.day === 23)!;
    const tea = day.gifts.find((gift) => gift.type === "free_tea")!;
    const stack = day.gifts.find((gift) => gift.type === "stack_5000")!;
    day.gifts = [
      { ...tea, active: true, weight: 8, maxIssues: null },
      { ...stack, active: true, weight: 40, eventCode: tournament },
    ];
    await h.db.update(schema.appSettings).set({ value: config }).where(eq(schema.appSettings.key, ADVENT_2026_SETTING_KEY));

    const now = new Date("2026-12-22T21:05:00Z");
    const [left, repeated] = await Promise.all([repo.claim(p1, 23, now), repo.claim(p1, 23, now)]);
    const right = await repo.claim(p2, 23, now);
    expect(repeated.id).toBe(left.id);
    expect(left.rewardSnapshot).toMatchObject({ giftType: "free_tea", granted: true, redemptionCode: expect.stringMatching(/^RR26-/) });
    expect(right.rewardSnapshot).toMatchObject({ giftType: "free_tea", granted: true, redemptionCode: expect.stringMatching(/^RR26-/) });
    const rows = await h.db.select().from(schema.advent2026Claims).where(eq(schema.advent2026Claims.day, 23));
    expect(rows).toHaveLength(2);
    expect(rows.filter((row) => row.playerId === p1)).toHaveLength(1);
    expect(rows.some((row) => (row.rewardSnapshot as Record<string, unknown>).giftType === "digital_surprise")).toBe(false);
    expect((await h.db.select().from(schema.tournaments).where(eq(schema.tournaments.id, tournament)))[0].status).toBe("completed");
  });

  it("binds a tournament gift by the same Moscow date and freezes its real target in the claim", async () => {
    const config = structuredClone(ADVENT_2026_CAMPAIGN_PRESET);
    const day = config.days.find((item) => item.day === 23)!;
    const reentry = day.gifts.find((gift) => gift.type === "free_reentry")!;
    const tea = day.gifts.find((gift) => gift.type === "free_tea")!;
    day.gifts = [
      { ...reentry, active: true, weight: 100000, eventCode: "" },
      { ...tea, active: true, weight: 1, eventCode: "" },
    ];
    await h.db.update(schema.appSettings).set({ value: config }).where(eq(schema.appSettings.key, ADVENT_2026_SETTING_KEY));
    await h.db.update(schema.tournaments).set({ status: "open", kind: "free", tournamentType: "classic", maxReEntries: null, reentryFeeRub: null, startAt: new Date("2026-12-23T16:00:00Z") }).where(eq(schema.tournaments.id, tournament));
    const before = (await h.db.select().from(schema.tournaments).where(eq(schema.tournaments.id, tournament)))[0];

    const claims = await Promise.all([p1, p2].map((playerId) => repo.claim(playerId, 23, new Date("2026-12-23T10:00:00Z"))));
    const claim = claims.find((item) => (item.rewardSnapshot as Record<string, unknown>).giftType === "free_reentry");
    expect(claim).toBeDefined();
    if (!claim) throw new Error("Synthetic re-entry result was not selected");

    expect(claim.rewardSnapshot).toMatchObject({
      giftType: "free_reentry",
      tournamentId: tournament,
      tournamentTitle: "Synthetic completed tournament",
      tournamentStartAt: "2026-12-23T16:00:00.000Z",
      redemptionCode: expect.stringMatching(/^RR26-/),
    });
    expect((claim.rewardSnapshot as Record<string, unknown>).description).toContain("23 декабря 2026 г. в 19:00 МСК");
    expect((await h.db.select().from(schema.tournaments).where(eq(schema.tournaments.id, tournament)))[0]).toEqual(before);
  });

  it("does not bind a door to another date and keeps a guaranteed ordinary gift", async () => {
    const config = structuredClone(ADVENT_2026_CAMPAIGN_PRESET);
    const day = config.days.find((item) => item.day === 23)!;
    day.gifts = day.gifts.map((gift) => ({ ...gift, active: gift.type === "free_tea" || gift.type === "stack_5000", weight: gift.type === "free_tea" ? 8 : gift.type === "stack_5000" ? 40 : 0, eventCode: "" }));
    await h.db.update(schema.appSettings).set({ value: config }).where(eq(schema.appSettings.key, ADVENT_2026_SETTING_KEY));
    await h.db.update(schema.tournaments).set({ status: "open", kind: "free", tournamentType: "classic", startAt: new Date("2026-12-24T16:00:00Z") }).where(eq(schema.tournaments.id, tournament));

    const claim = await repo.claim(p1, 23, new Date("2026-12-23T10:00:00Z"));

    expect(claim.rewardSnapshot).toMatchObject({ giftType: "free_tea", granted: true });
    expect((claim.rewardSnapshot as Record<string, unknown>).tournamentId).toBeUndefined();
  });

  it("keeps a door open with a zero-cost digital surprise when its gift budget is exhausted", async () => {
    const limited = campaign();
    limited.days.find((item) => item.day === 23)!.dailyBudget = 0;
    await h.db.update(schema.appSettings).set({ value: limited }).where(eq(schema.appSettings.key, ADVENT_2026_SETTING_KEY));
    const now = new Date("2026-12-22T21:05:00Z");
    const [first, repeated] = await Promise.all([repo.claim(p1, 23, now), repo.claim(p1, 23, now)]);
    expect(first.id).toBe(repeated.id);
    expect(first).toMatchObject({ rewardGranted: true, estimatedCost: 0, rewardSnapshot: { giftType: "digital_surprise", title: "Тёплый сюрприз RERAISE", imageUrl: "/advent/gifts/digital-surprise.svg" } });
    expect(first.redemptionCode).toBeNull();
    expect(await h.db.select().from(schema.advent2026Claims).where(eq(schema.advent2026Claims.playerId, p1))).toHaveLength(1);
  });

  it("preserves the day 30 memorial eligibility when the physical-gift pool is exhausted", async () => {
    const limited = campaign();
    limited.days.find((item) => item.day === 30)!.dailyBudget = 0;
    await h.db.update(schema.appSettings).set({ value: limited }).where(eq(schema.appSettings.key, ADVENT_2026_SETTING_KEY));
    const claim = await repo.claim(p1, 30, new Date("2026-12-29T21:05:00Z"));
    expect(claim).toMatchObject({ rewardGranted: true, memorialAwardGranted: true, estimatedCost: 0, rewardSnapshot: { giftType: "digital_surprise", memorialAwardGranted: true } });
  });

  it("tracks expiry and atomically audits one staff redemption", async () => {
    const limited = campaign();
    limited.days.find((item) => item.day === 23)!.gifts[0].validDays = 1;
    await h.db.update(schema.appSettings).set({ value: limited }).where(eq(schema.appSettings.key, ADVENT_2026_SETTING_KEY));
    const claim = await repo.claim(p1, 23, new Date("2026-12-22T21:05:00Z"));
    await expect(repo.redeemGiftClaim(claim.id, admin, new Date("2026-12-24T00:00:00Z"))).rejects.toThrow("Срок действия");
    const expired = (await h.db.select().from(schema.advent2026Claims).where(eq(schema.advent2026Claims.id, claim.id)))[0];
    expect(expired.status).toBe("expired");

    const fresh = await repo.claim(p2, 23, new Date("2026-12-22T21:05:00Z"));
    const attempts = await Promise.allSettled([repo.redeemGiftClaim(fresh.id, admin, new Date("2026-12-23T12:00:00Z")), repo.redeemGiftClaim(fresh.id, admin, new Date("2026-12-23T12:00:00Z"))]);
    expect(attempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(1);
    expect(attempts.filter((attempt) => attempt.status === "rejected")).toHaveLength(1);
    expect(attempts.find((attempt) => attempt.status === "fulfilled")?.status === "fulfilled" && attempts.find((attempt) => attempt.status === "fulfilled")?.value.status).toBe("used");
    const overview = await repo.getAdminOverview();
    expect(overview.audit.some((row) => row.action === "redeem_gift")).toBe(true);
  });

  it("keeps ordinary bar gifts available for 30 days and expires them after the configured deadline", async () => {
    const issuedAt = new Date("2026-12-22T21:05:00Z");
    const claim = await repo.claim(p1, 23, issuedAt);
    const expiresAt = new Date(issuedAt.getTime() + 30 * 24 * 60 * 60 * 1000);
    expect(claim.rewardSnapshot).toMatchObject({ giftType: "free_tea", validUntil: expiresAt.toISOString() });
    const [withinTerm] = await repo.getClaims(p1, new Date(expiresAt.getTime() - 1));
    expect(withinTerm.status).toBe("available");
    const [afterTerm] = await repo.getClaims(p1, new Date(expiresAt.getTime() + 1));
    expect(afterTerm.status).toBe("expired");
  });

  it("redeems a tournament bonus only against its exact compatible tournament once", async () => {
    await h.db.update(schema.tournaments).set({ status: "open", kind: "paid", tournamentType: "classic", maxReEntries: 1, reentryFeeRub: 1500, startAt: new Date("2026-12-24T16:00:00Z") }).where(eq(schema.tournaments.id, tournament));
    const [claim] = await h.db.insert(schema.advent2026Claims).values({
      playerId: p1,
      day: 23,
      rewardSnapshot: { day: 23, giftType: "free_reentry", tournamentId: tournament, eventCode: tournament, title: "Бесплатный re-entry", validUntil: "2027-01-21T00:00:00.000Z" },
      redemptionCode: "RR26-BOUND00001",
      openedAt: new Date("2026-12-23T09:00:00Z"),
    }).returning();
    const before = (await h.db.select().from(schema.tournaments).where(eq(schema.tournaments.id, tournament)))[0];
    await expect(repo.redeemGiftClaim(claim.id, admin, new Date("2026-12-23T12:00:00Z"), p2)).rejects.toThrow("только для указанного турнира");
    const redeemed = await repo.redeemGiftClaim(claim.id, admin, new Date("2026-12-23T12:00:00Z"), tournament);
    expect(redeemed.status).toBe("used");
    await expect(repo.redeemGiftClaim(claim.id, admin, new Date("2026-12-23T12:01:00Z"), tournament)).rejects.toThrow("уже был использован");
    expect((await h.db.select().from(schema.tournaments).where(eq(schema.tournaments.id, tournament)))[0]).toEqual(before);
  });

  it("keeps an old tournament gift usable across midnight and legacy validUntil while the exact tournament remains open", async () => {
    await h.db.update(schema.tournaments).set({ status: "open", kind: "paid", tournamentType: "classic", maxReEntries: 1, reentryFeeRub: 1500, startAt: new Date("2026-12-23T16:00:00Z") }).where(eq(schema.tournaments.id, tournament));
    const [claim] = await h.db.insert(schema.advent2026Claims).values({
      playerId: p1,
      day: 23,
      rewardSnapshot: { day: 23, giftType: "free_reentry", tournamentId: tournament, eventCode: tournament, tournamentTitle: "CLASSIC 23.12.2026", tournamentStartAt: "2026-12-23T16:00:00.000Z", title: "Бесплатный re-entry", validUntil: "2026-12-24T00:00:00.000Z" },
      redemptionCode: "RR26-LEGACYBOUND1",
      status: "expired",
      expiredAt: new Date("2026-12-24T00:01:00Z"),
      openedAt: new Date("2026-12-23T09:00:00Z"),
    }).returning();
    const afterMidnight = new Date("2026-12-24T00:05:00Z");
    const [visible] = await repo.getClaims(p1, afterMidnight);
    expect(visible).toMatchObject({ id: claim.id, status: "available", redemptionAvailability: { available: true, reason: null } });
    expect((await h.db.select().from(schema.advent2026Claims).where(eq(schema.advent2026Claims.id, claim.id)))[0]).toMatchObject({ status: "expired", redemptionCode: "RR26-LEGACYBOUND1" });
    const redeemed = await repo.redeemGiftClaim(claim.id, admin, afterMidnight, tournament);
    expect(redeemed).toMatchObject({ id: claim.id, status: "used", redemptionCode: "RR26-LEGACYBOUND1" });
  });

  it("does not offer an unused tournament gift after completion and explains why", async () => {
    const claim = await createLateTournamentGift("stack_5000", { initialStackTaken: false });
    await h.db.update(schema.tournaments).set({ status: "completed" }).where(eq(schema.tournaments.id, tournament));
    const [visible] = await repo.getClaims(p1, redemptionNow);
    expect(visible).toMatchObject({ status: "available", redemptionAvailability: { available: false, reason: "Срок действия истёк — турнир завершён." } });
    await expect(repo.redeemGiftClaim(claim.id, admin, redemptionNow, tournament)).rejects.toThrow("Срок действия истёк — турнир завершён");
  });

  it("keeps a closed or cancelled tournament gift visibly unavailable without a redemption path", async () => {
    const claim = await createLateTournamentGift("free_reentry", { kind: "paid" });
    await h.db.update(schema.tournaments).set({ status: "closed" }).where(eq(schema.tournaments.id, tournament));
    const [visible] = await repo.getClaims(p1, redemptionNow);
    expect(visible).toMatchObject({ status: "available", redemptionAvailability: { available: false, reason: "Турнир закрыт — этот подарок больше нельзя применить." } });
    await expect(repo.redeemGiftClaim(claim.id, admin, redemptionNow, tournament)).rejects.toThrow("Турнир закрыт");
  });

  it("stores no calendar expiry for a newly issued bound tournament gift", async () => {
    await h.db.update(schema.tournaments).set({ status: "open", kind: "free", tournamentType: "classic", startingStack: 50000, startAt: new Date("2026-12-23T16:00:00Z") }).where(eq(schema.tournaments.id, tournament));
    const next = campaign();
    next.distributionVersion = 2;
    next.tournamentBindingVersion = 1;
    next.days = next.days.map((day) => ({
      ...day,
      dailyBudget: null,
      contentType: day.day === 30 ? "message" : day.contentType,
      gifts: day.gifts.map((gift) => ({ ...gift, maxIssues: null })),
    }));
    const door = next.days.find((day) => day.day === 23)!;
    const tea = door.gifts.find((gift) => gift.type === "free_tea")!;
    door.gifts = [
      { id: "stack_day_23", type: "stack_5000", title: "+5 000 фишек", description: "Бонус к стеку", imageUrl: "", active: true, weight: 1, maxIssues: null, estimatedCost: 0, maxDiscount: null, validDays: 1, eventCode: tournament },
      { ...tea, active: true, weight: 1, maxIssues: null },
    ];
    await h.db.update(schema.appSettings).set({ value: next }).where(eq(schema.appSettings.key, ADVENT_2026_SETTING_KEY));
    // This test checks the durable tournament-bound snapshot, not probability.
    const deterministicRepo = new PostgresAdvent2026Repository(() => 0);
    const claim = await deterministicRepo.claim(p1, 23, new Date("2026-12-23T09:00:00Z"));
    expect(claim.rewardSnapshot).toMatchObject({ giftType: "stack_5000", tournamentId: tournament, validUntil: null });
  });

  // Keep the seat-eligibility fixture in the open interval used by the real
  // PostgreSQL registration trigger, regardless of the CI runner's date.
  const redemptionNow = new Date(Date.now() + 60_000);
  async function createLateTournamentGift(
    giftType: "stack_5000" | "stack_10000" | "free_entry" | "free_reentry",
    options: { arrived?: boolean; registrationStatus?: string; initialStackTaken?: boolean; kind?: "free" | "paid" } = {},
  ) {
    const kind = options.kind ?? (giftType === "free_entry" || giftType === "free_reentry" ? "paid" : "free");
    await h.db.update(schema.tournaments).set({
      status: "open",
      kind,
      tournamentType: "classic",
      startingStack: 50000,
      maxReEntries: 1,
      reentryFeeRub: 1500,
      startAt: new Date(redemptionNow.getTime() - 60 * 60 * 1000),
      lateRegistrationEndsAt: new Date(redemptionNow.getTime() + 60 * 60 * 1000),
    }).where(eq(schema.tournaments.id, tournament));
    await h.db.insert(schema.registrations).values({ tournamentId: tournament, playerId: p1, status: options.registrationStatus ?? "registered" });
    await h.db.insert(schema.tournamentAttendance).values({ tournamentId: tournament, playerId: p1, arrived: options.arrived ?? true, arrivedAt: options.arrived === false ? null : redemptionNow });
    if (options.initialStackTaken !== undefined) {
      await h.db.insert(schema.tournamentRebuyState).values({ tournamentId: tournament, playerId: p1, rebuys: options.initialStackTaken ? 1 : 0, addons: 0 });
    }
    const [claim] = await h.db.insert(schema.advent2026Claims).values({
      playerId: p1,
      day: 23,
      rewardSnapshot: { day: 23, giftType, tournamentId: tournament, eventCode: tournament, tournamentTitle: "CLASSIC 23.12.2026", title: giftType, validUntil: "2027-01-21T00:00:00.000Z" },
      redemptionCode: "RR26-STACK000001",
      openedAt: new Date("2026-12-23T08:00:00Z"),
    }).returning();
    return claim;
  }

  it.each(["stack_5000", "stack_10000", "free_entry"] as const)("allows %s after start while Late Registration is open and the arrived player has not taken the initial stack", async (giftType) => {
    const claim = await createLateTournamentGift(giftType, { initialStackTaken: false });
    const redeemed = await repo.redeemGiftClaim(claim.id, admin, redemptionNow, tournament);
    expect(redeemed).toMatchObject({ id: claim.id, redemptionCode: claim.redemptionCode, status: "used", clockSyncStatus: giftType.startsWith("stack_") ? "pending" : "not_required" });
    expect(await h.db.select().from(schema.advent2026Claims)).toHaveLength(1);
  });

  it.each(["stack_5000", "stack_10000"] as const)("opening %s creates no Poker Clock accounting state", async (giftType) => {
    const claim = await createLateTournamentGift(giftType, { initialStackTaken: false });
    expect(claim).toMatchObject({ status: "available", clockSyncStatus: "not_required", clockSyncMode: null, clockSyncedAt: null });
  });

  it("keeps entry gifts closed after the late-registration deadline and canonical manual close snapshot", async () => {
    const deadlineExpired = await createLateTournamentGift("free_entry", { initialStackTaken: false });
    await h.db.update(schema.tournaments).set({ lateRegistrationEndsAt: new Date(redemptionNow.getTime() - 1000) }).where(eq(schema.tournaments.id, tournament));
    await expect(repo.redeemGiftClaim(deadlineExpired.id, admin, redemptionNow, tournament)).rejects.toThrow("Поздняя регистрация");
    expect((await h.db.select().from(schema.advent2026Claims).where(eq(schema.advent2026Claims.id, deadlineExpired.id)))[0].status).toBe("available");

    await h.db.delete(schema.advent2026Claims);
    const [claim] = await h.db.insert(schema.advent2026Claims).values({ playerId: p1, day: 23, rewardSnapshot: { giftType: "free_entry", tournamentId: tournament, validUntil: "2027-01-21T00:00:00.000Z" }, redemptionCode: "RR26-STACK000002" }).returning();
    await h.db.update(schema.tournaments).set({ lateRegistrationEndsAt: new Date(redemptionNow.getTime() + 60 * 60 * 1000) }).where(eq(schema.tournaments.id, tournament));
    await h.db.insert(schema.tournamentLateRegistration).values({ tournamentId: tournament, arrivedPlayersCount: 1, initialStacksCount: 0, totalEntriesCount: 1, rebuysCount: 0, addonsCount: 0, tournamentType: "classic", ratingFormulaVersion: "v2", ratingPlaces: [] });
    await expect(repo.redeemGiftClaim(claim.id, admin, redemptionNow, tournament)).rejects.toThrow("Поздняя регистрация");
  });

  it.each([
    ["stack_5000", "deadline"],
    ["stack_5000", "close-snapshot"],
    ["stack_10000", "deadline"],
    ["stack_10000", "close-snapshot"],
  ] as const)("applies %s after the player took the initial stack and Late Registration closed by %s", async (giftType, closeMode) => {
    const claim = await createLateTournamentGift(giftType, { initialStackTaken: true });
    if (closeMode === "deadline") {
      await h.db.update(schema.tournaments).set({ lateRegistrationEndsAt: new Date(redemptionNow.getTime() - 1000) }).where(eq(schema.tournaments.id, tournament));
    } else {
      await h.db.insert(schema.tournamentLateRegistration).values({ tournamentId: tournament, arrivedPlayersCount: 1, initialStacksCount: 1, totalEntriesCount: 1, rebuysCount: 0, addonsCount: 0, tournamentType: "classic", ratingFormulaVersion: "v2", ratingPlaces: [] });
    }

    const [availableAfterClose] = await repo.getClaims(p1, redemptionNow);
    expect(availableAfterClose.redemptionAvailability).toMatchObject({ available: true, reason: null });

    const redeemed = await repo.redeemGiftClaim(claim.id, admin, redemptionNow, tournament);
    expect(redeemed).toMatchObject({ status: "used", clockSyncStatus: "pending", clockSyncMode: "apply" });
    expect(await repo.getStackBonusClockSyncClaim(claim.id)).toMatchObject({ amount: giftType === "stack_5000" ? 5000 : 10000, accountingMode: "apply", tournamentId: tournament });
  });

  it("keeps free entry restricted after the player's initial stack is confirmed", async () => {
    const claim = await createLateTournamentGift("free_entry", { initialStackTaken: true });
    await expect(repo.redeemGiftClaim(claim.id, admin, redemptionNow, tournament)).rejects.toThrow("Первоначальный стек");
    expect((await h.db.select().from(schema.advent2026Claims).where(eq(schema.advent2026Claims.id, claim.id)))[0].status).toBe("available");
  });

  it.each([
    { arrived: false, registrationStatus: "registered", initialStackTaken: false, message: "фактическое прибытие" },
    { arrived: true, registrationStatus: "waitlist", initialStackTaken: false, message: "не допущен" },
  ])("fails closed when the player is not registered and present ($message)", async (options) => {
    const claim = await createLateTournamentGift("stack_5000", options);
    await expect(repo.redeemGiftClaim(claim.id, admin, redemptionNow, tournament)).rejects.toThrow(options.message);
    expect((await h.db.select().from(schema.advent2026Claims).where(eq(schema.advent2026Claims.id, claim.id)))[0].status).toBe("available");
  });

  it("allows explicit already-accounted confirmation for a physically applied stack claim after initial seating", async () => {
    const claim = await createLateTournamentGift("stack_5000", { initialStackTaken: true });
    const confirmed = await repo.redeemGiftClaim(claim.id, admin, redemptionNow, tournament, true);
    expect(confirmed).toMatchObject({ id: claim.id, redemptionCode: claim.redemptionCode, status: "used", clockSyncStatus: "pending", clockSyncMode: "already_accounted" });
    expect(await h.db.select().from(schema.advent2026Claims)).toHaveLength(1);
    expect(await h.db.select().from(schema.advent2026AdminAudit).where(eq(schema.advent2026AdminAudit.action, "confirm_previously_applied_stack_bonus"))).toHaveLength(1);
    await expect(repo.redeemGiftClaim(claim.id, admin, redemptionNow, tournament, true)).rejects.toThrow("уже был использован");
    expect(await h.db.select().from(schema.advent2026Claims)).toHaveLength(1);
  });

  it("serializes concurrent late stack-bonus confirmation and does not create another claim or code", async () => {
    const claim = await createLateTournamentGift("stack_10000", { initialStackTaken: false });
    const attempts = await Promise.allSettled([
      repo.redeemGiftClaim(claim.id, admin, redemptionNow, tournament),
      repo.redeemGiftClaim(claim.id, admin, redemptionNow, tournament),
    ]);
    expect(attempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(1);
    expect(attempts.filter((attempt) => attempt.status === "rejected")).toHaveLength(1);
    expect((await h.db.select().from(schema.advent2026Claims)).map((row) => ({ id: row.id, code: row.redemptionCode, status: row.status, clockSyncStatus: row.clockSyncStatus }))).toEqual([{ id: claim.id, code: claim.redemptionCode, status: "used", clockSyncStatus: "pending" }]);
  });

  it.each([["stack_5000", 5000], ["stack_10000", 10000]] as const)("keeps +%s durable and allows retrying only Clock accounting after an outage", async (giftType, amount) => {
    const claim = await createLateTournamentGift(giftType, { initialStackTaken: false });
    const redeemed = await repo.redeemGiftClaim(claim.id, admin, redemptionNow, tournament);
    expect(redeemed.clockSyncStatus).toBe("pending");
    const sync = await repo.getStackBonusClockSyncClaim(claim.id);
    expect(sync).toMatchObject({ claimId: claim.id, playerId: p1, tournamentId: tournament, amount, accountingMode: "apply", status: "pending" });

    const failed = await repo.recordStackBonusClockSyncResult(claim.id, admin, { status: "failed", reason: "timeout" }, redemptionNow);
    expect(failed).toMatchObject({ status: "used", clockSyncStatus: "failed", clockSyncError: "timeout", clockSyncedAt: null });
    const retried = await repo.getStackBonusClockSyncClaim(claim.id);
    expect(retried.status).toBe("failed");
    const synced = await repo.recordStackBonusClockSyncResult(claim.id, admin, { status: "synced", accountedAmount: amount }, new Date(redemptionNow.getTime() + 1000));
    expect(synced).toMatchObject({ status: "used", clockSyncStatus: "synced", clockSyncError: null, clockSyncMode: "apply" });
    const replay = await repo.recordStackBonusClockSyncResult(claim.id, admin, { status: "failed", reason: "late_failure" });
    expect(replay.clockSyncStatus).toBe("synced");
    expect(await h.db.select().from(schema.advent2026Claims)).toHaveLength(1);
    expect(await h.db.select().from(schema.advent2026AdminAudit).where(eq(schema.advent2026AdminAudit.action, "poker_clock_stack_bonus_sync_succeeded"))).toHaveLength(1);
  });

  it("records a previously counted stack bonus without requesting additional chips", async () => {
    const claim = await createLateTournamentGift("stack_5000", { initialStackTaken: true });
    const redeemed = await repo.redeemGiftClaim(claim.id, admin, redemptionNow, tournament, true);
    expect(redeemed).toMatchObject({ status: "used", clockSyncStatus: "pending", clockSyncMode: "already_accounted" });
    expect(await repo.getStackBonusClockSyncClaim(claim.id)).toMatchObject({ amount: 5000, accountingMode: "already_accounted" });
    const synced = await repo.recordStackBonusClockSyncResult(claim.id, admin, { status: "synced", accountedAmount: 0 }, redemptionNow);
    expect(synced.clockSyncStatus).toBe("synced");
    expect(synced.clockSyncMode).toBe("already_accounted");
  });

  it("requires one explicit, idempotent mode choice for an old used claim", async () => {
    const claim = await createLateTournamentGift("stack_10000", { initialStackTaken: true });
    await h.db.update(schema.advent2026Claims).set({ status: "used", usedAt: redemptionNow, usedBy: admin }).where(eq(schema.advent2026Claims.id, claim.id));
    const prepared = await repo.prepareLegacyUsedStackBonusClockSync(claim.id, admin, "already_accounted");
    expect(prepared).toMatchObject({ status: "used", clockSyncStatus: "pending", clockSyncMode: "already_accounted" });
    const repeat = await repo.prepareLegacyUsedStackBonusClockSync(claim.id, admin, "already_accounted");
    expect(repeat.clockSyncMode).toBe("already_accounted");
    await expect(repo.prepareLegacyUsedStackBonusClockSync(claim.id, admin, "apply")).rejects.toThrow("уже выбран режим");
    const synced = await repo.recordStackBonusClockSyncResult(claim.id, admin, { status: "synced", accountedAmount: 0 }, redemptionNow);
    expect(synced.clockSyncStatus).toBe("synced");
    expect(await h.db.select().from(schema.advent2026Claims)).toHaveLength(1);
  });

  it("rejects a tournament that is no longer open even if its late-registration deadline is in the future", async () => {
    const claim = await createLateTournamentGift("stack_5000", { initialStackTaken: false });
    await h.db.update(schema.tournaments).set({ status: "closed" }).where(eq(schema.tournaments.id, tournament));
    await expect(repo.redeemGiftClaim(claim.id, admin, redemptionNow, tournament)).rejects.toThrow("Турнир закрыт");
  });

  it("expires available gift snapshots when the player calendar is read", async () => {
    const limited = campaign();
    limited.days.find((item) => item.day === 23)!.gifts[0].validDays = 1;
    await h.db.update(schema.appSettings).set({ value: limited }).where(eq(schema.appSettings.key, ADVENT_2026_SETTING_KEY));
    await repo.claim(p1, 23, new Date("2026-12-22T21:05:00Z"));
    const claims = await repo.getClaims(p1, new Date("2026-12-24T00:00:00Z"));
    expect(claims.find((row) => row.day === 23)?.status).toBe("expired");
    expect((await h.db.select().from(schema.advent2026Claims)).every((row) => row.status === "expired")).toBe(true);
  });

  it("audits campaign edits transactionally without adding claims", async () => {
    const next = campaign(false);
    await repo.saveConfig(admin, next, "disable");
    expect(await repo.getConfig()).toEqual(withReraise2026CollectibleDay(next));
    const overview = await repo.getAdminOverview();
    expect(overview.audit).toHaveLength(1);
    expect(overview.audit[0]).toMatchObject({ actorId: admin, action: "disable", afterState: withReraise2026CollectibleDay(next) });
    expect((await repo.getConfig()).days.find((day) => day.day === 28)).toEqual(expect.objectContaining(RERAISE_2026_COLLECTIBLE_DAY));
    expect(overview.claims).toHaveLength(0);
    expect(overview.giftCounts).toEqual({});
    expect(overview.eligibleTournaments).toEqual([]);
  });

  it("applies the v2 preset while preserving Wrapped and every immutable claim snapshot", async () => {
    const before = structuredClone(DEFAULT_ADVENT_2026_CONFIG);
    before.days[0] = { ...before.days[0], published: true, title: "Already published Wrapped" };
    before.days[1] = { ...before.days[1], published: false, title: "Existing claimed door" };
    before.days[3] = { ...before.days[3], description: "Owner's saved draft" };
    await h.db.update(schema.appSettings).set({ value: before }).where(eq(schema.appSettings.key, ADVENT_2026_SETTING_KEY));
    const [existingClaim] = await h.db.insert(schema.advent2026Claims).values({
      playerId: p1,
      day: 23,
      rewardSnapshot: { day: 23, giftType: "free_tea", title: "Already issued tea", validUntil: "2027-01-21T00:00:00.000Z" },
      redemptionCode: "RR26-IMMUTABLE1",
      openedAt: new Date("2026-12-22T21:05:00Z"),
    }).returning();

    const applied = await repo.applyPreset(admin);
    expect(applied.enabled).toBe(true);
    expect(applied.days.find((day) => day.day === 22)).toEqual(before.days[0]);
    expect(applied.distributionVersion).toBe(2);
    expect(applied.days.find((day) => day.day === 23)).toMatchObject({ published: true, title: "Праздничный подарок · 23 декабря", dailyBudget: null });
    expect(applied.days.find((day) => day.day === 24)).toMatchObject({ published: true, title: "Праздничный подарок · 24 декабря" });
    expect(applied.days.find((day) => day.day === 25)).toMatchObject({ published: true, title: "Праздничный подарок · 25 декабря" });
    expect(applied.days.find((day) => day.day === 28)).toMatchObject(RERAISE_2026_COLLECTIBLE_DAY);
    const [claimAfter] = await h.db.select().from(schema.advent2026Claims).where(eq(schema.advent2026Claims.id, existingClaim.id));
    expect(claimAfter).toEqual(existingClaim);
    const audit = await h.db.select().from(schema.advent2026AdminAudit);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actorId: admin, action: "apply_campaign_preset", afterState: applied });
  });

  it("refreshes only future tournament bindings and leaves every existing claim unchanged", async () => {
    const current = structuredClone(ADVENT_2026_CAMPAIGN_PRESET);
    current.days[0] = { ...current.days[0], published: true, title: "The existing Wrapped title" };
    await h.db.update(schema.appSettings).set({ value: current }).where(eq(schema.appSettings.key, ADVENT_2026_SETTING_KEY));
    await h.db.update(schema.tournaments).set({ status: "open", kind: "free", tournamentType: "classic", startAt: new Date("2026-12-23T16:00:00Z") }).where(eq(schema.tournaments.id, tournament));
    const [existingClaim] = await h.db.insert(schema.advent2026Claims).values({ playerId: p1, day: 23, rewardSnapshot: { day: 23, giftType: "free_tea", title: "Already issued", redemptionCode: "RR26-KEEP000001" }, redemptionCode: "RR26-KEEP000001", openedAt: new Date("2026-12-23T09:00:00Z") }).returning();

    const refreshed = await repo.refreshTournamentBindings(admin, new Date("2026-12-23T10:00:00Z"));

    expect(refreshed).toMatchObject({ enabled: true, distributionVersion: 2, tournamentBindingVersion: 1 });
    expect(refreshed.days[0]).toEqual(current.days[0]);
    expect(refreshed.days.find((day) => day.day === 23)?.gifts.find((gift) => gift.type === "stack_5000")).toMatchObject({ active: true, eventCode: tournament });
    const [claimAfter] = await h.db.select().from(schema.advent2026Claims).where(eq(schema.advent2026Claims.id, existingClaim.id));
    expect(claimAfter).toEqual(existingClaim);
    const audit = await h.db.select().from(schema.advent2026AdminAudit);
    expect(audit.at(-1)).toMatchObject({ actorId: admin, action: "refresh_tournament_bindings", afterState: refreshed });
  });
});
