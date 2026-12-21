import "server-only";

import { and, desc, eq, gt, gte, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { advent2026AdminAudit, advent2026Claims, appSettings, players, results, tournaments } from "@/lib/db/schema";
import { ADVENT_2026_SETTING_KEY, DEFAULT_ADVENT_2026_CONFIG, validateAdvent2026Config, type Advent2026Config, type Advent2026DayNumber } from "@/config/advent-2026";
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

  async getClaims(playerId: string) {
    return db.select({ day: advent2026Claims.day, rewardSnapshot: advent2026Claims.rewardSnapshot, rewardGranted: advent2026Claims.rewardGranted, openedAt: advent2026Claims.openedAt })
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
      if (!claim || (claim.rewardSnapshot as { contentType?: string }).contentType !== "memorial_trophy") return [];

      let current = claim;
      if (!current.rewardGranted) {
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
          const rewardSnapshot: Record<string, unknown> = { ...(claim.rewardSnapshot as Record<string, unknown>), granted: true, grantedAt: new Date().toISOString() };
          delete rewardSnapshot.unavailableReason;
          const [promoted] = await tx.update(advent2026Claims).set({ rewardGranted: true, rewardSnapshot })
            .where(and(eq(advent2026Claims.id, claim.id), eq(advent2026Claims.rewardGranted, false))).returning();
          current = promoted ?? claim;
        }
      }

      if (!current.rewardGranted) return [];
      const snapshot = current.rewardSnapshot as Record<string, unknown>;
      return [{
        itemCode: String(snapshot.itemCode ?? "reraise-2026-memorial"),
        title: String(snapshot.title ?? "Памятная награда RERAISE 2026"),
        description: String(snapshot.description ?? ""),
        imageUrl: String(snapshot.imageUrl ?? ""),
        receivedAt: String(snapshot.grantedAt ?? current.openedAt.toISOString()),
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
        if (day !== 30 || existing.rewardGranted || (existing.rewardSnapshot as { contentType?: string }).contentType !== "memorial_trophy") return existing;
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
        if (!eligible) return existing;
        const rewardSnapshot: Record<string, unknown> = { ...(existing.rewardSnapshot as Record<string, unknown>), granted: true, grantedAt: now.toISOString() };
        delete rewardSnapshot.unavailableReason;
        const [promoted] = await tx.update(advent2026Claims).set({ rewardGranted: true, rewardSnapshot })
          .where(and(eq(advent2026Claims.id, existing.id), eq(advent2026Claims.rewardGranted, false))).returning();
        return promoted ?? existing;
      }

      const eligible = door.contentType === "memorial_trophy"
        ? (await tx.select({ id: results.id }).from(results).innerJoin(tournaments, eq(results.tournamentId, tournaments.id)).innerJoin(players, eq(results.playerId, players.id))
          .where(and(
            eq(results.playerId, playerId),
            eq(players.isBlocked, false),
            isNull(players.mergedIntoPlayerId),
            eq(tournaments.status, "completed"),
            gte(tournaments.startAt, advent2026CalendarYearBoundsUtc().start),
            lt(tournaments.startAt, advent2026CalendarYearBoundsUtc().end),
            or(eq(results.arrived, true), and(isNull(results.arrived), gt(results.ratingPoints, 0))),
          )).limit(1)).length > 0
        : true;
      const rewardSnapshot = {
        day: door.day,
        title: door.title,
        description: door.description,
        imageUrl: door.imageUrl,
        contentType: door.contentType,
        targetUrl: door.targetUrl,
        itemCode: door.itemCode,
        message: door.message,
        granted: eligible,
        ...(eligible ? { grantedAt: now.toISOString() } : {}),
        ...(door.contentType === "memorial_trophy" && !eligible ? { unavailableReason: "Для получения нужен минимум один завершённый турнир 2026 года" } : {}),
      };
      const [inserted] = await tx.insert(advent2026Claims).values({ playerId, day, rewardSnapshot, rewardGranted: eligible, openedAt: now }).onConflictDoNothing().returning();
      if (inserted) return inserted;
      const [raced] = await tx.select().from(advent2026Claims).where(and(eq(advent2026Claims.playerId, playerId), eq(advent2026Claims.day, day))).limit(1);
      if (!raced) throw new Error("Advent claim disappeared after conflict");
      return raced;
    }, { isolationLevel: "read committed" });
  }

  async getAdminOverview() {
    const claims = await db.select({ playerId: advent2026Claims.playerId, playerName: players.displayName, day: advent2026Claims.day, rewardSnapshot: advent2026Claims.rewardSnapshot, rewardGranted: advent2026Claims.rewardGranted, openedAt: advent2026Claims.openedAt })
      .from(advent2026Claims).innerJoin(players, eq(advent2026Claims.playerId, players.id)).orderBy(desc(advent2026Claims.openedAt)).limit(100);
    const audit = await db.select({ action: advent2026AdminAudit.action, actorId: advent2026AdminAudit.actorId, createdAt: advent2026AdminAudit.createdAt, afterState: advent2026AdminAudit.afterState })
      .from(advent2026AdminAudit).orderBy(desc(advent2026AdminAudit.createdAt)).limit(50);
    const opensByDay = await db.select({ day: advent2026Claims.day, count: sql<number>`count(*)::int` }).from(advent2026Claims).groupBy(advent2026Claims.day);
    return { claims, audit, opensByDay };
  }
}

export const advent2026Repository = new PostgresAdvent2026Repository();
