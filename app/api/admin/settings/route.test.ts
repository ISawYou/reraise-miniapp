import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ set: vi.fn(), get: vi.fn() }));
vi.mock("@/lib/app-settings", () => ({ setAppSetting: mocks.set }));
vi.mock("@/lib/seasonal-appearance", () => ({ getSeasonalAppearance: mocks.get }));
const { PATCH } = await import("./route");
const request = (body: unknown) => new Request("http://localhost/api/admin/settings", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const settings = { enabled: false, avatarHats: true, animatedSnow: true, garlands: true, holidayBanner: true, expiresOn: "2027-01-15" };

describe("admin seasonal settings writes", () => {
  beforeEach(() => { mocks.set.mockReset(); mocks.get.mockReset().mockResolvedValue({ enabled: false }); });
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
});
