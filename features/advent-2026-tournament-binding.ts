import { isAdventTournamentGiftCompatible, isAdventTournamentGiftType, type Advent2026Day, type Advent2026Gift, type AdventTournamentTarget } from "@/config/advent-2026";
import { moscowDateParts } from "@/lib/advent-2026-time";

export type AdventScheduledTournament = AdventTournamentTarget & { status: string };

export function isTournamentScheduledForAdventDoor(day: number, startAt: Date | string | undefined): boolean {
  if (!startAt || day < 23 || day > 30) return false;
  const date = moscowDateParts(new Date(startAt));
  return date.year === 2026 && date.month === 12 && date.day === day;
}

/**
 * These campaign-only terms are supplied by the owner's explicit approval.
 * They never change the canonical tournament rules or tournament records.
 */
export function withOwnerApprovedAdventTerms(day: number, target: AdventScheduledTournament): AdventScheduledTournament {
  const campaignDate = isTournamentScheduledForAdventDoor(day, target.startAt);
  return {
    ...target,
    // A configured explicit zero remains a hard exclusion. NULL means the
    // canonical schedule has no field, which the owner has approved for this campaign.
    supportsReEntries: target.maxReEntries === 0 ? false : target.supportsReEntries ?? campaignDate,
    supportsAddons: target.supportsAddons ?? campaignDate,
  };
}

export function resolveAdventGiftTournament(
  day: number,
  gift: Advent2026Gift,
  targets: AdventScheduledTournament[],
  now: Date,
): AdventScheduledTournament | undefined {
  if (!isAdventTournamentGiftType(gift.type)) return undefined;
  return targets
    .filter((target) => target.status === "open" && isTournamentScheduledForAdventDoor(day, target.startAt) && new Date(target.startAt!).getTime() > now.getTime())
    .sort((left, right) => new Date(left.startAt!).getTime() - new Date(right.startAt!).getTime())
    .map((target) => withOwnerApprovedAdventTerms(day, target))
    .find((target) => isAdventTournamentGiftCompatible(gift.type, target));
}

export function resolveAdventDayTournamentBindings(
  day: Advent2026Day,
  targets: AdventScheduledTournament[],
  now: Date,
  activateApprovedTypes = false,
): Advent2026Day {
  return {
    ...day,
    gifts: day.gifts.map((gift) => {
      if (!isAdventTournamentGiftType(gift.type)) return gift;
      const target = resolveAdventGiftTournament(day.day, gift, targets, now);
      return {
        ...gift,
        ...(activateApprovedTypes ? { active: gift.active || (gift.weight > 0 && isAdventTournamentGiftType(gift.type)) } : {}),
        eventCode: target?.id ?? "",
      };
    }),
  };
}

