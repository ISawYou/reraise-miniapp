import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/current-player", () => ({ resolveCurrentPlayer: async () => ({ id: "admin-1", role: "admin" }) }));
vi.mock("@/lib/telegram", () => ({ getTelegramInitData: async () => "signed-init-data" }));
vi.mock("@/components/ui/back-button", () => ({ BackButton: () => null }));

const { default: AdminSettingsPage } = await import("@/app/admin/settings/page");
let container: HTMLDivElement;
let root: Root;
let seasonalReadFails: boolean;
let calls: Array<{ url: string; method: string; headers?: HeadersInit }>;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  seasonalReadFails = true;
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? "GET", headers: init?.headers });
    if (url === "/api/admin/settings") {
      return seasonalReadFails
        ? { ok: false, json: async () => ({ error: "read failed" }) } as Response
        : { ok: true, json: async () => ({ settings: { enabled: false, avatarHats: true, animatedSnow: true, garlands: true, holidayBanner: true, expiresOn: "2027-01-15" }, enabled: false, forcedOff: false }) } as Response;
    }
    return { ok: true, json: async () => ({}) } as Response;
  }));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function flush() {
  for (let i = 0; i < 10; i++) await act(async () => { await Promise.resolve(); });
}

describe("/admin/settings seasonal loading", () => {
  it("authenticates the GET and keeps controls disabled after a failed read until retry succeeds", async () => {
    await act(async () => root.render(<AdminSettingsPage />));
    await flush();

    const request = calls.find((call) => call.url === "/api/admin/settings")!;
    expect(request.method).toBe("GET");
    expect(request.headers).toEqual({ "x-telegram-init-data": "signed-init-data" });
    expect(container.textContent).toContain("read failed");
    expect(Array.from(container.querySelectorAll<HTMLInputElement>("input")).filter((input) => input.type === "checkbox" || input.type === "date").every((input) => input.disabled)).toBe(true);
    const save = Array.from(container.querySelectorAll("button")).find((button) => button.textContent?.includes("Сохранить оформление"))!;
    expect((save as HTMLButtonElement).disabled).toBe(true);

    await act(async () => save.click());
    expect(calls.some((call) => call.url === "/api/admin/settings" && call.method === "PATCH")).toBe(false);

    seasonalReadFails = false;
    const retry = Array.from(container.querySelectorAll("button")).find((button) => button.textContent?.includes("Повторить загрузку"))!;
    await act(async () => retry.click());
    await flush();
    expect((save as HTMLButtonElement).disabled).toBe(false);
    expect(calls.filter((call) => call.url === "/api/admin/settings")).toHaveLength(2);
  });
});
