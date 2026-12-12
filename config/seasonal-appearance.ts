export const SEASONAL_APPEARANCE_KEY = "seasonal_appearance";
export type SeasonalAppearance = {
  enabled: boolean;
  avatarHats: boolean;
  animatedSnow: boolean;
  garlands: boolean;
  holidayBanner: boolean;
  expiresOn: string;
};

export const DEFAULT_SEASONAL_APPEARANCE: SeasonalAppearance = {
  enabled: false, avatarHats: true, animatedSnow: true, garlands: true, holidayBanner: true, expiresOn: "2027-01-15",
};

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
export function isValidMoscowDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00+03:00`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function validateSeasonalAppearance(value: unknown): SeasonalAppearance | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (typeof row.enabled !== "boolean" || typeof row.avatarHats !== "boolean" || typeof row.animatedSnow !== "boolean" || typeof row.garlands !== "boolean" || typeof row.holidayBanner !== "boolean" || !(row.expiresOn === "" || isValidMoscowDate(row.expiresOn)) || (row.enabled && !isValidMoscowDate(row.expiresOn))) return null;
  return { enabled: row.enabled, avatarHats: row.avatarHats, animatedSnow: row.animatedSnow, garlands: row.garlands, holidayBanner: row.holidayBanner, expiresOn: row.expiresOn as string };
}

export function isSeasonalAppearanceActive(settings: SeasonalAppearance, now = new Date()) {
  if (!settings.enabled || !isValidMoscowDate(settings.expiresOn)) return false;
  return now.getTime() <= new Date(`${settings.expiresOn}T23:59:59+03:00`).getTime();
}

export function isSeasonalAppearanceForcedOff(value = process.env.RERAISE_WINTER_EDITION) {
  const normalized = value?.trim().toLowerCase();
  return normalized === "0" || normalized === "false" || normalized === "off";
}
