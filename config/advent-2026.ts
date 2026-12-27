import { RERAISE_2026_MEDAL_URL } from "@/config/achievement-visuals";

export const ADVENT_2026_SETTING_KEY = "reraise_advent_2026";
export const ADVENT_2026_DAYS = [22, 23, 24, 25, 26, 27, 28, 29, 30] as const;
export type Advent2026DayNumber = (typeof ADVENT_2026_DAYS)[number];

export const ADVENT_2026_GIFT_TYPES = [
  "free_tea", "free_coffee", "free_soft_drink", "bar_discount_10", "bar_discount_20", "bar_discount_30",
  "free_entry", "free_reentry", "free_addon", "stack_5000", "stack_10000",
  "digital_surprise",
] as const;
export type Advent2026GiftType = (typeof ADVENT_2026_GIFT_TYPES)[number];

export type Advent2026Gift = {
  id: string;
  type: Advent2026GiftType;
  title: string;
  description: string;
  imageUrl: string;
  active: boolean;
  weight: number;
  maxIssues: number | null;
  estimatedCost: number;
  maxDiscount: number | null;
  validDays: number;
  eventCode: string;
};

export type Advent2026Day = {
  day: Advent2026DayNumber;
  published: boolean;
  title: string;
  description: string;
  imageUrl: string;
  contentType: "wrapped" | "memorial_trophy" | "message";
  targetUrl: string;
  itemCode: string;
  message: string;
  gifts: Advent2026Gift[];
  dailyBudget: number | null;
};

export const RERAISE_2026_COLLECTIBLE_CODE = "reraise_2026" as const;
export const RERAISE_2026_COLLECTIBLE_DAY = {
  day: 28,
  published: true,
  title: "РЕРЕЙЗ 2026",
  description: "Этот год мы провели вместе. Памятная медаль уже в твоём профиле.",
  imageUrl: RERAISE_2026_MEDAL_URL,
  contentType: "memorial_trophy",
  targetUrl: "",
  itemCode: RERAISE_2026_COLLECTIBLE_CODE,
  message: "Этот год мы провели вместе. Памятная медаль уже в твоём профиле.",
  gifts: [],
  dailyBudget: null,
} as const satisfies Advent2026Day;

/** Enforce the one-time 28 December collectible while retaining every other door. */
export function withReraise2026CollectibleDay(config: Advent2026Config): Advent2026Config {
  return {
    ...config,
    days: config.days.map((day) => day.day === 28 ? { ...RERAISE_2026_COLLECTIBLE_DAY } : day),
  };
}

/** v2 removes inventory/budget caps and requires a real-gift pool for every door. */
export type Advent2026Config = { enabled: boolean; distributionVersion?: 2; tournamentBindingVersion?: 1; days: Advent2026Day[] };

export type AdventTournamentTarget = {
  id: string;
  title?: string;
  startAt?: string | Date;
  kind: string;
  tournamentType: string;
  startingStack: number | null;
  maxReEntries: number | null;
  reentryFeeRub?: number | null;
  isFinal: boolean;
  /** Must come from an explicit tournament rule; the current schema has none. */
  supportsAddons?: boolean;
  /** Approved for this Advent door by the owner where the schedule row has no field. */
  supportsReEntries?: boolean;
};

const ADVENT_TOURNAMENT_GIFT_TYPES = new Set<Advent2026GiftType>([
  "stack_5000", "stack_10000", "free_entry", "free_reentry", "free_addon",
]);

export function isAdventTournamentGiftType(type: Advent2026GiftType): boolean {
  return ADVENT_TOURNAMENT_GIFT_TYPES.has(type);
}

export function isAdventTournamentGiftCompatible(type: Advent2026GiftType, target: AdventTournamentTarget): boolean {
  if (type === "stack_5000" || type === "stack_10000") {
    // Staff applies the chip bonus at the initial seating; legacy schedule
    // rows may not store the otherwise standard tournament starting stack.
    return target.kind !== "cash" && (target.startingStack === null || target.startingStack > 0);
  }
  if (type === "free_entry") return target.kind === "paid";
  if (type === "free_reentry") return target.kind !== "cash" && (target.supportsReEntries === true || (target.kind === "paid" && target.maxReEntries !== null && target.maxReEntries > 0 && target.reentryFeeRub !== null && target.reentryFeeRub !== undefined && target.reentryFeeRub > 0));
  // Advent supplies this flag only for an exact campaign date, based on the
  // owner's explicit confirmation. No global tournament rule is inferred.
  if (type === "free_addon") return target.supportsAddons === true;
  return false;
}

export function isValidTournamentId(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

const draft = (day: Advent2026DayNumber): Advent2026Day => ({
  day,
  published: false,
  title: day === 22 ? "Итоги года 2026" : "",
  description: "",
  imageUrl: "",
  contentType: day === 22 ? "wrapped" : "message",
  targetUrl: day === 22 ? "/wrapped/2026" : "",
  itemCode: "",
  message: "",
  gifts: [],
  dailyBudget: null,
});

export const DEFAULT_ADVENT_2026_CONFIG: Advent2026Config = { enabled: false, days: ADVENT_2026_DAYS.map(draft) };

export function validateAdvent2026Config(value: unknown): Advent2026Config | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.enabled !== "boolean" || (raw.distributionVersion !== undefined && raw.distributionVersion !== 2) || (raw.tournamentBindingVersion !== undefined && raw.tournamentBindingVersion !== 1) || !Array.isArray(raw.days) || raw.days.length !== ADVENT_2026_DAYS.length) return null;
  const days: Advent2026Day[] = [];
  for (const expected of ADVENT_2026_DAYS) {
    const item = raw.days.find((entry) => entry && typeof entry === "object" && (entry as Record<string, unknown>).day === expected) as Record<string, unknown> | undefined;
    if (!item || typeof item.published !== "boolean") return null;
    const str = (key: string, max: number) => typeof item[key] === "string" && (item[key] as string).length <= max;
    if (![str("title", 120), str("description", 1200), str("imageUrl", 500), str("targetUrl", 300), str("itemCode", 100), str("message", 4000)].every(Boolean)) return null;
    const imageUrl = item.imageUrl as string, targetUrl = item.targetUrl as string;
    if ((imageUrl && (!imageUrl.startsWith("/") || imageUrl.startsWith("//"))) || (targetUrl && (!targetUrl.startsWith("/") || targetUrl.startsWith("//")))) return null;
    if (!Array.isArray(item.gifts) || (item.gifts as unknown[]).length > 40) return null;
    const gifts: Advent2026Gift[] = [];
    const ids = new Set<string>();
    for (const rawGift of item.gifts as unknown[]) {
      if (!rawGift || typeof rawGift !== "object" || Array.isArray(rawGift)) return null;
      const gift = rawGift as Record<string, unknown>;
      if (typeof gift.id !== "string" || !/^[a-z0-9_-]{1,48}$/.test(gift.id) || ids.has(gift.id)) return null;
      ids.add(gift.id);
      if (typeof gift.type !== "string" || !ADVENT_2026_GIFT_TYPES.includes(gift.type as Advent2026GiftType)) return null;
      if (typeof gift.title !== "string" || !gift.title.trim() || gift.title.length > 120 || typeof gift.description !== "string" || gift.description.length > 1200) return null;
      if (typeof gift.imageUrl !== "string" || gift.imageUrl.length > 500 || (gift.imageUrl && (!gift.imageUrl.startsWith("/") || gift.imageUrl.startsWith("//")))) return null;
      if (typeof gift.active !== "boolean" || !Number.isInteger(gift.weight) || (gift.weight as number) < 0 || (gift.weight as number) > 100000) return null;
      if (gift.maxIssues !== null && (!Number.isInteger(gift.maxIssues) || (gift.maxIssues as number) < 1 || (gift.maxIssues as number) > 100000)) return null;
      if (!Number.isInteger(gift.estimatedCost) || (gift.estimatedCost as number) < 0 || (gift.estimatedCost as number) > 10000000) return null;
      if (gift.maxDiscount !== null && (!Number.isInteger(gift.maxDiscount) || (gift.maxDiscount as number) < 0 || (gift.maxDiscount as number) > 1000000)) return null;
      if (!Number.isInteger(gift.validDays) || (gift.validDays as number) < 1 || (gift.validDays as number) > 365) return null;
      if (typeof gift.eventCode !== "string" || gift.eventCode.length > 100) return null;
      if (isAdventTournamentGiftType(gift.type as Advent2026GiftType)) {
        if (gift.eventCode && !isValidTournamentId(gift.eventCode as string)) return null;
        if (gift.active && (gift.weight as number) > 0 && !gift.eventCode && raw.tournamentBindingVersion !== 1) return null;
      }
      if (raw.distributionVersion === 2 && gift.type === "digital_surprise") return null;
      if (raw.distributionVersion === 2 && gift.maxIssues !== null) return null;
      if (raw.distributionVersion !== 2 && gift.type.startsWith("bar_discount_") && gift.maxDiscount === null) return null;
      gifts.push(gift as unknown as Advent2026Gift);
    }
    if (item.dailyBudget !== null && (!Number.isInteger(item.dailyBudget) || (item.dailyBudget as number) < 0 || (item.dailyBudget as number) > 100000000)) return null;
    if (raw.distributionVersion === 2 && item.dailyBudget !== null) return null;
    const contentType = item.contentType;
    if (expected === 22 && (contentType !== "wrapped" || targetUrl !== "/wrapped/2026")) return null;
    if (expected !== 22 && contentType !== "message" && contentType !== "memorial_trophy") return null;
    if (expected === 30 && raw.distributionVersion === 2 && contentType !== "message") return null;
    if (item.published && expected === 22 && !String(item.title).trim()) return null;
    const annualCollectibleDay = expected === 28 && item.itemCode === RERAISE_2026_COLLECTIBLE_CODE && contentType === "memorial_trophy";
    if (item.published && expected !== 22 && !annualCollectibleDay && gifts.filter((gift) => gift.active && gift.weight > 0 && !isAdventTournamentGiftType(gift.type) && gift.type !== "digital_surprise").length === 0) return null;
    days.push({ day: expected, published: item.published, title: item.title as string, description: item.description as string, imageUrl, contentType: contentType as Advent2026Day["contentType"], targetUrl, itemCode: item.itemCode as string, message: item.message as string, gifts, dailyBudget: item.dailyBudget as number | null });
  }
  return { enabled: raw.enabled, ...(raw.distributionVersion === 2 ? { distributionVersion: 2 as const } : {}), ...(raw.tournamentBindingVersion === 1 ? { tournamentBindingVersion: 1 as const } : {}), days };
}
