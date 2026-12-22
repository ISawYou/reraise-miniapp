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

export type Advent2026Config = { enabled: boolean; days: Advent2026Day[] };

const draft = (day: Advent2026DayNumber): Advent2026Day => ({
  day,
  published: false,
  title: day === 22 ? "RERAISE WRAPPED 2026" : day === 30 ? "Памятная награда RERAISE 2026" : "",
  description: "",
  imageUrl: "",
  contentType: day === 22 ? "wrapped" : day === 30 ? "memorial_trophy" : "message",
  targetUrl: day === 22 ? "/wrapped/2026" : "",
  itemCode: day === 30 ? "reraise-2026-memorial" : "",
  message: "",
  gifts: [],
  dailyBudget: null,
});

export const DEFAULT_ADVENT_2026_CONFIG: Advent2026Config = { enabled: false, days: ADVENT_2026_DAYS.map(draft) };

export function validateAdvent2026Config(value: unknown): Advent2026Config | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.enabled !== "boolean" || !Array.isArray(raw.days) || raw.days.length !== ADVENT_2026_DAYS.length) return null;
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
      if (gift.type.startsWith("stack_") || ["free_entry", "free_reentry", "free_addon"].includes(gift.type as string)) {
        // Tournament benefits can be stored for future policy review, but are never issued automatically.
        if (gift.active) return null;
      }
      if (gift.type.startsWith("bar_discount_") && gift.maxDiscount === null) return null;
      gifts.push(gift as unknown as Advent2026Gift);
    }
    if (item.dailyBudget !== null && (!Number.isInteger(item.dailyBudget) || (item.dailyBudget as number) < 0 || (item.dailyBudget as number) > 100000000)) return null;
    const contentType = item.contentType;
    if (expected === 22 && (contentType !== "wrapped" || targetUrl !== "/wrapped/2026")) return null;
    if (expected !== 22 && contentType !== "message" && contentType !== "memorial_trophy") return null;
    if (expected === 30 && contentType !== "memorial_trophy") return null;
    if (item.published && expected === 22 && !String(item.title).trim()) return null;
    if (item.published && expected !== 22 && gifts.filter((gift) => gift.active && gift.weight > 0).length === 0) return null;
    days.push({ day: expected, published: item.published, title: item.title as string, description: item.description as string, imageUrl, contentType: contentType as Advent2026Day["contentType"], targetUrl, itemCode: item.itemCode as string, message: item.message as string, gifts, dailyBudget: item.dailyBudget as number | null });
  }
  return { enabled: raw.enabled, days };
}
