import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  UnauthorizedActionError: class UnauthorizedActionError extends Error {},
  ForbiddenActionError: class ForbiddenActionError extends Error {},
  role: "admin",
  assert: vi.fn(async (roles: readonly string[]) => {
    if (h.role === "anonymous") throw new h.UnauthorizedActionError("unauthorized");
    if (!roles.includes(h.role)) throw new h.ForbiddenActionError("forbidden");
    return { id: "admin-id", role: h.role };
  }),
  transition: vi.fn(async (input: unknown) => ({ ...input as object, transitioned: true })),
}));

vi.mock("@/lib/admin-auth", () => ({
  assertServerActorRole: h.assert,
  UnauthorizedActionError: h.UnauthorizedActionError,
  ForbiddenActionError: h.ForbiddenActionError,
}));
vi.mock("@/features/tournament-scoring-rule-transition", () => ({
  transitionUpcomingTournamentScoringRules: h.transition,
  ScoringRuleTransitionError: class ScoringRuleTransitionError extends Error { status = 409; },
}));

const { POST } = await import("@/app/api/admin/tournaments/[id]/scoring-rules/transition/route");
const request = (body: unknown) => new Request("http://localhost/api/admin/tournaments/t/scoring-rules/transition", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});

describe("admin-only scoring rule transition API", () => {
  beforeEach(() => { h.role = "admin"; h.assert.mockClear(); h.transition.mockClear(); });

  it("passes the route ID and authenticated actor to the audited transition service", async () => {
    const response = await POST(request({ expectedVersion: "current", expectedStartAt: "2027-01-01T10:00:00.000Z", confirmation: "ПЕРЕВЕСТИ НА НОВЫЕ ПРАВИЛА" }), { params: Promise.resolve({ id: "selected-tournament" }) });
    expect(response.status).toBe(200);
    expect(h.transition).toHaveBeenCalledWith(expect.objectContaining({ tournamentId: "selected-tournament", actorId: "admin-id", expectedVersion: "current" }));
  });

  it("rejects operator and anonymous callers before entering transition service", async () => {
    h.role = "operator";
    expect((await POST(request({}), { params: Promise.resolve({ id: "t" }) })).status).toBe(403);
    h.role = "anonymous";
    expect((await POST(request({}), { params: Promise.resolve({ id: "t" }) })).status).toBe(401);
    expect(h.transition).not.toHaveBeenCalled();
  });

  it("requires explicit current-version and confirmation fields", async () => {
    const response = await POST(request({ expectedVersion: "current" }), { params: Promise.resolve({ id: "t" }) });
    expect(response.status).toBe(400);
    expect(h.transition).not.toHaveBeenCalled();
  });
});
