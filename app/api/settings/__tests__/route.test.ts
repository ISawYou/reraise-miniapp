import { beforeEach, expect, it, vi } from "vitest";
const campaign = vi.hoisted(() => ({ available: vi.fn(() => false) }));
const mocks = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/app-settings", () => ({ getAppSetting: mocks.get }));
vi.mock("@/lib/wrapped-campaign", () => ({ isWrappedPubliclyAvailable: campaign.available }));
const { GET } = await import("../route");
beforeEach(() => { mocks.get.mockReset(); });
it("keeps disabled defaults for genuinely missing feature flags", async () => {
  mocks.get.mockResolvedValue(null);
  const response = await GET(); expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ show_email_link_prompt: false, include_admin_activity: false, automatic_achievements_enabled: false, wrapped_2026_available: false });
});
it("reports Wrapped as available only when the runtime campaign gate is open", async () => {
  mocks.get.mockResolvedValue(null);
  campaign.available.mockReturnValueOnce(true);
  expect((await (await GET()).json()).wrapped_2026_available).toBe(true);
  campaign.available.mockReturnValueOnce(false);
  expect((await (await GET()).json()).wrapped_2026_available).toBe(false);
});
it("does not disguise a settings read outage as a successful defaults response", async () => {
  mocks.get.mockRejectedValue(new Error("read unavailable"));
  const response = await GET(); expect(response.status).toBe(500);
  expect(await response.json()).toEqual({ error: "Не удалось загрузить настройки" });
});
