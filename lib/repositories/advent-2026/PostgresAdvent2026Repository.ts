import "server-only";

import { randomInt, randomUUID } from "node:crypto";
import { and, desc, eq, gt, gte, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { advent2026AdminAudit, advent2026Claims, appSettings, players, results, tournaments } from "@/lib/db/schema";
import { ADVENT_2026_SETTING_KEY, DEFAULT_ADVENT_2026_CONFIG, validateAdvent2026Config, type Advent2026Config, type Advent2026DayNumber, type Advent2026Gift } from "@/config/advent-2026";
import { ADVENT_2026_CAMPAIGN_PRESET } from "@/config/advent-2026-preset";
import { ADVENT_2026_CLAIM_END_UTC, advent2026CalendarYearBoundsUtc, advent2026DoorStartUtc } from "@/lib/advent-2026-time";

export class Advent2026UnavailableError extends Error {}
export class Advent2026DoorClosedError extends Error {}

function safeConfig(value: unknown): Advent2026Config {
  return validateAdvent2026Config(value) ?? DEFAULT_ADVENT_2026_CONFIG;
}

export class PostgresAdvent2026Repository {
  async getConfig(): Promise<Advent2026Config> {
    const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, ADVENT_2026_SETTING_KEY)).limit(1);
    return row ? safeConfig(row.value) : DEFAULT_ADVENT_2026_CONFIG;
  }

  async saveConfig(actorId: string, next: Advent2026Config, action: string): Promise<void> {
    await db.transaction(async (tx) => {
      await tx.insert(appSettings).values({ key: ADVENT_2026_SETTING_KEY, value: DEFAULT_ADVENT_2026_CONFIG }).onConflictDoNothing({ target: appSettings.key });
      const [row] = await tx.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, ADVENT_2026_SETTING_KEY)).for("update");
      const before = safeConfig(row?.value);
      await tx.update(appSettings).set({ value: next, updatedAt: new Date() }).where(eq(appSettings.key, ADVENT_2026_SETTING_KEY));
      await tx.insert(advent2026AdminAudit).values({ actorId, action, beforeState: before, afterState: next });
    }, { isolationLevel: "read committed" });
  }

  /**
   * Apply the campaign atomically while preserving every day already
   * published or referenced by an immutable player claim. Claims are never
   * updated. claim() takes the same app_settings row lock, so it cannot race
   * with this preserve check.
   */
  async applyPreset(actorId: string): Promise<Advent2026Config> {
    return db.transaction(async (tx) => {
      await tx.insert(appSettings).values({ key: ADVENT_2026_SETTING_KEY, value: DEFAULT_ADVENT_2026_CONFIG }).onConflictDoNothing({ target: appSettings.key });
      const [row] = await tx.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, ADVENT_2026_SETTING_KEY)).for("update");
      const before = safeConfig(row?.value);
      const claimedDays = await tx.select({ day: advent2026Claims.day }).from(advent2026Claims).groupBy(advent2026Claims.day);
      const claimed = new Set(claimedDays.map((item) => item.day));
      const currentDays = new Map(before.days.map((day) => [day.day, day]));
      const next: Advent2026Config = {
        enabled: true,
        days: ADVENT_2026_CAMPAIGN_PRESET.days.map((day) => {
          const current = currentDays.get(day.day);
          const defaultDay = DEFAULT_ADVENT_2026_CONFIG.days.find((item) => item.day === day.day)!;
          const hasOwnerDraft = Boolean(current && (
            (current.title.trim() && current.title !== defaultDay.title) || current.description.trim() || current.imageUrl ||
            current.targetUrl !== defaultDay.targetUrl || current.itemCode !== defaultDay.itemCode || current.message ||
            current.gifts.length > 0 || current.dailyBudget !== defaultDay.dailyBudget
          ));
          return current && (current.published || claimed.has(day.day) || hasOwnerDraft) ? current : day;
        }),
      };
      await tx.update(appSettings).set({ value: next, updatedAt: new Date() }).where(eq(appSettings.key, ADVENT_2026_SETTING_KEY));
      await tx.insert(advent2026AdminAudit).values({ actorId, action: "apply_campaign_preset", beforeState: before, afterState: next });
      return next;
    }, { isolationLevel: "read committed" });
  }

  async getClaims(playerId: string, now = new Date()) {
    await db.update(advent2026Claims).set({ status: "expired", expiredAt: now })
      .where(and(eq(advent2026Claims.playerId, playerId), eq(advent2026Claims.status, "available"), sql`(${advent2026Claims.rewardSnapshot}->>'validUntil')::timestamptz <= ${now.toISOString()}::timestamptz`));
    return db.select({ day: advent2026Claims.day, rewardSnapshot: advent2026Claims.rewardSnapshot, rewardGranted: advent2026Claims.rewardGranted, status: advent2026Claims.status, redemptionCode: advent2026Claims.redemptionCode, usedAt: advent2026Claims.usedAt, openedAt: advent2026Claims.openedAt })
      .from(advent2026Claims).where(eq(advent2026Claims.playerId, playerId)).orderBy(advent2026Claims.day);
  }

  async hasValidFinalizedTournament2026(playerId: string): Promise<boolean> {
    const bounds = advent2026CalendarYearBoundsUtc();
    const rows = await db.select({ id: results.id }).from(results).innerJoin(tournaments, eq(results.tournamentId, tournaments.id)).innerJoin(players, eq(results.playerId, players.id))
      .where(and(
        eq(results.playerId, playerId),
        eq(players.isBlocked, false),
        isNull(players.mergedIntoPlayerId),
        eq(tournaments.status, "completed"),
        gte(tournaments.startAt, bounds.start),
        lt(tournaments.startAt, bounds.end),
        or(eq(results.arrived, true), and(isNull(results.arrived), gt(results.ratingPoints, 0))),
      )).limit(1);
    return rows.length > 0;
  }

  /**
   * Read-repair for a door opened before its tournament result was finalized.
   * The original claim remains the same row and is promoted at most once when
   * the canonical Wrapped participation rule later becomes true.
   */
  async getGrantedMemorialAwards(playerId: string) {
    return db.transaction(async (tx) => {
      const [claim] = await tx.select().from(advent2026Claims)
        .where(and(eq(advent2026Claims.playerId, playerId), eq(advent2026Claims.day, 30)))
        .for("update").limit(1);
      if (!claim) return [];

      let current = claim;
      if (!current.memorialAwardGranted) {
        const bounds = advent2026CalendarYearBoundsUtc();
        const [eligible] = await tx.select({ id: results.id }).from(results).innerJoin(tournaments, eq(results.tournamentId, tournaments.id)).innerJoin(players, eq(results.playerId, players.id))
          .where(and(
            eq(results.playerId, playerId),
            eq(players.isBlocked, false),
            isNull(players.mergedIntoPlayerId),
            eq(tournaments.status, "completed"),
            gte(tournaments.startAt, bounds.start),
            lt(tournaments.startAt, bounds.end),
            or(eq(results.arrived, true), and(isNull(results.arrived), gt(results.ratingPoints, 0))),
          )).limit(1);
        if (eligible) {
          const [promoted] = await tx.update(advent2026Claims).set({ memorialAwardGranted: true })
            .where(and(eq(advent2026Claims.id, claim.id), eq(advent2026Claims.memorialAwardGranted, false))).returning();
          current = promoted ?? claim;
        }
      }

      if (!current.memorialAwardGranted) return [];
      return [{
        itemCode: "reraise-2026-memorial",
        title: "Памятная награда RERAISE 2026",
        description: "Ваш год в клубе.",
        imageUrl: "/advent/gifts/memorial-trophy.svg",
        receivedAt: current.openedAt.toISOString(),
      }];
    }, { isolationLevel: "read committed" });
  }

  async claim(playerId: string, day: Advent2026DayNumber, now: Date) {
    return db.transaction(async (tx) => {
      await tx.insert(appSettings).values({ key: ADVENT_2026_SETTING_KEY, value: DEFAULT_ADVENT_2026_CONFIG }).onConflictDoNothing({ target: appSettings.key });
      const [setting] = await tx.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, ADVENT_2026_SETTING_KEY)).for("update");
      const config = safeConfig(setting?.value);
      if (!config.enabled) throw new Advent2026UnavailableError("Календарь пока не открыт клубом");
      if (now >= ADVENT_2026_CLAIM_END_UTC) throw new Advent2026DoorClosedError("Период открытия календаря завершён");
      const [door] = config.days.filter((item) => item.day === day);
      if (!door?.published) throw new Advent2026UnavailableError("Подарок этого дня ещё не опубликован");
      if (now < advent2026DoorStartUtc(day)) throw new Advent2026DoorClosedError("Эта дверь откроется позже");

      const [existing] = await tx.select().from(advent2026Claims).where(and(eq(advent2026Claims.playerId, playerId), eq(advent2026Claims.day, day))).limit(1);
      if (existing) {
        if (day !== 30 || existing.memorialAwardGranted) return existing;
        const bounds = advent2026CalendarYearBoundsUtc();
        const [eligible] = await tx.select({ id: results.id }).from(results).innerJoin(tournaments, eq(results.tournamentId, tournaments.id)).innerJoin(players, eq(results.playerId, players.id))
          .where(and(eq(results.playerId, playerId), eq(players.isBlocked, false), isNull(players.mergedIntoPlayerId), eq(tournaments.status, "completed"), gte(tournaments.startAt, bounds.start), lt(tournaments.startAt, bounds.end), or(eq(results.arrived, true), and(isNull(results.arrived), gt(results.ratingPoints, 0)))))
          .limit(1);
        if (!eligible) return existing;
        const [promoted] = await tx.update(advent2026Claims).set({ memorialAwardGranted: true })
          .where(and(eq(advent2026Claims.id, existing.id), eq(advent2026Claims.memorialAwardGranted, false))).returning();
        return promoted ?? existing;
      }

      if (day === 22) {
        const [inserted] = await tx.insert(advent2026Claims).values({
          playerId, day, rewardSnapshot: { day, title: door.title, description: door.description, imageUrl: door.imageUrl, contentType: "wrapped", targetUrl: "/wrapped/2026", granted: true }, openedAt: now,
        }).onConflictDoNothing().returning();
        if (inserted) return inserted;
        const [raced] = await tx.select().from(advent2026Claims).where(and(eq(advent2026Claims.playerId, playerId), eq(advent2026Claims.day, day))).limit(1);
        if (!raced) throw new Error("Advent claim disappeared after conflict");
        return raced;
      }

      const priorClaims = await tx.select({ rewardSnapshot: advent2026Claims.rewardSnapshot, estimatedCost: advent2026Claims.estimatedCost }).from(advent2026Claims).where(eq(advent2026Claims.day, day));
      const issuedCost = priorClaims.reduce((sum, item) => sum + item.estimatedCost, 0);
      const issuedByGift = new Map<string, number>();
      for (const item of priorClaims) {
        const id = (item.rewardSnapshot as Record<string, unknown>).giftId;
        if (typeof id === "string") issuedByGift.set(id, (issuedByGift.get(id) ?? 0) + 1);
      }
      const candidates = door.gifts.filter((gift) => gift.active && gift.weight > 0 && (gift.maxIssues === null || (issuedByGift.get(gift.id) ?? 0) < gift.maxIssues)
        && (door.dailyBudget === null || issuedCost + gift.estimatedCost <= door.dailyBudget));
      const totalWeight = candidates.reduce((sum, gift) => sum + gift.weight, 0);
      if (!candidates.length || totalWeight <= 0) {
        // Depleted physical gifts and exhausted budgets must not block a door.
        // This free digital receipt is durable and idempotent by player/day.
        let memorialAwardGranted = false;
        if (day === 30) {
          const bounds = advent2026CalendarYearBoundsUtc();
          const [eligible] = await tx.select({ id: results.id }).from(results).innerJoin(tournaments, eq(results.tournamentId, tournaments.id)).innerJoin(players, eq(results.playerId, players.id))
            .where(and(eq(results.playerId, playerId), eq(players.isBlocked, false), isNull(players.mergedIntoPlayerId), eq(tournaments.status, "completed"), gte(tournaments.startAt, bounds.start), lt(tournaments.startAt, bounds.end), or(eq(results.arrived, true), and(isNull(results.arrived), gt(results.ratingPoints, 0)))))
            .limit(1);
          memorialAwardGranted = Boolean(eligible);
        }
        const [inserted] = await tx.insert(advent2026Claims).values({
          playerId, day,
          rewardSnapshot: {
            day, title: "Тёплый сюрприз RERAISE", imageUrl: "/advent/gifts/digital-surprise.svg",
            description: "Спасибо, что был с клубом в этом году. Твой новогодний сюрприз — тёплое пожелание от команды RERAISE.",
            message: "Пусть новый год принесёт хорошие решения, сильные финальные столы и побольше поводов возвращаться в клуб.",
            contentType: "digital_surprise", giftType: "digital_surprise", giftId: `digital_surprise_${day}`,
            granted: true, validUntil: null, ...(day === 30 ? { memorialAwardGranted } : {}),
          },
          rewardGranted: true, memorialAwardGranted, estimatedCost: 0, openedAt: now,
        }).onConflictDoNothing().returning();
        if (inserted) return inserted;
        const [raced] = await tx.select().from(advent2026Claims).where(and(eq(advent2026Claims.playerId, playerId), eq(advent2026Claims.day, day))).limit(1);
        if (!raced) throw new Error("Advent digital claim disappeared after conflict");
        return raced;
      }
      let choice = randomInt(totalWeight);
      let selected: Advent2026Gift = candidates[candidates.length - 1];
      for (const candidate of candidates) { choice -= candidate.weight; if (choice < 0) { selected = candidate; break; } }
      const redemptionCode = `RR26-${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`;
      const validUntil = new Date(now.getTime() + selected.validDays * 86400000).toISOString();

      let memorialAwardGranted = false;
      if (day === 30) {
        const bounds = advent2026CalendarYearBoundsUtc();
        const [eligible] = await tx.select({ id: results.id }).from(results).innerJoin(tournaments, eq(results.tournamentId, tournaments.id)).innerJoin(players, eq(results.playerId, players.id))
          .where(and(eq(results.playerId, playerId), eq(players.isBlocked, false), isNull(players.mergedIntoPlayerId), eq(tournaments.status, "completed"), gte(tournaments.startAt, bounds.start), lt(tournaments.startAt, bounds.end), or(eq(results.arrived, true), and(isNull(results.arrived), gt(results.ratingPoints, 0)))))
          .limit(1);
        memorialAwardGranted = Boolean(eligible);
      }

      const rewardSnapshot = {
        day, title: selected.title, description: selected.description, imageUrl: selected.imageUrl,
        contentType: selected.type, giftId: selected.id, giftType: selected.type, message: selected.description,
        granted: true, redemptionCode, validUntil, eventCode: selected.eventCode || null,
        maxDiscount: selected.maxDiscount, estimatedCost: selected.estimatedCost,
        ...(day === 30 ? { memorialAwardGranted } : {}),
      };
      const [inserted] = await tx.insert(advent2026Claims).values({ playerId, day, rewardSnapshot, rewardGranted: true, memorialAwardGranted, redemptionCode, estimatedCost: selected.estimatedCost, openedAt: now }).onConflictDoNothing().returning();
      if (inserted) return inserted;
      const [raced] = await tx.select().from(advent2026Claims).where(and(eq(advent2026Claims.playerId, playerId), eq(advent2026Claims.day, day))).limit(1);
      if (!raced) throw new Error("Advent claim disappeared after conflict");
      return raced;
    }, { isolationLevel: "read committed" });
  }

  async getAdminOverview() {
    const claims = await db.select({ id: advent2026Claims.id, playerId: advent2026Claims.playerId, playerName: players.displayName, day: advent2026Claims.day, rewardSnapshot: advent2026Claims.rewardSnapshot, rewardGranted: advent2026Claims.rewardGranted, redemptionCode: advent2026Claims.redemptionCode, status: advent2026Claims.status, estimatedCost: advent2026Claims.estimatedCost, usedAt: advent2026Claims.usedAt, openedAt: advent2026Claims.openedAt })
      .from(advent2026Claims).innerJoin(players, eq(advent2026Claims.playerId, players.id)).orderBy(desc(advent2026Claims.openedAt)).limit(100);
    const audit = await db.select({ action: advent2026AdminAudit.action, actorId: advent2026AdminAudit.actorId, createdAt: advent2026AdminAudit.createdAt, afterState: advent2026AdminAudit.afterState })
      .from(advent2026AdminAudit).orderBy(desc(advent2026AdminAudit.createdAt)).limit(50);
    const opensByDay = await db.select({ day: advent2026Claims.day, count: sql<number>`count(*)::int` }).from(advent2026Claims).groupBy(advent2026Claims.day);
    const costs = await db.select({ day: advent2026Claims.day, status: advent2026Claims.status, giftType: sql<string>`(${advent2026Claims.rewardSnapshot}->>'giftType')`, count: sql<number>`count(*)::int`, estimatedCost: sql<number>`coalesce(sum(${advent2026Claims.estimatedCost}),0)::int` }).from(advent2026Claims).groupBy(advent2026Claims.day, advent2026Claims.status, sql`(${advent2026Claims.rewardSnapshot}->>'giftType')`);
    return { claims, audit, opensByDay, costs };
  }

  async searchGiftClaims(query: string) {
    const trimmed = query.trim().slice(0, 100);
    if (!trimmed) return [];
    const now = new Date();
    await db.update(advent2026Claims).set({ status: "expired", expiredAt: now })
      .where(and(eq(advent2026Claims.status, "available"), sql`(${advent2026Claims.rewardSnapshot}->>'validUntil')::timestamptz <= ${now.toISOString()}::timestamptz`));
    return db.select({ id: advent2026Claims.id, playerId: advent2026Claims.playerId, playerName: players.displayName, day: advent2026Claims.day, rewardSnapshot: advent2026Claims.rewardSnapshot, redemptionCode: advent2026Claims.redemptionCode, status: advent2026Claims.status, estimatedCost: advent2026Claims.estimatedCost, usedAt: advent2026Claims.usedAt })
      .from(advent2026Claims).innerJoin(players, eq(advent2026Claims.playerId, players.id))
      .where(or(eq(advent2026Claims.redemptionCode, trimmed), sql`${players.displayName} ilike ${`%${trimmed}%`}`))
      .orderBy(desc(advent2026Claims.openedAt)).limit(50);
  }

  async redeemGiftClaim(claimId: string, actorId: string, now = new Date()) {
    const outcome = await db.transaction(async (tx) => {
      const [claim] = await tx.select().from(advent2026Claims).where(eq(advent2026Claims.id, claimId)).for("update").limit(1);
      if (!claim) throw new Advent2026UnavailableError("Подарок не найден");
      if (claim.status === "used") throw new Advent2026UnavailableError("Подарок уже был использован");
      const snapshot = claim.rewardSnapshot as Record<string, unknown>;
      if (typeof snapshot.validUntil === "string" && new Date(snapshot.validUntil) <= now) {
        const [expired] = await tx.update(advent2026Claims).set({ status: "expired", expiredAt: now }).where(and(eq(advent2026Claims.id, claimId), eq(advent2026Claims.status, "available"))).returning();
        return { expired: Boolean(expired), claim: expired ?? claim };
      }
      if (claim.status !== "available" || !claim.redemptionCode) throw new Advent2026UnavailableError("Этот подарок нельзя выдать сотрудником");
      const [used] = await tx.update(advent2026Claims).set({ status: "used", usedAt: now, usedBy: actorId }).where(and(eq(advent2026Claims.id, claimId), eq(advent2026Claims.status, "available"))).returning();
      if (!used) throw new Advent2026UnavailableError("Подарок уже был использован");
      await tx.insert(advent2026AdminAudit).values({ actorId, action: "redeem_gift", afterState: { claimId, redemptionCode: claim.redemptionCode, day: claim.day, status: "used", estimatedCost: claim.estimatedCost } });
      return { expired: false, claim: used };
    }, { isolationLevel: "read committed" });
    if (outcome.expired) throw new Advent2026UnavailableError("Срок действия подарка истёк");
    return outcome.claim;
  }
}

export const advent2026Repository = new PostgresAdvent2026Repository();
