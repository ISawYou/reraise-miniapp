import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({ actor: vi.fn(), claim: vi.fn() }));
vi.mock("@/lib/admin-auth", () => ({ resolveCurrentServerActor: h.actor }));
vi.mock("@/features/advent-2026", () => ({ claimAdvent2026Door: h.claim }));
const { POST } = await import("./route");

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("Advent door claim clock", () => {
  it("ignores preview time for production claims, including administrators", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.useFakeTimers().setSystemTime(new Date("2026-12-22T20:59:00Z"));
    h.actor.mockResolvedValue({ id: "synthetic-admin", role: "admin" });
    h.claim.mockResolvedValue({ id: "claim-1" });
    const request = new NextRequest("https://example.test/api/advent/2026/doors/23/open?previewAt=2026-12-23T12%3A00%3A00Z", { method: "POST" });
    await POST(request, { params: Promise.resolve({ day: "23" }) });
    expect(h.claim).toHaveBeenCalledWith("synthetic-admin", 23, new Date("2026-12-22T20:59:00Z"));
  });

  it("allows the managed test date only for an admin on a development server", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.useFakeTimers().setSystemTime(new Date("2026-12-22T20:59:00Z"));
    h.actor.mockResolvedValue({ id: "synthetic-admin", role: "admin" });
    h.claim.mockResolvedValue({ id: "claim-1" });
    const request = new NextRequest("https://example.test/api/advent/2026/doors/23/open?previewAt=2026-12-23T09%3A00%3A00Z", { method: "POST" });
    await POST(request, { params: Promise.resolve({ day: "23" }) });
    expect(h.claim).toHaveBeenCalledWith("synthetic-admin", 23, new Date("2026-12-23T09:00:00Z"));
  });

  it("does not allow a non-admin development session to change claim time", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.useFakeTimers().setSystemTime(new Date("2026-12-22T20:59:00Z"));
    h.actor.mockResolvedValue({ id: "synthetic-player", role: "player" });
    h.claim.mockResolvedValue({ id: "claim-1" });
    const request = new NextRequest("https://example.test/api/advent/2026/doors/23/open?previewAt=2026-12-23T09%3A00%3A00Z", { method: "POST" });
    await POST(request, { params: Promise.resolve({ day: "23" }) });
    expect(h.claim).toHaveBeenCalledWith("synthetic-player", 23, new Date("2026-12-22T20:59:00Z"));
  });
});
