import { adminShiftRepository, dealerRepository, playerRepository } from "@/lib/repositories";
import type { AdminShiftRow, DealerShiftRow } from "@/lib/repositories";

export const STAFF_PAYROLL_TIME_ZONE = "Europe/Moscow";

export type PayoutRange = { from: string; to: string };
export type PayoutRole = "dealer" | "administrator";
export type PayoutShift = {
  id: string;
  role: PayoutRole;
  startedAt: string;
  endedAt: string;
  tournamentId: string | null;
  paidHours: number | null;
  accruedRub: number;
  taxiRub: number;
  payoutRub: number;
};
export type StaffPayout = {
  playerId: string;
  name: string;
  role: PayoutRole;
  shiftCount: number;
  paidHours: number;
  accruedRub: number;
  taxiRub: number;
  payoutRub: number;
  shifts: PayoutShift[];
};
export type ShiftAttention = {
  id: string;
  playerId: string;
  name: string;
  role: PayoutRole;
  startedAt: string;
  endedAt: string | null;
  reason: "open" | "missing_payout_data";
};

function datePartsInMoscow(date: Date): [number, number, number] {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: STAFF_PAYROLL_TIME_ZONE,
    year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value);
  return [part("year"), part("month"), part("day")];
}

function isoDateFromUtcCalendar(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

export function getPreviousCompletedMoscowWeek(now = new Date()): PayoutRange {
  const [year, month, day] = datePartsInMoscow(now);
  const today = new Date(Date.UTC(year, month - 1, day));
  const weekday = today.getUTCDay();
  const daysSinceMonday = (weekday + 6) % 7;
  const mondayThisWeek = new Date(today);
  mondayThisWeek.setUTCDate(today.getUTCDate() - daysSinceMonday);
  const mondayPreviousWeek = new Date(mondayThisWeek);
  mondayPreviousWeek.setUTCDate(mondayThisWeek.getUTCDate() - 7);
  const sundayPreviousWeek = new Date(mondayThisWeek);
  sundayPreviousWeek.setUTCDate(mondayThisWeek.getUTCDate() - 1);
  return { from: isoDateFromUtcCalendar(mondayPreviousWeek), to: isoDateFromUtcCalendar(sundayPreviousWeek) };
}

export function isValidPayoutRange(from: string, to: string): boolean {
  const valid = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
  return valid(from) && valid(to) && from <= to;
}

export function moscowDateStartUtc(date: string): string {
  return new Date(`${date}T00:00:00+03:00`).toISOString();
}

export function moscowDateAfterUtc(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  return moscowDateStartUtc(isoDateFromUtcCalendar(next));
}

type PayoutInputs = {
  dealers: DealerShiftRow[];
  administrators: AdminShiftRow[];
  openDealers: DealerShiftRow[];
  openAdministrators: AdminShiftRow[];
  names: Map<string, string>;
};

export function buildWeeklyStaffPayout(range: PayoutRange, input: PayoutInputs) {
  const grouped = new Map<string, StaffPayout>();
  const attention: ShiftAttention[] = [];
  const nameFor = (id: string) => input.names.get(id)?.trim() || "Сотрудник";
  const addCompleted = (role: PayoutRole, row: DealerShiftRow | AdminShiftRow) => {
    if (!row.ended_at) return;
    const isDealer = role === "dealer";
    const accruedRub = row.amount_rub;
    const paidHours = isDealer ? (row as DealerShiftRow).paid_hours : null;
    if (accruedRub == null || (isDealer && paidHours == null)) {
      attention.push({ id: row.id, playerId: isDealer ? (row as DealerShiftRow).dealer_player_id : (row as AdminShiftRow).admin_player_id,
        name: nameFor(isDealer ? (row as DealerShiftRow).dealer_player_id : (row as AdminShiftRow).admin_player_id),
        role, startedAt: row.started_at, endedAt: row.ended_at, reason: "missing_payout_data" });
      return;
    }
    const playerId = isDealer ? (row as DealerShiftRow).dealer_player_id : (row as AdminShiftRow).admin_player_id;
    const taxiRub = isDealer ? (row as DealerShiftRow).taxi_allowance_rub : 0;
    const key = `${role}:${playerId}`;
    const summary = grouped.get(key) ?? {
      playerId, name: nameFor(playerId), role, shiftCount: 0, paidHours: 0,
      accruedRub: 0, taxiRub: 0, payoutRub: 0, shifts: [],
    };
    const payoutRub = accruedRub + taxiRub;
    summary.shiftCount += 1;
    summary.paidHours += paidHours ?? 0;
    summary.accruedRub += accruedRub;
    summary.taxiRub += taxiRub;
    summary.payoutRub += payoutRub;
    summary.shifts.push({ id: row.id, role, startedAt: row.started_at, endedAt: row.ended_at,
      tournamentId: row.tournament_id, paidHours, accruedRub, taxiRub, payoutRub });
    grouped.set(key, summary);
  };
  input.dealers.forEach((row) => addCompleted("dealer", row));
  input.administrators.forEach((row) => addCompleted("administrator", row));

  const addOpen = (role: PayoutRole, row: DealerShiftRow | AdminShiftRow) => {
    const playerId = role === "dealer" ? (row as DealerShiftRow).dealer_player_id : (row as AdminShiftRow).admin_player_id;
    attention.push({ id: row.id, playerId, name: nameFor(playerId), role, startedAt: row.started_at,
      endedAt: null, reason: "open" });
  };
  input.openDealers.forEach((row) => addOpen("dealer", row));
  input.openAdministrators.forEach((row) => addOpen("administrator", row));

  const staff = Array.from(grouped.values()).sort((a, b) => a.name.localeCompare(b.name, "ru") || a.role.localeCompare(b.role));
  const subtotal = (role: PayoutRole) => staff.filter((entry) => entry.role === role)
    .reduce((sum, entry) => sum + entry.payoutRub, 0);
  return {
    range,
    timeZone: STAFF_PAYROLL_TIME_ZONE,
    convention: "Смена относится к дате начала по Москве; ночная смена целиком остаётся в дне начала.",
    staff,
    subtotals: { dealerRub: subtotal("dealer"), administratorRub: subtotal("administrator"),
      grandTotalRub: staff.reduce((sum, entry) => sum + entry.payoutRub, 0) },
    attention,
  };
}

export async function getWeeklyStaffPayout(range: PayoutRange) {
  const start = moscowDateStartUtc(range.from);
  const end = moscowDateAfterUtc(range.to);
  const [dealers, administrators, openDealers, openAdministrators] = await Promise.all([
    dealerRepository.listShiftsStartedBetween(start, end),
    adminShiftRepository.listShiftsStartedBetween(start, end),
    dealerRepository.listOpenShifts(),
    adminShiftRepository.listOpenShifts(),
  ]);
  const ids = Array.from(new Set([
    ...dealers.map((row) => row.dealer_player_id), ...administrators.map((row) => row.admin_player_id),
    ...openDealers.map((row) => row.dealer_player_id), ...openAdministrators.map((row) => row.admin_player_id),
  ]));
  const players = await playerRepository.findSummariesByIds(ids);
  const names = new Map(players.map((player) => [player.id, player.display_name]));
  return buildWeeklyStaffPayout(range, { dealers, administrators, openDealers, openAdministrators, names });
}
