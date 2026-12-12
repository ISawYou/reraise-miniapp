const ENABLED_VALUES = new Set(["1", "true", "on"]);
export const WINTER_EDITION_EXPIRES_AT = "2027-01-31T23:59:59Z";

/** Server-controlled, opt-in seasonal presentation switch. */
export function getWinterEditionConfig() {
  const raw = process.env.RERAISE_WINTER_EDITION?.trim().toLowerCase() ?? "";
  const expiresAt = process.env.RERAISE_WINTER_EDITION_EXPIRES_AT ?? WINTER_EDITION_EXPIRES_AT;
  const expiresAtMs = Date.parse(expiresAt);
  const enabled = ENABLED_VALUES.has(raw) && Number.isFinite(expiresAtMs) && Date.now() < expiresAtMs;

  return { enabled, expiresAt } as const;
}

export function isWinterEditionEnabled() {
  return getWinterEditionConfig().enabled;
}
