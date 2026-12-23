import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { ForbiddenActionError, UnauthorizedActionError } from "@/lib/admin-auth";
const h = vi.hoisted(() => ({ actor: vi.fn(), search: vi.fn(), redeem: vi.fn() }));
vi.mock("@/lib/admin-auth", async (importOriginal) => { const actual = await importOriginal<typeof import("@/lib/admin-auth")>(); return { ...actual, assertServerActorRole: h.actor }; });
vi.mock("@/lib/repositories/advent-2026/PostgresAdvent2026Repository", async (importOriginal) => { const actual = await importOriginal<typeof import("@/lib/repositories/advent-2026/PostgresAdvent2026Repository")>(); return { ...actual, advent2026Repository: { searchGiftClaims: h.search, redeemGiftClaim: h.redeem } }; });
const { GET, POST } = await import("./route");
beforeEach(() => { h.actor.mockReset().mockResolvedValue({ id: "operator-1", role: "operator" }); h.search.mockReset().mockResolvedValue([]); h.redeem.mockReset().mockResolvedValue({ id: "00000000-0000-4000-8000-000000000001", status: "used" }); });
afterEach(() => vi.restoreAllMocks());

describe("Advent staff gift redemption", () => {
  const searchRequest = () => new NextRequest("https://example.test/api/admin/advent/2026/issue?q=RR26-ABCD");
  const confirmRequest = () => new NextRequest("https://example.test/api/admin/advent/2026/issue", { method: "POST", body: JSON.stringify({ claimId: "00000000-0000-4000-8000-000000000001" }) });

  it.each(["admin", "operator"] as const)("allows %s to search and confirm only through the dedicated endpoint", async (role) => {
    h.actor.mockResolvedValue({ id: `${role}-1`, role });
    const search = await GET(searchRequest());
    expect(search.status).toBe(200);
    expect(h.search).toHaveBeenCalledWith("RR26-ABCD");
    const response = await POST(confirmRequest());
    expect(response.status).toBe(200);
    expect(h.redeem).toHaveBeenCalledWith("00000000-0000-4000-8000-000000000001", `${role}-1`);
    expect(h.actor).toHaveBeenNthCalledWith(1, ["admin", "operator"]);
    expect(h.actor).toHaveBeenNthCalledWith(2, ["admin", "operator"]);
  });

  it("rejects players on both GET and POST before repository access", async () => {
    h.actor.mockRejectedValue(new ForbiddenActionError());
    expect((await GET(searchRequest())).status).toBe(403);
    expect((await POST(confirmRequest())).status).toBe(403);
    expect(h.search).not.toHaveBeenCalled();
    expect(h.redeem).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated callers on both GET and POST", async () => {
    h.actor.mockRejectedValue(new UnauthorizedActionError());
    expect((await GET(searchRequest())).status).toBe(401);
    expect((await POST(confirmRequest())).status).toBe(401);
    expect(h.search).not.toHaveBeenCalled();
    expect(h.redeem).not.toHaveBeenCalled();
  });

  it("validates claim identifiers before redemption", async () => {
    const response = await POST(new NextRequest("https://example.test/api/admin/advent/2026/issue", { method: "POST", body: JSON.stringify({ claimId: "not-a-uuid" }) }));
    expect(response.status).toBe(400);
    expect(h.redeem).not.toHaveBeenCalled();
  });

  it("passes the exact target tournament for staff confirmation of a tournament gift", async () => {
    const tournamentId = "63639482-f75a-4686-8d3d-d2edaf073ca6";
    const response = await POST(new NextRequest("https://example.test/api/admin/advent/2026/issue", { method: "POST", body: JSON.stringify({ claimId: "00000000-0000-4000-8000-000000000001", tournamentId }) }));
    expect(response.status).toBe(200);
    expect(h.redeem).toHaveBeenCalledWith("00000000-0000-4000-8000-000000000001", "operator-1", expect.any(Date), tournamentId);
  });

  it("requires a boolean and passes the explicit already-applied attestation only when requested", async () => {
    const tournamentId = "63639482-f75a-4686-8d3d-d2edaf073ca6";
    const invalid = await POST(new NextRequest("https://example.test/api/admin/advent/2026/issue", { method: "POST", body: JSON.stringify({ claimId: "00000000-0000-4000-8000-000000000001", tournamentId, alreadyApplied: "yes" }) }));
    expect(invalid.status).toBe(400);
    expect(h.redeem).not.toHaveBeenCalled();
    const response = await POST(new NextRequest("https://example.test/api/admin/advent/2026/issue", { method: "POST", body: JSON.stringify({ claimId: "00000000-0000-4000-8000-000000000001", tournamentId, alreadyApplied: true }) }));
    expect(response.status).toBe(200);
    expect(h.redeem).toHaveBeenCalledWith("00000000-0000-4000-8000-000000000001", "operator-1", expect.any(Date), tournamentId, true);
  });
});
