import { ADVENT_2026_CLAIM_END_UTC, advent2026DoorStartUtc, moscowDateParts } from "@/lib/advent-2026-time";
import { advent2026Repository } from "@/lib/repositories/advent-2026/PostgresAdvent2026Repository";
import { ADVENT_2026_DAYS, validateAdvent2026Config, type Advent2026DayNumber } from "@/config/advent-2026";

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
  const claims = await advent2026Repository.getClaims(playerId);
  if (!config.enabled) return { enabled: false, doors: [], history: claims };
  const claimsByDay = new Map(claims.map((claim) => [claim.day, claim]));
  const parts = moscowDateParts(now);
  const doors = config.days.flatMap((day) => {
    const claim = claimsByDay.get(day.day);
    // Future doors are visible as numbers only. Draft content never reaches
    // the player; a due unpublished day is omitted until the owner publishes it.
    if (!day.published && !claim) return now < advent2026DoorStartUtc(day.day)
      ? [{ day: day.day, state: "closed" as const, published: false, gift: null, openedAt: null, rewardGranted: false }]
      : [];
    return [{
      day: day.day,
      state: getAdventDoorState({ day: day.day, now, opened: Boolean(claim), published: day.published }),
      published: day.published,
      gift: claim ? claim.rewardSnapshot : day.published ? { title: day.title, description: day.description, imageUrl: day.imageUrl, contentType: day.contentType, targetUrl: day.targetUrl } : null,
      openedAt: claim?.openedAt ?? null,
      rewardGranted: claim?.rewardGranted ?? false,
    }];
  });
  return {
    enabled: true,
    started: now >= advent2026DoorStartUtc(23),
    ended: now >= ADVENT_2026_CLAIM_END_UTC,
    moscowDate: `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`,
    claimEndsAt: ADVENT_2026_CLAIM_END_UTC.toISOString(),
    doors,
    history: claims,
  };
}

export async function claimAdvent2026Door(playerId: string, day: number, now: Date = new Date()) {
  if (!ADVENT_2026_DAYS.includes(day as Advent2026DayNumber)) throw new RangeError("Некорректный номер двери");
  return advent2026Repository.claim(playerId, day as Advent2026DayNumber, now);
}

export function parseAdvent2026Config(value: unknown) {
  return validateAdvent2026Config(value);
}
