import { beforeEach, describe, expect, it, vi } from "vitest";
import { getFinancePayrollBounds, getFinancePayrollExport, InvalidFinancePayrollRangeError } from "@/features/finance-payroll-export";

const mocks = vi.hoisted(() => ({
  dealers: vi.fn(), admins: vi.fn(), players: vi.fn(),
}));
vi.mock("@/lib/repositories", () => ({
  dealerRepository: { listShiftsStartedBetween: mocks.dealers },
  adminShiftRepository: { listShiftsStartedBetween: mocks.admins },
  playerRepository: { findSummariesByIds: mocks.players },
}));

describe("Finance payroll source export", () => {
  beforeEach(() => {
    mocks.dealers.mockReset().mockResolvedValue([]);
    mocks.admins.mockReset().mockResolvedValue([]);
    mocks.players.mockReset().mockResolvedValue([]);
  });

  it("maps inclusive Moscow dates to a half-open UTC range and enforces a 31-day bound", () => {
    expect(getFinancePayrollBounds({ from: "2026-12-07", to: "2026-12-13" })).toEqual({
      startInclusive: "2026-12-06T21:00:00.000Z",
      endExclusive: "2026-12-13T21:00:00.000Z",
    });
    expect(() => getFinancePayrollBounds({ from: "2026-12-01", to: "2027-01-01" }))
      .toThrow(InvalidFinancePayrollRangeError);
    expect(() => getFinancePayrollBounds({ from: "2026-02-30", to: "2026-03-01" }))
      .toThrow(InvalidFinancePayrollRangeError);
  });

  it("exports minimal stored shift facts, includes unlinked/overnight shifts, and keeps roles distinct", async () => {
    mocks.dealers.mockResolvedValue([
      {
        id: "d-shift", dealer_player_id: "player-1", started_at: "2026-12-07T21:30:00.000Z",
        ended_at: "2026-12-08T02:00:00.000Z", amount_rub: 3500, paid_hours: 5,
        taxi_allowance_rub: 500, tournament_id: null,
      },
      {
        id: "d-open", dealer_player_id: "player-1", started_at: "2026-12-09T10:00:00.000Z",
        ended_at: null, amount_rub: null, paid_hours: null, taxi_allowance_rub: 0, tournament_id: null,
      },
    ]);
    mocks.admins.mockResolvedValue([{
      id: "a-shift", admin_player_id: "player-1", started_at: "2026-12-08T10:00:00.000Z",
      ended_at: "2026-12-08T18:00:00.000Z", amount_rub: 4200, tournament_id: null,
    }]);
    mocks.players.mockResolvedValue([{ id: "player-1", display_name: "Сотрудник Один" }]);

    const result = await getFinancePayrollExport({ from: "2026-12-07", to: "2026-12-13" });
    expect(result.staff).toHaveLength(2);
    expect(result.staff.map((entry) => [entry.role, entry.shifts.length])).toEqual([["administrator", 1], ["dealer", 2]]);
    const dealer = result.staff.find((entry) => entry.role === "dealer")!.shifts[0]!;
    expect(dealer).toMatchObject({ amountRub: 3500, paidHours: 5, taxiAllowanceRub: 500, tournamentId: null });
    expect(result.staff.find((entry) => entry.role === "dealer")!.shifts[1])
      .toMatchObject({ endedAt: null, amountRub: null, paidHours: null });
    expect(mocks.dealers).toHaveBeenCalledWith("2026-12-06T21:00:00.000Z", "2026-12-13T21:00:00.000Z");
    expect(mocks.admins).toHaveBeenCalledWith("2026-12-06T21:00:00.000Z", "2026-12-13T21:00:00.000Z");
  });
});
