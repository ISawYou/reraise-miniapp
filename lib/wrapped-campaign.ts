export function isWrappedPubliclyAvailable(now = new Date()): boolean {
  if (process.env.WRAPPED_2026_ENABLED !== "true") return false;
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Moscow", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
  return date >= "2026-12-22";
}

export function isWrappedOwnerPreviewAvailable(): boolean {
  return process.env.NODE_ENV === "development" && process.env.WRAPPED_2026_OWNER_PREVIEW === "true";
}
