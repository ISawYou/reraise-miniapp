import { adminShiftRepository, dealerRepository, playerRepository } from "@/lib/repositories";

export const FINANCE_PAYROLL_TIME_ZONE = "Europe/Moscow";
export const FINANCE_PAYROLL_MAX_RANGE_DAYS = 31;

export type FinancePayrollRange = { from: string; to: string };
export type FinancePayrollShift = {
  shiftId: string;
  startedAt: string;
  endedAt: string | null;
  amountRub: number | null;
  paidHours: number | null;
  taxiAllowanceRub: number;
  tournamentId: string | null;
};
export type FinancePayrollStaff = {
  playerId: string;
  name: string;
  role: "dealer" | "administrator";
  shifts: FinancePayrollShift[];
};

export class InvalidFinancePayrollRangeError extends Error {
  constructor() {
    super("Payroll export requires a valid date range of at most 31 days");
    this.name = "InvalidFinancePayrollRangeError";
  }
}

function parseDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return parsed.toISOString().slice(0, 10) === value ? parsed : null;
}

export function getFinancePayrollBounds(range: FinancePayrollRange) {
  const from = parseDate(range.from);
  const to = parseDate(range.to);
  if (!from || !to || range.from > range.to) throw new InvalidFinancePayrollRangeError();
  const days = Math.floor((to.getTime() - from.getTime()) / 86_400_000) + 1;
  if (days > FINANCE_PAYROLL_MAX_RANGE_DAYS) throw new InvalidFinancePayrollRangeError();

  const next = new Date(to);
  next.setUTCDate(next.getUTCDate() + 1);
  const moscowBoundary = (day: string) => new Date(`${day}T00:00:00+03:00`).toISOString();
  return { startInclusive: moscowBoundary(range.from), endExclusive: moscowBoundary(next.toISOString().slice(0, 10)) };
}

export async function getFinancePayrollExport(range: FinancePayrollRange) {
  const { startInclusive, endExclusive } = getFinancePayrollBounds(range);
  const [dealerShifts, adminShifts] = await Promise.all([
    dealerRepository.listShiftsStartedBetween(startInclusive, endExclusive),
    adminShiftRepository.listShiftsStartedBetween(startInclusive, endExclusive),
  ]);
  const playerIds = Array.from(new Set([
    ...dealerShifts.map((shift) => shift.dealer_player_id),
    ...adminShifts.map((shift) => shift.admin_player_id),
  ]));
  const players = await playerRepository.findSummariesByIds(playerIds);
  const nameById = new Map(players.map((player) => [player.id, player.display_name.trim() || "Сотрудник"]));

  const staffByKey = new Map<string, FinancePayrollStaff>();
  const addShift = (playerId: string, role: FinancePayrollStaff["role"], shift: FinancePayrollShift) => {
    const key = `${role}:${playerId}`;
    const item = staffByKey.get(key) ?? {
      playerId,
      name: nameById.get(playerId) ?? "Сотрудник",
      role,
      shifts: [],
    };
    item.shifts.push(shift);
    staffByKey.set(key, item);
  };
  for (const shift of dealerShifts) {
    addShift(shift.dealer_player_id, "dealer", {
        shiftId: shift.id,
        startedAt: shift.started_at,
        endedAt: shift.ended_at,
        amountRub: shift.amount_rub,
        paidHours: shift.paid_hours,
        taxiAllowanceRub: shift.taxi_allowance_rub,
        tournamentId: shift.tournament_id,
    });
  }
  for (const shift of adminShifts) {
    addShift(shift.admin_player_id, "administrator", {
        shiftId: shift.id,
        startedAt: shift.started_at,
        endedAt: shift.ended_at,
        amountRub: shift.amount_rub,
        paidHours: null,
        taxiAllowanceRub: 0,
        tournamentId: shift.tournament_id,
    });
  }
  const staff = Array.from(staffByKey.values())
    .sort((a, b) => a.name.localeCompare(b.name, "ru") || a.role.localeCompare(b.role));

  return { range, timeZone: FINANCE_PAYROLL_TIME_ZONE, staff };
}
