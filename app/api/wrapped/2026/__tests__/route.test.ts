import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getPlayerFromSessionServer: vi.fn(),
  getAnnualStatistics: vi.fn(),
  isWrappedPubliclyAvailable: vi.fn(),
}));

vi.mock("@/features/auth-server", () => ({ getPlayerFromSessionServer: mocks.getPlayerFromSessionServer }));
vi.mock("@/features/annual-statistics", () => ({ getAnnualStatistics: mocks.getAnnualStatistics }));
vi.mock("@/lib/wrapped-campaign", () => ({ isWrappedPubliclyAvailable: mocks.isWrappedPubliclyAvailable }));

const { GET } = await import("@/app/api/wrapped/2026/route");
const { COOKIE_NAME, signSession } = await import("@/lib/telegram-web-session");

beforeEach(() => {
  process.env.SESSION_SECRET = "wrapped-session-cookie-test-secret";
  mocks.getPlayerFromSessionServer.mockReset();
  mocks.getAnnualStatistics.mockReset();
  mocks.isWrappedPubliclyAvailable.mockReturnValue(true);
});

describe("GET /api/wrapped/2026 session compatibility", () => {
  it("uses the existing Telegram Mini App server cookie for annual statistics", async () => {
    const cookieValue = signSession("telegram-player-1");
    mocks.getPlayerFromSessionServer.mockResolvedValue({ id: "telegram-player-1" });
    mocks.getAnnualStatistics.mockResolvedValue({ player: { id: "telegram-player-1" }, year: 2026 });
    const request = new NextRequest("http://localhost/api/wrapped/2026", {
      headers: { cookie: `${COOKIE_NAME}=${cookieValue}` },
    });

    const response = await GET(request);

    expect(COOKIE_NAME).toBe("reraise_session");
    expect(mocks.getPlayerFromSessionServer).toHaveBeenCalledWith(cookieValue);
    expect(mocks.getAnnualStatistics).toHaveBeenCalledWith("telegram-player-1");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("requires the existing server session cookie", async () => {
    const response = await GET(new NextRequest("http://localhost/api/wrapped/2026"));

    expect(response.status).toBe(401);
    expect(mocks.getAnnualStatistics).not.toHaveBeenCalled();
  });
});
