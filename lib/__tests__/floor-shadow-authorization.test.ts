import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const auth = vi.hoisted(() => ({ role: null as null | "admin" | "operator" | "player" }));
vi.mock("@/lib/admin-auth", () => ({ resolveAuthenticatedCaller: vi.fn(async () => auth.role ? { id: "00000000-0000-4000-8000-000000000001", role: auth.role } : null) }));
const { middleware } = await import("@/middleware");

describe("Floor Shadow middleware authorization", () => {
  beforeEach(() => { auth.role = null; });
  const request = (method: string) => new NextRequest("https://example.test/api/admin/floor-control/shadow/sessions", { method });

  it("rejects unauthenticated callers and players", async () => {
    expect((await middleware(request("GET"))).status).toBe(401);
    auth.role = "player";
    expect((await middleware(request("GET"))).status).toBe(403);
  });

  it("denies operators while preserving the existing unrestricted Super Admin path", async () => {
    auth.role = "operator";
    expect((await middleware(request("GET"))).status).toBe(403);
    auth.role = "admin";
    const response = await middleware(request("GET"));
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });
});
