import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ authorized: vi.fn(), exportPayroll: vi.fn() }));
vi.mock("@/lib/finance-sync-auth", () => ({ verifyFinanceSyncRequest: mocks.authorized }));
vi.mock("@/features/finance-payroll-export", () => ({
  getFinancePayrollExport: mocks.exportPayroll,
  InvalidFinancePayrollRangeError: class InvalidFinancePayrollRangeError extends Error {},
}));

const { GET } = await import("@/app/api/internal/finance/payroll/route");

describe("GET /api/internal/finance/payroll", () => {
  beforeEach(() => { mocks.authorized.mockReset(); mocks.exportPayroll.mockReset(); });

  it("requires the existing finance bearer authorization before reading payroll", async () => {
    mocks.authorized.mockReturnValue(false);
    const response = await GET(new Request("https://club.example/api/internal/finance/payroll?from=2026-12-07&to=2026-12-13"));
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mocks.exportPayroll).not.toHaveBeenCalled();
  });

  it("returns only the requested range and disables caching", async () => {
    mocks.authorized.mockReturnValue(true);
    mocks.exportPayroll.mockResolvedValue({ range: { from: "2026-12-07", to: "2026-12-13" }, staff: [] });
    const response = await GET(new Request("https://club.example/api/internal/finance/payroll?from=2026-12-07&to=2026-12-13"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(mocks.exportPayroll).toHaveBeenCalledWith({ from: "2026-12-07", to: "2026-12-13" });
  });

  it("does not leak internal exception details", async () => {
    mocks.authorized.mockReturnValue(true);
    mocks.exportPayroll.mockRejectedValue(new Error("internal query details"));
    const response = await GET(new Request("https://club.example/api/internal/finance/payroll?from=2026-12-07&to=2026-12-13"));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Не удалось получить сводку смен" });
  });
});
