import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ actor: vi.fn(), payout: vi.fn() }));
vi.mock("@/lib/admin-auth", () => ({ resolveCurrentServerActor: mocks.actor }));
vi.mock("@/features/weekly-staff-payout", () => ({
  getWeeklyStaffPayout: mocks.payout,
  getPreviousCompletedMoscowWeek: () => ({ from: "2026-12-07", to: "2026-12-13" }),
  isValidPayoutRange: (from: string, to: string) => /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to,
}));

const { GET } = await import("@/app/api/admin/payroll/weekly/route");

describe("GET /api/admin/payroll/weekly", () => {
  beforeEach(() => { mocks.actor.mockReset(); mocks.payout.mockReset(); });

  it("rejects anonymous and non-super-admin callers before reading payout data", async () => {
    mocks.actor.mockResolvedValueOnce(null).mockResolvedValueOnce({ role: "operator" });
    const anonymous = await GET(new Request("https://example.test/api/admin/payroll/weekly"));
    const operator = await GET(new Request("https://example.test/api/admin/payroll/weekly"));
    expect(anonymous.status).toBe(401);
    expect(operator.status).toBe(403);
    expect(mocks.payout).not.toHaveBeenCalled();
  });

  it("serves the default period with no-store caching to super-admin only", async () => {
    mocks.actor.mockResolvedValue({ role: "admin" });
    mocks.payout.mockResolvedValue({ range: { from: "2026-12-07", to: "2026-12-13" }, staff: [] });
    const response = await GET(new Request("https://example.test/api/admin/payroll/weekly"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(mocks.payout).toHaveBeenCalledWith({ from: "2026-12-07", to: "2026-12-13" });
  });

  it("rejects an invalid custom range", async () => {
    mocks.actor.mockResolvedValue({ role: "admin" });
    const response = await GET(new Request("https://example.test/api/admin/payroll/weekly?from=2026-12-14&to=2026-12-13"));
    expect(response.status).toBe(400);
    expect(mocks.payout).not.toHaveBeenCalled();
  });
});
