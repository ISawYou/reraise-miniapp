import { ADVENT_2026_CLAIM_END_UTC, advent2026DoorStartUtc, moscowDateParts } from "@/lib/advent-2026-time";
import { advent2026Repository } from "@/lib/repositories/advent-2026/PostgresAdvent2026Repository";
import { ADVENT_2026_DAYS, RERAISE_2026_COLLECTIBLE_CODE, RERAISE_2026_COLLECTIBLE_DAY, validateAdvent2026Config, type Advent2026DayNumber } from "@/config/advent-2026";

export type AdventDoorState = "closed" | "available" | "opened" | "expired";

export function getAdventDoorState(input: {
  day: Advent2026DayNumber;
  now: Date;
  opened: boolean;
  published: boolean;
}): AdventDoorState {
  if (input.opened) return "opened";
  if (input.now >= ADVENT_2026_CLAIM_END_UTC) return "expired";
  if (input.now < advent2026DoorStartUtc(input.day)) return "closed";
  return input.published ? "available" : "closed";
}

export async function getAdvent2026Calendar(playerId: string, now: Date = new Date()) {
  const config = await advent2026Repository.getConfig();
  const claims = await advent2026Repository.getClaims(playerId, now);
  const history = claims.map((claim) => {
    const snapshot = claim.rewardSnapshot as Record<string, unknown>;
    const replacedUnredeemedDay28 = claim.day === 28 && claim.usedAt === null && claim.status !== "used";
    return {
      day: claim.day,
      rewardGranted: claim.rewardGranted,
      status: replacedUnredeemedDay28 ? "used" : claim.status,
      redemptionCode: replacedUnredeemedDay28 ? null : claim.redemptionCode,
      usedAt: claim.usedAt,
      openedAt: claim.openedAt,
      rewardSnapshot: {
        ...(replacedUnredeemedDay28 ? {
          day: 28,
          title: RERAISE_2026_COLLECTIBLE_DAY.title,
          description: RERAISE_2026_COLLECTIBLE_DAY.description,
          imageUrl: RERAISE_2026_COLLECTIBLE_DAY.imageUrl,
          contentType: "annual_collectible",
          itemCode: RERAISE_2026_COLLECTIBLE_CODE,
          targetUrl: `/players/${playerId}`,
          granted: true,
        } : snapshot),
        status: replacedUnredeemedDay28 ? "used" : claim.status,
        redemptionCode: replacedUnredeemedDay28 ? null : claim.redemptionCode,
        usedAt: claim.usedAt,
        ...(claim.redemptionAvailability ? {
          redemptionAvailability: claim.redemptionAvailability,
          ...(claim.redemptionAvailability.reason ? { unavailableReason: claim.redemptionAvailability.reason } : {}),
        } : {}),
      },
    };
  });
  if (!config.enabled) return { enabled: false, doors: [], history };
  const claimsByDay = new Map(claims.map((claim) => [claim.day, claim]));
  const parts = moscowDateParts(now);
  const doors = config.days.map((day) => {
    const claim = claimsByDay.get(day.day);
    // Keep every date in the calendar. An unpublished door stays a closed
    // number-only shell even after its day; its draft content never escapes.
    if (!day.published && !claim) return { day: day.day, state: "closed" as const, published: false, gift: null, openedAt: null, rewardGranted: false };
    return {
      day: day.day,
      state: getAdventDoorState({ day: day.day, now, opened: Boolean(claim), published: day.published }),
      published: day.published,
      gift: day.day === 28 && claim ? {
        day: 28,
        title: RERAISE_2026_COLLECTIBLE_DAY.title,
        description: RERAISE_2026_COLLECTIBLE_DAY.description,
        imageUrl: RERAISE_2026_COLLECTIBLE_DAY.imageUrl,
        contentType: "annual_collectible",
        itemCode: RERAISE_2026_COLLECTIBLE_CODE,
        targetUrl: `/players/${playerId}`,
        granted: true,
        status: "used",
        redemptionCode: null,
      } : claim ? {
        ...(claim.rewardSnapshot as Record<string, unknown>), status: claim.status, redemptionCode: claim.redemptionCode, usedAt: claim.usedAt,
        ...(claim.redemptionAvailability ? {
          redemptionAvailability: claim.redemptionAvailability,
          ...(claim.redemptionAvailability.reason ? { unavailableReason: claim.redemptionAvailability.reason } : {}),
        } : {}),
      } : null,
      openedAt: claim?.openedAt ?? null,
      rewardGranted: claim?.rewardGranted ?? false,
    };
  });
  return {
    enabled: true,
    started: now >= advent2026DoorStartUtc(22),
    ended: now >= ADVENT_2026_CLAIM_END_UTC,
    moscowDate: `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`,
    claimEndsAt: ADVENT_2026_CLAIM_END_UTC.toISOString(),
    doors,
    history,
  };
}

export async function claimAdvent2026Door(playerId: string, day: number, now: Date = new Date()) {
  if (!ADVENT_2026_DAYS.includes(day as Advent2026DayNumber)) throw new RangeError("Некорректный номер двери");
  return advent2026Repository.claim(playerId, day as Advent2026DayNumber, now);
}

export function parseAdvent2026Config(value: unknown) {
  return validateAdvent2026Config(value);
}
