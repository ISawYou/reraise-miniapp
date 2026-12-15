import { describe, expect, it } from "vitest";
import {
  buildWeeklyStaffPayout,
  getPreviousCompletedMoscowWeek,
  isValidPayoutRange,
  moscowDateAfterUtc,
  moscowDateStartUtc,
} from "@/features/weekly-staff-payout";
import type { AdminShiftRow, DealerShiftRow } from "@/lib/repositories";

const dealer = (overrides: Partial<DealerShiftRow> = {}): DealerShiftRow => ({
  id: "dealer-shift", dealer_player_id: "staff-1", started_at: "2026-12-07T21:30:00.000Z",
  ended_at: "2026-12-08T02:00:00.000Z", hourly_rate_rub: 700, worked_minutes: 270,
  paid_hours: 5, amount_rub: 3500, taxi_allowance_rub: 500, tournament_id: null,
  created_by_player_id: null, ended_by_player_id: null, created_at: "2026-12-07T21:30:00.000Z",
  updated_at: "2026-12-08T02:00:00.000Z", ...overrides,
});

const admin = (overrides: Partial<AdminShiftRow> = {}): AdminShiftRow => ({
  id: "admin-shift", admin_player_id: "staff-1", started_at: "2026-12-08T10:00:00.000Z",
  ended_at: "2026-12-08T18:00:00.000Z", amount_rub: 4200, tournament_id: "tournament-1",
  created_by_player_id: null, ended_by_player_id: null, updated_by_player_id: null,
  created_at: "2026-12-08T10:00:00.000Z", updated_at: "2026-12-08T18:00:00.000Z", ...overrides,
});

describe("weekly staff payout", () => {
  it("uses the previous completed Monday-Sunday week in Moscow", () => {
    expect(getPreviousCompletedMoscowWeek(new Date("2026-12-15T00:30:00Z")))
      .toEqual({ from: "2026-12-07", to: "2026-12-13" });
    expect(getPreviousCompletedMoscowWeek(new Date("2026-12-14T00:30:00Z")))
      .toEqual({ from: "2026-12-07", to: "2026-12-13" });
  });

  it("converts inclusive Moscow dates into a half-open UTC query range", () => {
    expect(moscowDateStartUtc("2026-12-07")).toBe("2026-12-06T21:00:00.000Z");
    expect(moscowDateAfterUtc("2026-12-13")).toBe("2026-12-13T21:00:00.000Z");
    expect(isValidPayoutRange("2026-12-07", "2026-12-13")).toBe(true);
    expect(isValidPayoutRange("2026-02-30", "2026-03-01")).toBe(false);
    expect(isValidPayoutRange("2026-12-14", "2026-12-13")).toBe(false);
  });

  it("uses frozen amounts, includes unlinked shifts, separates roles, and excludes open/unreliable shifts", () => {
    const result = buildWeeklyStaffPayout({ from: "2026-12-07", to: "2026-12-13" }, {
      dealers: [dealer()],
      administrators: [admin()],
      openDealers: [dealer({ id: "open-dealer", ended_at: null, amount_rub: null, paid_hours: null, tournament_id: null })],
      openAdministrators: [admin({ id: "open-admin", ended_at: null })],
      names: new Map([["staff-1", "Сотрудник Один"]]),
    });

    expect(result.staff).toHaveLength(2);
    expect(result.staff.map((entry) => [entry.role, entry.shiftCount, entry.paidHours, entry.accruedRub, entry.taxiRub, entry.payoutRub]))
      .toEqual([["administrator", 1, 0, 4200, 0, 4200], ["dealer", 1, 5, 3500, 500, 4000]]);
    expect(result.subtotals).toEqual({ dealerRub: 4000, administratorRub: 4200, grandTotalRub: 8200 });
    expect(result.staff.find((entry) => entry.role === "dealer")?.shifts[0]?.tournamentId).toBeNull();
    expect(result.attention.map((item) => item.reason).sort()).toEqual(["open", "open"]);
  });

  it("flags a completed dealer shift with missing stored payout fields for review", () => {
    const result = buildWeeklyStaffPayout({ from: "2026-12-07", to: "2026-12-13" }, {
      dealers: [dealer({ amount_rub: null })], administrators: [], openDealers: [], openAdministrators: [],
      names: new Map([["staff-1", "Сотрудник Один"]]),
    });
    expect(result.staff).toHaveLength(0);
    expect(result.subtotals.grandTotalRub).toBe(0);
    expect(result.attention[0]?.reason).toBe("missing_payout_data");
  });
});
