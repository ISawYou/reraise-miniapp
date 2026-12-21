export const ADVENT_2026_CLAIM_END_UTC = new Date("2026-12-31T21:00:00.000Z");
const MOSCOW_OFFSET_MS = 3 * 60 * 60 * 1000;

export function moscowDateParts(date: Date): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Moscow",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: value("year"), month: value("month"), day: value("day") };
}

export function advent2026DoorStartUtc(day: number): Date {
  return new Date(Date.UTC(2026, 11, day) - MOSCOW_OFFSET_MS);
}

export function advent2026CalendarYearBoundsUtc(): { start: Date; end: Date } {
  return {
    start: new Date("2025-12-31T21:00:00.000Z"),
    end: new Date("2026-12-31T21:00:00.000Z"),
  };
}
