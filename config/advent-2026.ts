export const ADVENT_2026_SETTING_KEY = "reraise_advent_2026";
export const ADVENT_2026_DAYS = [23, 24, 25, 26, 27, 28, 29, 30] as const;
export type Advent2026DayNumber = (typeof ADVENT_2026_DAYS)[number];
export const ADVENT_2026_CONTENT_TYPES = [
  "wrapped",
  "memorial_trophy",
  "collectible",
  "personal_card",
  "announcement",
  "message",
] as const;
export type Advent2026ContentType = (typeof ADVENT_2026_CONTENT_TYPES)[number];

export type Advent2026Day = {
  day: Advent2026DayNumber;
  published: boolean;
  title: string;
  description: string;
  imageUrl: string;
  contentType: Advent2026ContentType;
  targetUrl: string;
  itemCode: string;
  message: string;
};

export type Advent2026Config = {
  enabled: boolean;
  days: Advent2026Day[];
};

const draft = (day: Advent2026DayNumber): Advent2026Day => ({
  day,
  published: false,
  title: day === 23 ? "RERAISE WRAPPED 2026" : day === 30 ? "Памятный трофей RERAISE 2026" : "",
  description: "",
  imageUrl: "",
  contentType: day === 23 ? "wrapped" : day === 30 ? "memorial_trophy" : "message",
  targetUrl: day === 23 ? "/wrapped/2026" : "",
  itemCode: day === 30 ? "reraise-2026-memorial" : "",
  message: "",
});

export const DEFAULT_ADVENT_2026_CONFIG: Advent2026Config = {
  enabled: false,
  days: ADVENT_2026_DAYS.map(draft),
};

export function validateAdvent2026Config(value: unknown): Advent2026Config | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.enabled !== "boolean" || !Array.isArray(raw.days) || raw.days.length !== 8) return null;
  const days: Advent2026Day[] = [];
  for (const expected of ADVENT_2026_DAYS) {
    const item = raw.days.find((entry) => entry && typeof entry === "object" && (entry as Record<string, unknown>).day === expected) as Record<string, unknown> | undefined;
    if (!item || typeof item.published !== "boolean") return null;
    const strings = ["title", "description", "imageUrl", "targetUrl", "itemCode", "message"] as const;
    if (strings.some((key) => typeof item[key] !== "string")) return null;
    const title = item.title as string;
    const description = item.description as string;
    const imageUrl = item.imageUrl as string;
    const targetUrl = item.targetUrl as string;
    const itemCode = item.itemCode as string;
    const message = item.message as string;
    if (title.length > 120 || description.length > 1200 || message.length > 4000 || imageUrl.length > 500 || targetUrl.length > 300 || itemCode.length > 100) return null;
    if (typeof item.contentType !== "string" || !ADVENT_2026_CONTENT_TYPES.includes(item.contentType as Advent2026ContentType)) return null;
    if (imageUrl && (!imageUrl.startsWith("/") || imageUrl.startsWith("//"))) return null;
    if (targetUrl && (!targetUrl.startsWith("/") || targetUrl.startsWith("//"))) return null;
    const contentType = item.contentType as Advent2026ContentType;
    if (expected === 23 && contentType !== "wrapped") return null;
    if (expected === 30 && contentType !== "memorial_trophy") return null;
    if (expected === 23 && contentType === "wrapped" && targetUrl !== "/wrapped/2026") return null;
    if (expected === 30 && item.published && itemCode !== "reraise-2026-memorial") return null;
    if (item.published) {
      if (!title.trim()) return null;
      if (contentType === "wrapped" && (expected !== 23 || targetUrl !== "/wrapped/2026")) return null;
      if ((contentType === "memorial_trophy" || contentType === "collectible") && !itemCode.trim()) return null;
      if (contentType === "personal_card" && !message.trim() && !description.trim()) return null;
      if (contentType === "announcement" && !message.trim() && !description.trim()) return null;
      if (contentType === "message" && !message.trim()) return null;
    }
    days.push({ day: expected, published: item.published, title, description, imageUrl, contentType, targetUrl, itemCode, message });
  }
  return { enabled: raw.enabled, days };
}
