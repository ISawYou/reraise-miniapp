import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  class UnauthorizedActionError extends Error {}
  class ForbiddenActionError extends Error {}
  return {
    UnauthorizedActionError,
    ForbiddenActionError,
    role: "admin",
    assert: vi.fn(async (roles: readonly string[]) => {
      if (h.role === "anonymous") throw new UnauthorizedActionError("login required");
      if (!roles.includes(h.role)) throw new ForbiddenActionError("forbidden");
      return { id: "admin-1", role: h.role };
    }),
    create: vi.fn(async (input: unknown) => {
      if ((input as { scoring_rules_version?: string }).scoring_rules_version === "bounty_rebalance_v1" && process.env.ENABLE_BOUNTY_RATING_REBALANCE_V1 !== "true") {
        throw new Error("Новая версия рейтинга отключена");
      }
      return { id: "new-tournament", ...input as object };
    }),
    list: vi.fn(async () => []),
  };
});

vi.mock("@/lib/admin-auth", () => ({
  assertServerActorRole: h.assert,
  UnauthorizedActionError: h.UnauthorizedActionError,
  ForbiddenActionError: h.ForbiddenActionError,
}));
vi.mock("@/features/tournaments", () => ({
  createTournament: h.create,
  getAdminNotificationTournaments: h.list,
  getOpenTournaments: h.list,
}));
vi.mock("@/lib/repositories", () => ({ tournamentRepository: { listByStatuses: h.list } }));

const { GET, POST } = await import("@/app/api/admin/tournaments/route");
const post = (body: unknown) => new Request("http://localhost/api/admin/tournaments", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});
const valid = {
  title: "Bounty", description: "Test", location: "Tver", start_at: "2026-12-20T16:00:00Z",
  max_players: 46, tournament_type: "bounty", scoring_rules_version: "bounty_rebalance_v1",
};

describe("admin tournament scoring-rules activation gate", () => {
  beforeEach(() => {
    h.role = "admin";
    h.assert.mockClear();
    h.create.mockClear();
    process.env.ENABLE_BOUNTY_RATING_REBALANCE_V1 = "false";
  });

  it("exposes the new-tournament policy only to authenticated staff", async () => {
    expect((await GET(new Request("http://localhost/api/admin/tournaments?scope=scoring-rules"))).status).toBe(200);
    h.role = "operator";
    expect((await GET(new Request("http://localhost/api/admin/tournaments?scope=scoring-rules"))).status).toBe(200);
    h.role = "anonymous";
    expect((await GET(new Request("http://localhost/api/admin/tournaments?scope=scoring-rules"))).status).toBe(401);
  });

  it("requires admin selection and the explicit server feature gate", async () => {
    h.role = "operator";
    expect((await POST(post(valid))).status).toBe(403);
    expect(h.create).not.toHaveBeenCalled();

    h.role = "admin";
    expect((await POST(post(valid))).status).toBe(409);
    expect(h.create).not.toHaveBeenCalled();

    process.env.ENABLE_BOUNTY_RATING_REBALANCE_V1 = "true";
    expect((await POST(post(valid))).status).toBe(200);
    expect(h.create).toHaveBeenCalledWith(expect.objectContaining({ scoring_rules_version: "bounty_rebalance_v1" }));
  });

  it("uses the canonical version default for omitted versions and does not change unrelated formats", async () => {
    process.env.ENABLE_BOUNTY_RATING_REBALANCE_V1 = "true";
    const withoutExplicitVersion = { ...valid, scoring_rules_version: undefined };
    expect((await POST(post(withoutExplicitVersion))).status).toBe(200);
    expect(h.create).toHaveBeenLastCalledWith(expect.objectContaining({ scoring_rules_version: "bounty_rebalance_v1" }));
    expect((await POST(post({ ...withoutExplicitVersion, tournament_type: "classic" }))).status).toBe(200);
    expect(h.create).toHaveBeenLastCalledWith(expect.objectContaining({ scoring_rules_version: "current" }));
  });

  it("defaults an omitted bounty version to current when the new-tournament kill switch is off", async () => {
    process.env.ENABLE_BOUNTY_RATING_REBALANCE_V1 = "false";
    const withoutExplicitVersion = { ...valid, scoring_rules_version: undefined };
    expect((await POST(post(withoutExplicitVersion))).status).toBe(200);
    expect(h.create).toHaveBeenLastCalledWith(expect.objectContaining({ scoring_rules_version: "current" }));
  });

  it("applies the canonical new-version default to operator-created bounty tournaments without client override", async () => {
    process.env.ENABLE_BOUNTY_RATING_REBALANCE_V1 = "true";
    h.role = "operator";
    const withoutExplicitVersion = { ...valid, scoring_rules_version: undefined };
    expect((await POST(post(withoutExplicitVersion))).status).toBe(200);
    expect(h.assert).not.toHaveBeenCalledWith(["admin"]);
    expect(h.create).toHaveBeenLastCalledWith(expect.objectContaining({ scoring_rules_version: "bounty_rebalance_v1" }));
  });

  it("rejects unknown rule versions before calling creation", async () => {
    const response = await POST(post({ ...valid, scoring_rules_version: "future-unreviewed" }));
    expect(response.status).toBe(400);
    expect(h.create).not.toHaveBeenCalled();
  });
});
