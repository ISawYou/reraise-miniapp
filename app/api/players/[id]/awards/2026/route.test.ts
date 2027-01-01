import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  actor: vi.fn(),
  findPlayer: vi.fn(),
  canonical: vi.fn(),
  awards: vi.fn(),
  acknowledge: vi.fn(),
}));

vi.mock("@/lib/admin-auth", () => ({ resolveCurrentServerActor: h.actor }));
vi.mock("@/lib/canonical-player", () => ({ resolveCanonicalPlayer: h.canonical }));
vi.mock("@/lib/repositories", () => ({ playerRepository: { findById: h.findPlayer } }));
vi.mock("@/features/awards-2026", () => ({
  getPlayerAwards2026: h.awards,
  acknowledgePlayerAwards2026: h.acknowledge,
}));

const { GET, POST } = await import("@/app/api/players/[id]/awards/2026/route");
const context = { params: Promise.resolve({ id: "profile-1" }) };

beforeEach(() => {
  for (const fn of Object.values(h)) fn.mockReset();
  h.findPlayer.mockResolvedValue({ id: "profile-1" });
  h.canonical.mockImplementation(async (player) => player);
  h.awards.mockResolvedValue([{ id: "grant-1", title: "Issued award", acknowledgedAt: null }]);
});

describe("/api/players/[id]/awards/2026", () => {
  it("returns only issued award records and marks the greeting only for the owner", async () => {
    h.actor.mockResolvedValue({ id: "profile-1" });
    const response = await GET(new Request("https://reraise.test/profile"), context);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ awards: [{ id: "grant-1", title: "Issued award", celebrationPending: true }] });
    expect(h.awards).toHaveBeenCalledWith("profile-1");
  });

  it("does not mark another player's award greeting as pending", async () => {
    h.actor.mockResolvedValue({ id: "viewer-1" });
    const response = await GET(new Request("https://reraise.test/profile"), context);
    expect((await response.json()).awards[0].celebrationPending).toBe(false);
  });

  it("requires ownership before acknowledging a greeting", async () => {
    h.actor.mockResolvedValue({ id: "viewer-1" });
    const response = await POST(new Request("https://reraise.test/profile", { method: "POST" }), context);
    expect(response.status).toBe(403);
    expect(h.acknowledge).not.toHaveBeenCalled();
  });
});
