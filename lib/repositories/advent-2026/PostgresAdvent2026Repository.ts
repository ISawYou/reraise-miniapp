import "server-only";

import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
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
    const rows = await db.select({ id: results.id }).from(results).innerJoin(tournaments, eq(results.tournamentId, tournaments.id))
      .where(and(eq(results.playerId, playerId), eq(tournaments.status, "completed"), gte(tournaments.startAt, bounds.start), lt(tournaments.startAt, bounds.end))).limit(1);
    return rows.length > 0;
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
      if (existing) return existing;

      const eligible = door.contentType === "memorial_trophy"
        ? (await tx.select({ id: results.id }).from(results).innerJoin(tournaments, eq(results.tournamentId, tournaments.id))
          .where(and(eq(results.playerId, playerId), eq(tournaments.status, "completed"), gte(tournaments.startAt, advent2026CalendarYearBoundsUtc().start), lt(tournaments.startAt, advent2026CalendarYearBoundsUtc().end))).limit(1)).length > 0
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
