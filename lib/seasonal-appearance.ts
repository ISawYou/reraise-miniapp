import "server-only";
import { getAppSetting } from "@/lib/app-settings";
import { DEFAULT_SEASONAL_APPEARANCE, isSeasonalAppearanceActive, isSeasonalAppearanceForcedOff, SEASONAL_APPEARANCE_KEY, validateSeasonalAppearance } from "@/config/seasonal-appearance";

export async function getSeasonalAppearance() {
  const stored = validateSeasonalAppearance(await getAppSetting(SEASONAL_APPEARANCE_KEY)) ?? DEFAULT_SEASONAL_APPEARANCE;
  const active = isSeasonalAppearanceActive(stored);
  const forcedOff = isSeasonalAppearanceForcedOff(process.env.RERAISE_WINTER_EDITION);
  const enabled = active && !forcedOff;
  return {
    settings: stored,
    enabled,
    avatarHats: enabled && stored.avatarHats,
    animatedSnow: enabled && stored.animatedSnow,
    garlands: enabled && stored.garlands,
    holidayBanner: enabled && stored.holidayBanner,
    expiresAt: stored.expiresOn ? `${stored.expiresOn}T23:59:59+03:00` : null,
    forcedOff,
  };
}
