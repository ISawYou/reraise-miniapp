import "server-only";

import { randomInt, randomUUID } from "node:crypto";
import { and, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { advent2026AdminAudit, advent2026Claims, appSettings, players, registrations, results, tournamentAttendance, tournamentLateRegistration, tournamentRebuyState, tournaments } from "@/lib/db/schema";
import { ADVENT_2026_SETTING_KEY, DEFAULT_ADVENT_2026_CONFIG, RERAISE_2026_COLLECTIBLE_CODE, RERAISE_2026_COLLECTIBLE_DAY, isAdventTournamentGiftCompatible, isAdventTournamentGiftType, validateAdvent2026Config, withReraise2026CollectibleDay, type Advent2026Config, type Advent2026DayNumber, type Advent2026Gift } from "@/config/advent-2026";
import { ADVENT_2026_CAMPAIGN_PRESET } from "@/config/advent-2026-preset";
import { ADVENT_2026_CLAIM_END_UTC, advent2026CalendarYearBoundsUtc, advent2026DoorStartUtc } from "@/lib/advent-2026-time";
import { resolveAdventDayTournamentBindings, resolveAdventGiftTournament, withOwnerApprovedAdventTerms, type AdventScheduledTournament } from "@/features/advent-2026-tournament-binding";
import { isRegistrationDeadlineElapsed } from "@/lib/registration-deadline-response";

export class Advent2026UnavailableError extends Error {}
export class Advent2026DoorClosedError extends Error {}

function renderTournamentStartAt(value: Date): string {
  return new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(value) + " МСК";
}

function safeConfig(value: unknown): Advent2026Config {
  return withReraise2026CollectibleDay(validateAdvent2026Config(value) ?? DEFAULT_ADVENT_2026_CONFIG);
}

const DECEMBER_28_START_UTC = new Date("2026-12-27T21:00:00.000Z");
const DECEMBER_29_START_UTC = new Date("2026-12-28T21:00:00.000Z");

function annualCollectibleSnapshot(playerId: string) {
  return {
    day: 28,
    title: RERAISE_2026_COLLECTIBLE_DAY.title,
    description: RERAISE_2026_COLLECTIBLE_DAY.description,
    imageUrl: RERAISE_2026_COLLECTIBLE_DAY.imageUrl,
    contentType: "annual_collectible",
    itemCode: RERAISE_2026_COLLECTIBLE_CODE,
    targetUrl: `/players/${playerId}`,
    granted: true,
  };
}

type ClaimRow = {
  id: string;
  playerId: string;
  day: number;
  rewardSnapshot: unknown;
  rewardGranted?: boolean;
  status: string;
  expiredAt: Date | null;
};

type ClaimRedemptionAvailability = { available: boolean; reason: string | null };

function giftTypeFromSnapshot(snapshot: unknown): Advent2026Gift["type"] | null {
  const giftType = (snapshot as Record<string, unknown> | null)?.giftType;
  return typeof giftType === "string" && [
    "free_tea", "free_coffee", "free_soft_drink", "bar_discount_10", "bar_discount_20", "bar_discount_30",
    "free_entry", "free_reentry", "free_addon", "stack_5000", "stack_10000", "digital_surprise",
  ].includes(giftType) ? giftType as Advent2026Gift["type"] : null;
}

function tournamentIdFromSnapshot(snapshot: unknown): string | null {
  const value = snapshot as Record<string, unknown> | null;
  const id = typeof value?.tournamentId === "string" ? value.tournamentId : typeof value?.eventCode === "string" ? value.eventCode : null;
  return id && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) ? id : null;
}

function isTournamentGiftSnapshot(snapshot: unknown): boolean {
  const giftType = giftTypeFromSnapshot(snapshot);
  return giftType !== null && isAdventTournamentGiftType(giftType);
}

function dateExpiryClause(now: Date) {
  return and(
    sql`(${advent2026Claims.rewardSnapshot}->>'validUntil')::timestamptz <= ${now.toISOString()}::timestamptz`,
    sql`coalesce(${advent2026Claims.rewardSnapshot}->>'giftType', '') NOT IN ('stack_5000', 'stack_10000', 'free_entry', 'free_reentry', 'free_addon')`,
    sql`nullif(coalesce(${advent2026Claims.rewardSnapshot}->>'tournamentId', ${advent2026Claims.rewardSnapshot}->>'eventCode', ''), '') IS NULL`,
  );
}

export class PostgresAdvent2026Repository {
  constructor(private readonly randomIndex: (max: number) => number = randomInt) {}

  private async decorateClaimAvailability<T extends ClaimRow>(claims: T[], now: Date) {
    const tournamentClaims = claims.filter((claim) => isTournamentGiftSnapshot(claim.rewardSnapshot));
    if (tournamentClaims.length === 0) {
      return claims.map((claim) => ({ ...claim, redemptionAvailability: null as ClaimRedemptionAvailability | null }));
    }

    const targetIds = [...new Set(tournamentClaims.map((claim) => tournamentIdFromSnapshot(claim.rewardSnapshot)).filter((id): id is string => id !== null))];
    const targetRows = targetIds.length ? await db.select({
      id: tournaments.id, title: tournaments.title, startAt: tournaments.startAt, lateRegistrationEndsAt: tournaments.lateRegistrationEndsAt,
      status: tournaments.status, kind: tournaments.kind, tournamentType: tournaments.tournamentType, startingStack: tournaments.startingStack,
      maxReEntries: tournaments.maxReEntries, reentryFeeRub: tournaments.reentryFeeRub, isFinal: tournaments.isFinal,
    }).from(tournaments).where(inArray(tournaments.id, targetIds)) : [];
    const targets = new Map(targetRows.map((target) => [target.id, target]));
    const lateRows = targetIds.length
      ? await db.select({ tournamentId: tournamentLateRegistration.tournamentId }).from(tournamentLateRegistration).where(inArray(tournamentLateRegistration.tournamentId, targetIds))
      : [];
    const lateRegistrationClosed = new Set(lateRows.map((row) => row.tournamentId));

    const entryClaims = tournamentClaims.filter((claim) => {
      const type = giftTypeFromSnapshot(claim.rewardSnapshot);
      return type === "stack_5000" || type === "stack_10000" || type === "free_entry";
    });
    const entryTargetIds = [...new Set(entryClaims.map((claim) => tournamentIdFromSnapshot(claim.rewardSnapshot)).filter((id): id is string => id !== null))];
    const playerIds = [...new Set(entryClaims.map((claim) => claim.playerId))];
    const registrationsByPair = new Map<string, { status: string; noShowAt: Date | null }>();
    const attendanceByPair = new Map<string, boolean>();
    const rebuysByPair = new Map<string, number>();
    const pairKey = (tournamentId: string, playerId: string) => `${tournamentId}:${playerId}`;
    if (entryTargetIds.length && playerIds.length) {
      const [registrationRows, attendanceRows, rebuyRows] = await Promise.all([
        db.select({ tournamentId: registrations.tournamentId, playerId: registrations.playerId, status: registrations.status, noShowAt: registrations.noShowAt })
          .from(registrations).where(and(inArray(registrations.tournamentId, entryTargetIds), inArray(registrations.playerId, playerIds))),
        db.select({ tournamentId: tournamentAttendance.tournamentId, playerId: tournamentAttendance.playerId, arrived: tournamentAttendance.arrived })
          .from(tournamentAttendance).where(and(inArray(tournamentAttendance.tournamentId, entryTargetIds), inArray(tournamentAttendance.playerId, playerIds))),
        db.select({ tournamentId: tournamentRebuyState.tournamentId, playerId: tournamentRebuyState.playerId, rebuys: tournamentRebuyState.rebuys })
          .from(tournamentRebuyState).where(and(inArray(tournamentRebuyState.tournamentId, entryTargetIds), inArray(tournamentRebuyState.playerId, playerIds))),
      ]);
      for (const row of registrationRows) registrationsByPair.set(pairKey(row.tournamentId, row.playerId), { status: row.status, noShowAt: row.noShowAt });
      for (const row of attendanceRows) attendanceByPair.set(pairKey(row.tournamentId, row.playerId), row.arrived);
      for (const row of rebuyRows) rebuysByPair.set(pairKey(row.tournamentId, row.playerId), row.rebuys);
    }

    return claims.map((claim) => {
      const giftType = giftTypeFromSnapshot(claim.rewardSnapshot);
      if (!giftType || !isAdventTournamentGiftType(giftType)) {
        return { ...claim, redemptionAvailability: null as ClaimRedemptionAvailability | null };
      }
      const tournamentId = tournamentIdFromSnapshot(claim.rewardSnapshot);
      const target = tournamentId ? targets.get(tournamentId) : undefined;
      let reason: string | null = null;
      if (!tournamentId || !target) reason = "Не удалось подтвердить состояние привязанного турнира. Обратись к администратору.";
      else if (target.status === "completed") reason = "Срок действия истёк — турнир завершён.";
      else if (target.status === "closed") reason = "Турнир закрыт — этот подарок больше нельзя применить.";
      else if (target.status !== "open") reason = "Турнир ещё не открыт — подарок пока недоступен.";
      else {
        const approvedTarget = withOwnerApprovedAdventTerms(claim.day, target);
        if (!isAdventTournamentGiftCompatible(giftType, approvedTarget)) {
          reason = "Условия целевого турнира больше не подходят для этого подарка.";
        } else {
          const isStackBonus = giftType === "stack_5000" || giftType === "stack_10000";
          if (!isStackBonus && (lateRegistrationClosed.has(target.id) || isRegistrationDeadlineElapsed(target.lateRegistrationEndsAt?.toISOString(), now.getTime()))) {
            reason = "Поздняя регистрация для этого подарка закрыта.";
          } else if (giftType === "stack_5000" || giftType === "stack_10000" || giftType === "free_entry") {
            const key = pairKey(target.id, claim.playerId);
            const registration = registrationsByPair.get(key);
            if (!registration || registration.status !== "registered" || registration.noShowAt !== null) {
              reason = "Подарок доступен после подтверждения регистрации на этот турнир.";
            } else if (attendanceByPair.get(key) !== true) {
              reason = "Подарок доступен после подтверждения фактического прибытия игрока.";
            } else if (giftType === "free_entry" && (rebuysByPair.get(key) ?? 0) >= 1) {
              reason = "Первоначальный стек игрока уже подтверждён; бесплатный вход к нему применить нельзя.";
            }
          }
        }
      }
      const available = reason === null;
      // Older versions could mark bound gifts expired from their snapshot's
      // validUntil. Keep that persisted history intact, but expose a still
      // eligible bound gift as available and allow one staff redemption.
      const status = claim.status === "expired" && available ? "available" : claim.status;
      return { ...claim, status, redemptionAvailability: { available, reason } };
    });
  }

  async getConfig(): Promise<Advent2026Config> {
    const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, ADVENT_2026_SETTING_KEY)).limit(1);
    const config = row ? safeConfig(row.value) : safeConfig(DEFAULT_ADVENT_2026_CONFIG);
    if (config.tournamentBindingVersion !== 1) return config;
    const now = new Date();
    const targets = await db.select({ id: tournaments.id, title: tournaments.title, startAt: tournaments.startAt, status: tournaments.status, kind: tournaments.kind, tournamentType: tournaments.tournamentType, startingStack: tournaments.startingStack, maxReEntries: tournaments.maxReEntries, reentryFeeRub: tournaments.reentryFeeRub, isFinal: tournaments.isFinal })
      .from(tournaments).where(and(eq(tournaments.status, "open"), gt(tournaments.startAt, now), lt(tournaments.startAt, ADVENT_2026_CLAIM_END_UTC))).orderBy(tournaments.startAt);
    return { ...config, days: config.days.map((day) => resolveAdventDayTournamentBindings(day, targets, now)) };
  }

  async saveConfig(actorId: string, next: Advent2026Config, action: string): Promise<void> {
    await db.transaction(async (tx) => {
      await tx.insert(appSettings).values({ key: ADVENT_2026_SETTING_KEY, value: DEFAULT_ADVENT_2026_CONFIG }).onConflictDoNothing({ target: appSettings.key });
      const [row] = await tx.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, ADVENT_2026_SETTING_KEY)).for("update");
      const before = safeConfig(row?.value);
      const saved = withReraise2026CollectibleDay(next);
      await tx.update(appSettings).set({ value: saved, updatedAt: new Date() }).where(eq(appSettings.key, ADVENT_2026_SETTING_KEY));
      await tx.insert(advent2026AdminAudit).values({ actorId, action, beforeState: before, afterState: saved });
    }, { isolationLevel: "read committed" });
  }

  /**
   * Apply the owner-approved V2 campaign atomically. Published Wrapped day 22
   * stays intact and existing player claim snapshots are never updated.
   * claim() takes the same app_settings row lock, so preset application cannot
   * race with a draw.
   */
  async applyPreset(actorId: string): Promise<Advent2026Config> {
    return db.transaction(async (tx) => {
      await tx.insert(appSettings).values({ key: ADVENT_2026_SETTING_KEY, value: DEFAULT_ADVENT_2026_CONFIG }).onConflictDoNothing({ target: appSettings.key });
      const [row] = await tx.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, ADVENT_2026_SETTING_KEY)).for("update");
      const before = safeConfig(row?.value);
      const targets = await tx.select({ id: tournaments.id, title: tournaments.title, startAt: tournaments.startAt, status: tournaments.status, kind: tournaments.kind, tournamentType: tournaments.tournamentType, startingStack: tournaments.startingStack, maxReEntries: tournaments.maxReEntries, reentryFeeRub: tournaments.reentryFeeRub, isFinal: tournaments.isFinal })
        .from(tournaments).where(eq(tournaments.status, "open")).orderBy(tournaments.startAt);
      const currentDays = new Map(before.days.map((day) => [day.day, day]));
      const next: Advent2026Config = {
        enabled: true,
        distributionVersion: 2,
        tournamentBindingVersion: 1,
        days: ADVENT_2026_CAMPAIGN_PRESET.days.map((presetDay) => {
          const current = currentDays.get(presetDay.day);
          // Keep the published Wrapped door intact. Gift claims are immutable
          // snapshots; this explicit campaign approval changes future draws.
          const preserved = presetDay.day === 22 && current?.published
            ? { ...current, contentType: "wrapped" as const, targetUrl: "/wrapped/2026", gifts: [], dailyBudget: null }
            : presetDay;
          return resolveAdventDayTournamentBindings(preserved, targets, new Date(), true);
        }),
      };
      const saved = withReraise2026CollectibleDay(next);
      await tx.update(appSettings).set({ value: saved, updatedAt: new Date() }).where(eq(appSettings.key, ADVENT_2026_SETTING_KEY));
      await tx.insert(advent2026AdminAudit).values({ actorId, action: "apply_campaign_preset", beforeState: before, afterState: saved });
      return saved;
    }, { isolationLevel: "read committed" });
  }

  /**
   * Refresh only the tournament targets in the already active V2 campaign.
   * No door, claim, status, ordinary gift or published content is replaced.
   */
  async refreshTournamentBindings(actorId: string, now = new Date()): Promise<Advent2026Config> {
    return db.transaction(async (tx) => {
      await tx.insert(appSettings).values({ key: ADVENT_2026_SETTING_KEY, value: DEFAULT_ADVENT_2026_CONFIG }).onConflictDoNothing({ target: appSettings.key });
      const [row] = await tx.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, ADVENT_2026_SETTING_KEY)).for("update");
      const before = safeConfig(row?.value);
      if (!before.enabled || before.distributionVersion !== 2) throw new Advent2026UnavailableError("Обновление привязок доступно только для включённой кампании нового выпуска");
      const targets = await tx.select({ id: tournaments.id, title: tournaments.title, startAt: tournaments.startAt, status: tournaments.status, kind: tournaments.kind, tournamentType: tournaments.tournamentType, startingStack: tournaments.startingStack, maxReEntries: tournaments.maxReEntries, reentryFeeRub: tournaments.reentryFeeRub, isFinal: tournaments.isFinal })
        .from(tournaments).where(and(eq(tournaments.status, "open"), gt(tournaments.startAt, now), lt(tournaments.startAt, ADVENT_2026_CLAIM_END_UTC))).orderBy(tournaments.startAt);
      const next: Advent2026Config = {
        ...before,
        tournamentBindingVersion: 1,
        days: before.days.map((day) => resolveAdventDayTournamentBindings(day, targets, now, true)),
      };
      await tx.update(appSettings).set({ value: next, updatedAt: now }).where(eq(appSettings.key, ADVENT_2026_SETTING_KEY));
      await tx.insert(advent2026AdminAudit).values({ actorId, action: "refresh_tournament_bindings", beforeState: before, afterState: next });
      return next;
    }, { isolationLevel: "read committed" });
  }

  async getClaims(playerId: string, now = new Date()) {
    await db.update(advent2026Claims).set({ status: "expired", expiredAt: now })
      .where(and(eq(advent2026Claims.playerId, playerId), eq(advent2026Claims.status, "available"), dateExpiryClause(now)));
    const claims = await db.select({ id: advent2026Claims.id, playerId: advent2026Claims.playerId, day: advent2026Claims.day, rewardSnapshot: advent2026Claims.rewardSnapshot, rewardGranted: advent2026Claims.rewardGranted, status: advent2026Claims.status, expiredAt: advent2026Claims.expiredAt, redemptionCode: advent2026Claims.redemptionCode, usedAt: advent2026Claims.usedAt, openedAt: advent2026Claims.openedAt })
      .from(advent2026Claims).where(eq(advent2026Claims.playerId, playerId)).orderBy(advent2026Claims.day);
    return this.decorateClaimAvailability(claims, now);
  }

  /** Aggregated dry-run for the exact Moscow-local 28 December claim set. */
  async previewDecember28AnnualCollectibleReplacement() {
    const rows = await db.select({
      status: advent2026Claims.status,
      usedAt: advent2026Claims.usedAt,
      redemptionCode: advent2026Claims.redemptionCode,
      count: sql<number>`count(*)::int`,
    }).from(advent2026Claims).where(and(
      eq(advent2026Claims.day, 28),
      gte(advent2026Claims.openedAt, DECEMBER_28_START_UTC),
      lt(advent2026Claims.openedAt, DECEMBER_29_START_UTC),
    )).groupBy(advent2026Claims.status, advent2026Claims.usedAt, advent2026Claims.redemptionCode);
    const counts = { total: 0, replaceable: 0, preservedUsed: 0, other: 0 };
    for (const row of rows) {
      counts.total += row.count;
      if ((row.status === "available" || row.status === "expired") && row.usedAt === null && row.redemptionCode !== null) counts.replaceable += row.count;
      else if (row.status === "used" || row.usedAt !== null) counts.preservedUsed += row.count;
      else counts.other += row.count;
    }
    return counts;
  }

  /**
   * Atomically revoke only unconsumed day-28 codes and preserve their exact
   * original draw in the existing append-only admin audit. Opening shares
   * the app_settings row lock; redemption shares each claim's row lock.
   */
  async replaceDecember28ClaimsWithAnnualCollectible(actorId: string, expectedCount: number, now = new Date()) {
    if (!Number.isInteger(expectedCount) || expectedCount < 0) throw new RangeError("Некорректное ожидаемое количество замен");
    return db.transaction(async (tx) => {
      await tx.insert(appSettings).values({ key: ADVENT_2026_SETTING_KEY, value: DEFAULT_ADVENT_2026_CONFIG }).onConflictDoNothing({ target: appSettings.key });
      await tx.select({ key: appSettings.key }).from(appSettings).where(eq(appSettings.key, ADVENT_2026_SETTING_KEY)).for("update").limit(1);
      const claims = await tx.select().from(advent2026Claims).where(and(
        eq(advent2026Claims.day, 28),
        gte(advent2026Claims.openedAt, DECEMBER_28_START_UTC),
        lt(advent2026Claims.openedAt, DECEMBER_29_START_UTC),
        inArray(advent2026Claims.status, ["available", "expired"]),
        isNull(advent2026Claims.usedAt),
        isNotNull(advent2026Claims.redemptionCode),
      )).for("update");
      if (claims.length !== expectedCount) {
        throw new Advent2026UnavailableError(`Количество неиспользованных подарков изменилось: ожидалось ${expectedCount}, найдено ${claims.length}. Обновите сводку и повторите.`);
      }
      const [usedRow] = await tx.select({ count: sql<number>`count(*)::int` }).from(advent2026Claims).where(and(
        eq(advent2026Claims.day, 28),
        gte(advent2026Claims.openedAt, DECEMBER_28_START_UTC),
        lt(advent2026Claims.openedAt, DECEMBER_29_START_UTC),
        eq(advent2026Claims.status, "used"),
        isNotNull(advent2026Claims.usedAt),
      ));

      let replaced = 0;
      for (const claim of claims) {
        const nextSnapshot = annualCollectibleSnapshot(claim.playerId);
        const [updated] = await tx.update(advent2026Claims).set({
          status: "expired",
          expiredAt: now,
          redemptionCode: null,
          estimatedCost: 0,
          rewardSnapshot: nextSnapshot,
        }).where(and(
          eq(advent2026Claims.id, claim.id),
          inArray(advent2026Claims.status, ["available", "expired"]),
          isNull(advent2026Claims.usedAt),
          isNotNull(advent2026Claims.redemptionCode),
        )).returning({ id: advent2026Claims.id });
        if (!updated) continue;
        await tx.insert(advent2026AdminAudit).values({
          actorId,
          action: "replace_december_28_claim_with_reraise_2026_collectible",
          beforeState: { claimId: claim.id, day: 28, status: claim.status, rewardSnapshot: claim.rewardSnapshot, redemptionCode: claim.redemptionCode, estimatedCost: claim.estimatedCost },
          afterState: { claimId: claim.id, day: 28, status: "expired", rewardSnapshot: nextSnapshot, reason: "owner-approved-annual-collectible-replacement" },
        });
        replaced += 1;
      }
      return { replaced, preservedUsed: usedRow?.count ?? 0 };
    }, { isolationLevel: "read committed" });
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
        if (day === 28) return existing;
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

      if (day === 28) {
        const [inserted] = await tx.insert(advent2026Claims).values({
          playerId,
          day,
          rewardSnapshot: annualCollectibleSnapshot(playerId),
          rewardGranted: true,
          status: "used",
          estimatedCost: 0,
          openedAt: now,
        }).onConflictDoNothing().returning();
        if (inserted) return inserted;
        const [raced] = await tx.select().from(advent2026Claims).where(and(eq(advent2026Claims.playerId, playerId), eq(advent2026Claims.day, day))).limit(1);
        if (!raced) throw new Error("Annual collectible receipt disappeared after conflict");
        return raced;
      }

      const priorClaims = config.distributionVersion === 2 ? [] : await tx.select({ rewardSnapshot: advent2026Claims.rewardSnapshot, estimatedCost: advent2026Claims.estimatedCost }).from(advent2026Claims).where(eq(advent2026Claims.day, day));
      const issuedCost = priorClaims.reduce((sum, item) => sum + item.estimatedCost, 0);
      const issuedByGift = new Map<string, number>();
      for (const item of priorClaims) {
        const id = (item.rewardSnapshot as Record<string, unknown>).giftId;
        if (typeof id === "string") issuedByGift.set(id, (issuedByGift.get(id) ?? 0) + 1);
      }
      const tournamentByGiftId = new Map<string, AdventScheduledTournament>();
      if (config.distributionVersion === 2) {
        const targets = await tx.select({ id: tournaments.id, title: tournaments.title, startAt: tournaments.startAt, status: tournaments.status, kind: tournaments.kind, tournamentType: tournaments.tournamentType, startingStack: tournaments.startingStack, maxReEntries: tournaments.maxReEntries, reentryFeeRub: tournaments.reentryFeeRub, isFinal: tournaments.isFinal })
          .from(tournaments).where(and(
            eq(tournaments.status, "open"),
            gte(tournaments.startAt, advent2026DoorStartUtc(day)),
            lt(tournaments.startAt, advent2026DoorStartUtc(day + 1)),
            gt(tournaments.startAt, now),
          )).orderBy(tournaments.startAt);
        for (const gift of door.gifts) {
          if (!gift.active || gift.weight <= 0 || !isAdventTournamentGiftType(gift.type)) continue;
          const target = resolveAdventGiftTournament(day, gift, targets, now);
          if (target) tournamentByGiftId.set(gift.id, target);
        }
      }
      const candidates = door.gifts.filter((gift) => gift.active && gift.weight > 0 && (config.distributionVersion === 2
        ? !isAdventTournamentGiftType(gift.type) || tournamentByGiftId.has(gift.id)
        : (gift.maxIssues === null || (issuedByGift.get(gift.id) ?? 0) < gift.maxIssues) && (door.dailyBudget === null || issuedCost + gift.estimatedCost <= door.dailyBudget)));
      const totalWeight = candidates.reduce((sum, gift) => sum + gift.weight, 0);
      if (!candidates.length || totalWeight <= 0) {
        if (config.distributionVersion === 2) throw new Advent2026UnavailableError("Не удалось подтвердить доступный подарок. Обратитесь к сотруднику клуба.");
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
      let choice = this.randomIndex(totalWeight);
      let selected: Advent2026Gift = candidates[candidates.length - 1];
      for (const candidate of candidates) { choice -= candidate.weight; if (choice < 0) { selected = candidate; break; } }
      const redemptionCode = `RR26-${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`;
      const validUntil = isAdventTournamentGiftType(selected.type) ? null : new Date(now.getTime() + selected.validDays * 86400000).toISOString();
      const selectedTournament = config.distributionVersion === 2 && isAdventTournamentGiftType(selected.type) ? tournamentByGiftId.get(selected.id) : undefined;
      const selectedDescription = selectedTournament
        ? `${selected.description} Действует только на турнире «${selectedTournament.title}», ${renderTournamentStartAt(new Date(selectedTournament.startAt!))}. Для входов и add-on сохраняются ограничения соответствующего этапа; фактическое применение подтверждает сотрудник клуба. Он не меняет стек, стоимость участия, рейтинг или турнирный Ledger автоматически.`
        : selected.description;

      let memorialAwardGranted = false;
      if (day === 30 && door.contentType === "memorial_trophy") {
        const bounds = advent2026CalendarYearBoundsUtc();
        const [eligible] = await tx.select({ id: results.id }).from(results).innerJoin(tournaments, eq(results.tournamentId, tournaments.id)).innerJoin(players, eq(results.playerId, players.id))
          .where(and(eq(results.playerId, playerId), eq(players.isBlocked, false), isNull(players.mergedIntoPlayerId), eq(tournaments.status, "completed"), gte(tournaments.startAt, bounds.start), lt(tournaments.startAt, bounds.end), or(eq(results.arrived, true), and(isNull(results.arrived), gt(results.ratingPoints, 0)))))
          .limit(1);
        memorialAwardGranted = Boolean(eligible);
      }

      const rewardSnapshot = {
        day, title: selected.title, description: selectedDescription, imageUrl: selected.imageUrl,
        contentType: selected.type, giftId: selected.id, giftType: selected.type, message: selectedDescription,
        granted: true, redemptionCode, validUntil, eventCode: selectedTournament?.id ?? null,
        ...(selectedTournament ? { tournamentId: selectedTournament.id, tournamentTitle: selectedTournament.title, tournamentStartAt: new Date(selectedTournament.startAt!).toISOString() } : {}),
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
    const giftRows = await db.select({ giftType: sql<string>`(${advent2026Claims.rewardSnapshot}->>'giftType')`, status: advent2026Claims.status, count: sql<number>`count(*)::int` })
      .from(advent2026Claims)
      .where(sql`nullif(${advent2026Claims.rewardSnapshot}->>'giftType', '') IS NOT NULL`)
      .groupBy(sql`(${advent2026Claims.rewardSnapshot}->>'giftType')`, advent2026Claims.status);
    const giftCounts: Record<string, { issued: number; used: number; available: number }> = {};
    for (const row of giftRows) {
      const count = giftCounts[row.giftType] ?? { issued: 0, used: 0, available: 0 };
      count.issued += row.count;
      if (row.status === "used") count.used += row.count;
      if (row.status === "available") count.available += row.count;
      giftCounts[row.giftType] = count;
    }
    const now = new Date();
    const eligibleTournaments = await db.select({ id: tournaments.id, title: tournaments.title, startAt: tournaments.startAt, status: tournaments.status, kind: tournaments.kind, tournamentType: tournaments.tournamentType, startingStack: tournaments.startingStack, maxReEntries: tournaments.maxReEntries, reentryFeeRub: tournaments.reentryFeeRub, isFinal: tournaments.isFinal })
      .from(tournaments).where(and(eq(tournaments.status, "open"), gt(tournaments.startAt, now), lt(tournaments.startAt, ADVENT_2026_CLAIM_END_UTC))).orderBy(tournaments.startAt);
    return { claims, audit, opensByDay, costs, giftCounts, eligibleTournaments };
  }

  async searchGiftClaims(query: string) {
    const trimmed = query.trim().slice(0, 100);
    if (!trimmed) return [];
    const now = new Date();
    await db.update(advent2026Claims).set({ status: "expired", expiredAt: now })
      .where(and(eq(advent2026Claims.status, "available"), dateExpiryClause(now)));
    const claims = await db.select({ id: advent2026Claims.id, playerId: advent2026Claims.playerId, playerName: players.displayName, day: advent2026Claims.day, rewardSnapshot: advent2026Claims.rewardSnapshot, redemptionCode: advent2026Claims.redemptionCode, status: advent2026Claims.status, expiredAt: advent2026Claims.expiredAt, estimatedCost: advent2026Claims.estimatedCost, usedAt: advent2026Claims.usedAt, clockSyncStatus: advent2026Claims.clockSyncStatus, clockSyncMode: advent2026Claims.clockSyncMode, clockSyncError: advent2026Claims.clockSyncError, clockSyncedAt: advent2026Claims.clockSyncedAt })
      .from(advent2026Claims).innerJoin(players, eq(advent2026Claims.playerId, players.id))
      .where(or(eq(advent2026Claims.redemptionCode, trimmed), sql`${players.displayName} ilike ${`%${trimmed}%`}`))
      .orderBy(desc(advent2026Claims.openedAt)).limit(50);
    return this.decorateClaimAvailability(claims, now);
  }

  async redeemGiftClaim(claimId: string, actorId: string, now = new Date(), targetTournamentId?: string, alreadyApplied = false) {
    const outcome = await db.transaction(async (tx) => {
      const [claim] = await tx.select().from(advent2026Claims).where(eq(advent2026Claims.id, claimId)).for("update").limit(1);
      if (!claim) throw new Advent2026UnavailableError("Подарок не найден");
      if (claim.status === "used") throw new Advent2026UnavailableError("Подарок уже был использован");
      const snapshot = claim.rewardSnapshot as Record<string, unknown>;
      if (claim.day === 28 && snapshot.itemCode !== RERAISE_2026_COLLECTIBLE_CODE) {
        throw new Advent2026UnavailableError("Подарки двери 28 декабря заменены памятной медалью РЕРЕЙЗ 2026");
      }
      const giftType = typeof snapshot.giftType === "string" ? snapshot.giftType as Advent2026Gift["type"] : null;
      if (giftType && isAdventTournamentGiftType(giftType)) {
        const boundTournamentId = typeof snapshot.tournamentId === "string" ? snapshot.tournamentId : typeof snapshot.eventCode === "string" ? snapshot.eventCode : "";
        if (!boundTournamentId || targetTournamentId !== boundTournamentId) throw new Advent2026UnavailableError("Этот бонус можно погасить только для указанного турнира");
        // Serialize the confirmation with target-state changes and admission
        // updates. Entry gifts still honor Late Registration closure; stack
        // bonuses remain valid for an arrived, registered player after it.
        // Keep the exact parent-row serialization primitive used by
        // admission/late-registration closure. Its exported helper is typed
        // for the root db executor, while this transaction needs the same SQL
        // lock on its own executor.
        await tx.select({ id: tournaments.id }).from(tournaments).where(eq(tournaments.id, boundTournamentId)).for("update");
        const [target] = await tx.select({ id: tournaments.id, title: tournaments.title, startAt: tournaments.startAt, lateRegistrationEndsAt: tournaments.lateRegistrationEndsAt, status: tournaments.status, kind: tournaments.kind, tournamentType: tournaments.tournamentType, startingStack: tournaments.startingStack, maxReEntries: tournaments.maxReEntries, reentryFeeRub: tournaments.reentryFeeRub, isFinal: tournaments.isFinal }).from(tournaments).where(eq(tournaments.id, boundTournamentId)).limit(1);
        if (target?.status === "completed") throw new Advent2026UnavailableError("Срок действия истёк — турнир завершён");
        if (target?.status === "closed") throw new Advent2026UnavailableError("Турнир закрыт — этот подарок больше нельзя применить");
        const approvedTarget = target ? withOwnerApprovedAdventTerms(claim.day, target) : undefined;
        if (!target || target.status !== "open" || !approvedTarget || !isAdventTournamentGiftCompatible(giftType, approvedTarget)) throw new Advent2026UnavailableError("Условия целевого турнира больше не подходят для этого бонуса");
        const isStackBonus = giftType === "stack_5000" || giftType === "stack_10000";
        if (!isStackBonus) {
          const [lateRegistration] = await tx.select({ tournamentId: tournamentLateRegistration.tournamentId }).from(tournamentLateRegistration).where(eq(tournamentLateRegistration.tournamentId, boundTournamentId)).limit(1);
          if (lateRegistration || isRegistrationDeadlineElapsed(target.lateRegistrationEndsAt?.toISOString(), now.getTime())) {
            throw new Advent2026UnavailableError("Поздняя регистрация для этого турнирного подарка закрыта");
          }
        }
        if (giftType === "stack_5000" || giftType === "stack_10000" || giftType === "free_entry") {
          const [registration] = await tx.select({ status: registrations.status, noShowAt: registrations.noShowAt }).from(registrations).where(and(eq(registrations.tournamentId, boundTournamentId), eq(registrations.playerId, claim.playerId))).limit(1);
          if (!registration || registration.status !== "registered" || registration.noShowAt !== null) {
            throw new Advent2026UnavailableError("Игрок не допущен к первоначальному входу в этот турнир");
          }
          const [attendance] = await tx.select({ arrived: tournamentAttendance.arrived }).from(tournamentAttendance).where(and(eq(tournamentAttendance.tournamentId, boundTournamentId), eq(tournamentAttendance.playerId, claim.playerId))).limit(1);
          if (!attendance?.arrived) throw new Advent2026UnavailableError("Подтвердите фактическое прибытие игрока перед выдачей бонуса");
          if (alreadyApplied && giftType !== "stack_5000" && giftType !== "stack_10000") {
            throw new Advent2026UnavailableError("Повторное подтверждение предусмотрено только для уже выданного бонуса к стеку");
          }
          if (giftType === "free_entry") {
            const [entryState] = await tx.select({ rebuys: tournamentRebuyState.rebuys }).from(tournamentRebuyState).where(and(eq(tournamentRebuyState.tournamentId, boundTournamentId), eq(tournamentRebuyState.playerId, claim.playerId))).limit(1);
            if ((entryState?.rebuys ?? 0) >= 1) {
              throw new Advent2026UnavailableError("Первоначальный стек игрока уже подтверждён; бесплатный вход к нему применить нельзя");
            }
          }
        } else if (alreadyApplied) {
          throw new Advent2026UnavailableError("Повторное подтверждение предусмотрено только для уже выданного бонуса к стеку");
        }
      }
      const tournamentGift = giftType !== null && isAdventTournamentGiftType(giftType);
      if (!tournamentGift && typeof snapshot.validUntil === "string" && new Date(snapshot.validUntil) <= now) {
        const [expired] = await tx.update(advent2026Claims).set({ status: "expired", expiredAt: now }).where(and(eq(advent2026Claims.id, claimId), eq(advent2026Claims.status, "available"))).returning();
        return { expired: Boolean(expired), claim: expired ?? claim };
      }
      const legacyExpiredTournamentGift = tournamentGift && claim.status === "expired";
      if ((claim.status !== "available" && !legacyExpiredTournamentGift) || !claim.redemptionCode) throw new Advent2026UnavailableError("Этот подарок нельзя выдать сотрудником");
      const stackBonus = giftType === "stack_5000" || giftType === "stack_10000";
      const syncMode = stackBonus ? (alreadyApplied ? "already_accounted" : "apply") : null;
      const [used] = await tx.update(advent2026Claims).set({
        status: "used",
        usedAt: now,
        usedBy: actorId,
        ...(stackBonus ? { clockSyncStatus: "pending", clockSyncMode: syncMode, clockSyncError: null, clockSyncedAt: null } : {}),
      }).where(and(eq(advent2026Claims.id, claimId), inArray(advent2026Claims.status, legacyExpiredTournamentGift ? ["available", "expired"] : ["available"]))).returning();
      if (!used) throw new Advent2026UnavailableError("Подарок уже был использован");
      await tx.insert(advent2026AdminAudit).values({ actorId, action: alreadyApplied ? "confirm_previously_applied_stack_bonus" : "redeem_gift", afterState: { claimId, redemptionCode: claim.redemptionCode, day: claim.day, status: "used", estimatedCost: claim.estimatedCost, ...(alreadyApplied ? { alreadyApplied: true } : {}), ...(stackBonus ? { stackBonusAmount: giftType === "stack_5000" ? 5000 : 10000, clockSyncStatus: "pending", clockSyncMode: syncMode } : {}), ...(typeof snapshot.tournamentId === "string" ? { tournamentId: snapshot.tournamentId } : {}) } });
      return { expired: false, claim: used };
    }, { isolationLevel: "read committed" });
    if (outcome.expired) throw new Advent2026UnavailableError("Срок действия подарка истёк");
    return outcome.claim;
  }

  async getStackBonusClockSyncClaim(claimId: string) {
    const [claim] = await db.select().from(advent2026Claims).where(eq(advent2026Claims.id, claimId)).limit(1);
    if (!claim || claim.status !== "used") throw new Advent2026UnavailableError("Сначала подтвердите фактическую выдачу подарка");
    const snapshot = claim.rewardSnapshot as Record<string, unknown>;
    const giftType = snapshot.giftType;
    if (giftType !== "stack_5000" && giftType !== "stack_10000") {
      throw new Advent2026UnavailableError("Синхронизация предусмотрена только для бонуса к стеку");
    }
    if (claim.clockSyncMode !== "apply" && claim.clockSyncMode !== "already_accounted") {
      throw new Advent2026UnavailableError("Для этой выдачи не сохранён режим учёта Poker Clock");
    }
    const accountingMode = claim.clockSyncMode as "apply" | "already_accounted";
    return {
      claimId: claim.id,
      playerId: claim.playerId,
      tournamentId: typeof snapshot.tournamentId === "string" ? snapshot.tournamentId : typeof snapshot.eventCode === "string" ? snapshot.eventCode : null,
      amount: giftType === "stack_5000" ? 5000 as const : 10000 as const,
      accountingMode,
      status: claim.clockSyncStatus,
      error: claim.clockSyncError,
      syncedAt: claim.clockSyncedAt,
    };
  }

  // One-time reconciliation for a stack claim already marked used by the
  // pre-integration runtime. The old row cannot tell whether its chips were
  // counted manually, so staff must choose an explicit accounting mode.
  // This changes only sync metadata, never the physical redemption or code.
  async prepareLegacyUsedStackBonusClockSync(claimId: string, actorId: string, accountingMode: "apply" | "already_accounted") {
    return db.transaction(async (tx) => {
      const [claim] = await tx.select().from(advent2026Claims).where(eq(advent2026Claims.id, claimId)).for("update").limit(1);
      if (!claim || claim.status !== "used") throw new Advent2026UnavailableError("Сначала найдите ранее подтверждённую выдачу");
      const snapshot = claim.rewardSnapshot as Record<string, unknown>;
      if (snapshot.giftType !== "stack_5000" && snapshot.giftType !== "stack_10000") {
        throw new Advent2026UnavailableError("Ручное согласование предусмотрено только для бонуса к стеку");
      }
      if (claim.clockSyncStatus !== "not_required") {
        if (claim.clockSyncMode === accountingMode) return claim;
        throw new Advent2026UnavailableError("Для этой выдачи уже выбран режим учёта Poker Clock");
      }
      const [updated] = await tx.update(advent2026Claims).set({ clockSyncStatus: "pending", clockSyncMode: accountingMode, clockSyncError: null, clockSyncedAt: null }).where(eq(advent2026Claims.id, claimId)).returning();
      await tx.insert(advent2026AdminAudit).values({
        actorId,
        action: "prepare_legacy_stack_bonus_clock_sync",
        beforeState: { claimId, clockSyncStatus: claim.clockSyncStatus },
        afterState: { claimId, clockSyncStatus: "pending", clockSyncMode: accountingMode, accountingMode },
      });
      return updated ?? claim;
    }, { isolationLevel: "read committed" });
  }

  async recordStackBonusClockSyncResult(
    claimId: string,
    actorId: string,
    result: { status: "synced"; accountedAmount: number } | { status: "failed"; reason: string },
    now = new Date(),
  ) {
    return db.transaction(async (tx) => {
      const [claim] = await tx.select().from(advent2026Claims).where(eq(advent2026Claims.id, claimId)).for("update").limit(1);
      if (!claim || claim.status !== "used") throw new Advent2026UnavailableError("Выдача не найдена или ещё не подтверждена");
      if (claim.clockSyncStatus === "not_required" || !claim.clockSyncMode) throw new Advent2026UnavailableError("Для этой выдачи синхронизация не предусмотрена");
      if (claim.clockSyncStatus === "synced") return claim;
      const snapshot = claim.rewardSnapshot as Record<string, unknown>;
      const amount = snapshot.giftType === "stack_5000" ? 5000 : snapshot.giftType === "stack_10000" ? 10000 : null;
      const expectedAccountedAmount = claim.clockSyncMode === "apply" ? amount : 0;
      if (result.status === "synced" && result.accountedAmount !== expectedAccountedAmount) {
        throw new Advent2026UnavailableError("Сумма подтверждения Poker Clock не совпадает с выбранным режимом");
      }

      const next = result.status === "synced"
        ? { clockSyncStatus: "synced", clockSyncedAt: now, clockSyncError: null }
        : { clockSyncStatus: "failed", clockSyncedAt: null, clockSyncError: result.reason };
      const [updated] = await tx.update(advent2026Claims).set(next).where(eq(advent2026Claims.id, claimId)).returning();
      await tx.insert(advent2026AdminAudit).values({
        actorId,
        action: result.status === "synced" ? "poker_clock_stack_bonus_sync_succeeded" : "poker_clock_stack_bonus_sync_failed",
        beforeState: { claimId, clockSyncStatus: claim.clockSyncStatus, clockSyncMode: claim.clockSyncMode },
        afterState: { claimId, clockSyncStatus: next.clockSyncStatus, clockSyncMode: claim.clockSyncMode, ...(result.status === "synced" ? { accountedAmount: result.accountedAmount, clockSyncedAt: now.toISOString() } : { reason: result.reason }) },
      });
      return updated ?? claim;
    }, { isolationLevel: "read committed" });
  }
}

export const advent2026Repository = new PostgresAdvent2026Repository();
