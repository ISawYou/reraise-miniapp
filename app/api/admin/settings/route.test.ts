import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
const mocks = vi.hoisted(() => ({ set: vi.fn(), get: vi.fn(), findById: vi.fn(), findByTelegramId: vi.fn(), verifySession: vi.fn() }));
vi.mock("@/lib/app-settings", () => ({ setAppSetting: mocks.set }));
vi.mock("@/lib/seasonal-appearance", () => ({ getSeasonalAppearance: mocks.get }));
vi.mock("@/lib/repositories", () => ({ playerRepository: { findById: mocks.findById, findByTelegramId: mocks.findByTelegramId } }));
vi.mock("@/lib/telegram-web-session", () => ({ COOKIE_NAME: "reraise_session", verifySession: mocks.verifySession }));
const { GET, PATCH } = await import("./route");
const { middleware } = await import("@/middleware");
const request = (body: unknown) => new Request("http://localhost/api/admin/settings", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const settings = { enabled: false, avatarHats: true, animatedSnow: true, garlands: true, holidayBanner: true, expiresOn: "2027-01-15" };

describe("admin seasonal settings writes", () => {
  beforeEach(() => {
    mocks.set.mockReset(); mocks.get.mockReset().mockResolvedValue({ enabled: false });
    mocks.findById.mockReset(); mocks.findByTelegramId.mockReset(); mocks.verifySession.mockReset();
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "123456:TEST-ONLY-NOT-REAL");
  });
  it("validates the full payload before any setting is written", async () => {
    const response = await PATCH(request({ show_email_link_prompt: true, seasonal_appearance: { ...settings, expiresOn: "invalid" } }) as never);
    expect(response.status).toBe(400);
    expect(mocks.set).not.toHaveBeenCalled();
  });
  it("persists only the dedicated seasonal key and leaves unrelated settings untouched", async () => {
    const response = await PATCH(request({ seasonal_appearance: settings }) as never);
    expect(response.status).toBe(200);
    expect(mocks.set).toHaveBeenCalledTimes(1);
    expect(mocks.set).toHaveBeenCalledWith("seasonal_appearance", settings);
  });

  it("authorizes initData-only and cookie admins, and denies player/operator/anonymous requests", async () => {
    const makeRequest = (headers: Record<string, string> = {}) => new NextRequest("https://re-raise.ru/api/admin/settings", { headers });
    const params = new URLSearchParams({ user: JSON.stringify({ id: 777 }), auth_date: String(Math.floor(Date.now() / 1000)) });
    const check = [...params.entries()].map(([key, value]) => `${key}=${value}`).sort().join("\n");
    const secret = createHmac("sha256", "WebAppData").update("123456:TEST-ONLY-NOT-REAL").digest();
    params.set("hash", createHmac("sha256", secret).update(check).digest("hex"));
    mocks.findByTelegramId.mockResolvedValue({ id: "admin-1", role: "admin", merged_into_player_id: null });
    expect((await middleware(makeRequest({ "x-telegram-init-data": params.toString() }))).status).toBe(200);

    mocks.verifySession.mockReturnValue("admin-1");
    mocks.findById.mockResolvedValue({ id: "admin-1", role: "admin", merged_into_player_id: null });
    expect((await middleware(makeRequest({ cookie: "reraise_session=signed" }))).status).toBe(200);
    mocks.findById.mockResolvedValue({ id: "player-1", role: "player", merged_into_player_id: null });
    expect((await middleware(makeRequest({ cookie: "reraise_session=signed" }))).status).toBe(403);
    mocks.findById.mockResolvedValue({ id: "operator-1", role: "operator", merged_into_player_id: null });
    expect((await middleware(makeRequest({ cookie: "reraise_session=signed" }))).status).toBe(403);
    expect((await middleware(makeRequest())).status).toBe(401);
  });

  it("returns the persisted effective state, including emergency force-OFF", async () => {
    const effective = { settings, enabled: false, avatarHats: false, animatedSnow: false, garlands: false, holidayBanner: false, forcedOff: true };
    mocks.get.mockResolvedValue(effective);
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(effective);
  });

  it("reports failed settings reads instead of pretending defaults were loaded", async () => {
    mocks.get.mockRejectedValue(new Error("storage offline"));
    const response = await GET();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Не удалось загрузить оформление" });
  });
});
