import { describe, expect, it, vi } from "vitest";
import { ensureWrappedAvailable } from "@/features/advent-wrapped-navigation";

describe("Advent to Wrapped authenticated navigation", () => {
  it("exchanges Telegram initData for the existing cookie before checking Wrapped", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({ ok: true }))
      .mockResolvedValueOnce(Response.json({ year: 2026 }));
    await expect(ensureWrappedAvailable("valid-telegram-init-data", fetcher)).resolves.toBe(true);
    expect(fetcher).toHaveBeenNthCalledWith(1, "/api/auth/telegram/mini-app-session", expect.objectContaining({ method: "POST", credentials: "include", body: JSON.stringify({ initData: "valid-telegram-init-data" }) }));
    expect(fetcher).toHaveBeenNthCalledWith(2, "/api/wrapped/2026", expect.objectContaining({ credentials: "include" }));
  });

  it("does not probe or navigate to Wrapped when Telegram session exchange fails", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(null, { status: 401 }));
    await expect(ensureWrappedAvailable("invalid-init-data", fetcher)).rejects.toThrow("Не удалось подтвердить сессию Telegram");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("uses the existing web cookie and returns a fallback signal when Wrapped is unavailable", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(null, { status: 404 }));
    await expect(ensureWrappedAvailable("", fetcher)).resolves.toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith("/api/wrapped/2026", expect.objectContaining({ credentials: "include" }));
  });
});
