import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  role: "admin" as "admin" | "operator" | "player",
  assert: vi.fn(),
  list: vi.fn(async () => []),
  create: vi.fn(async () => ({ sessionId: "00000000-0000-4000-8000-000000000001", revision: 1, replayed: false })),
  read: vi.fn(),
  command: vi.fn(),
}));
vi.mock("@/lib/admin-auth", () => ({
  assertServerActorRole: vi.fn(async (roles: string[]) => {
    mocks.assert(roles);
    if (!roles.includes(mocks.role)) throw new Error("Forbidden");
    return { id: "00000000-0000-4000-8000-000000000002", role: mocks.role };
  }),
}));
vi.mock("@/lib/repositories/floor-shadow/PostgresShadowFloorRepository", () => ({
  ShadowFloorError: class ShadowFloorError extends Error { constructor(message: string, public status = 409) { super(message); } },
  postgresShadowFloorRepository: { listSessions: mocks.list, createSession: mocks.create, readSession: mocks.read, addParticipant: mocks.command },
}));
const floor = await import("@/features/floor-shadow");

describe("Floor Shadow server feature gates", () => {
  beforeEach(() => {
    vi.stubEnv("RERAISE_SHADOW_FLOOR_ENABLED", "false");
    mocks.role = "admin";
    vi.clearAllMocks();
  });

  it("keeps OFF as default and rejects reads and mutations before repository access", async () => {
    delete process.env.RERAISE_SHADOW_FLOOR_ENABLED;
    expect(floor.isShadowFloorEnabled()).toBe(false);
    await expect(floor.createShadowSession({ idempotencyKey: "off" })).rejects.toMatchObject({ status: 404 });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("requires the admin role for the isolated session path", async () => {
    vi.stubEnv("RERAISE_SHADOW_FLOOR_ENABLED", "true");
    mocks.role = "operator";
    await expect(floor.listShadowSessions()).rejects.toThrow("Forbidden");
    expect(mocks.assert).toHaveBeenCalledWith(["admin"]);
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it("allows enabled Super Admin only through SHADOW actions", async () => {
    vi.stubEnv("RERAISE_SHADOW_FLOOR_ENABLED", "true");
    await expect(floor.createShadowSession({ idempotencyKey: "create" })).resolves.toMatchObject({ replayed: false });
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ scoringRulesVersion: "bounty_rebalance_v1" }));
    expect(mocks.assert).toHaveBeenCalledWith(["admin"]);
  });
});
