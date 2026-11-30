import { beforeEach, describe, expect, it, vi } from "vitest";

const getOfficialSeasonLeaderboard = vi.fn();
const listSeasonsPublic = vi.fn();

vi.mock("@/features/leaderboard", () => ({ getOfficialSeasonLeaderboard }));
vi.mock("@/features/seasons", () => ({ listSeasonsPublic }));

const { GET } = await import("@/app/api/leaderboard/archive/[seasonId]/route");

beforeEach(() => {
  getOfficialSeasonLeaderboard.mockReset();
  listSeasonsPublic.mockReset().mockResolvedValue([
    { id: "active", title: "Winter", isActive: true, isArchived: false },
    { id: "fall", title: "Fall", isActive: false, isArchived: true },
    { id: "future", title: "Spring", isActive: false, isArchived: false },
  ]);
  getOfficialSeasonLeaderboard.mockResolvedValue({ leaderboard: [], outOfCompetition: [] });
});

describe("GET /api/leaderboard/archive/[seasonId]", () => {
  it("returns 404 for an unknown season without calculating a leaderboard", async () => {
    const response = await GET(new Request("http://localhost"), { params: Promise.resolve({ seasonId: "missing" }) });
    expect(response.status).toBe(404);
    expect(getOfficialSeasonLeaderboard).not.toHaveBeenCalled();
  });

  it("does not expose a future inactive season as an archive", async () => {
    const response = await GET(new Request("http://localhost"), { params: Promise.resolve({ seasonId: "future" }) });
    expect(response.status).toBe(404);
    expect(getOfficialSeasonLeaderboard).not.toHaveBeenCalled();
  });

  it("uses the selected season's official leaderboard", async () => {
    getOfficialSeasonLeaderboard.mockResolvedValueOnce({
      leaderboard: [{ player_id: "p1", officialRank: 1, rating: 42 }],
      outOfCompetition: [{ player_id: "p2", rating: 100 }],
    });
    const response = await GET(new Request("http://localhost"), { params: Promise.resolve({ seasonId: "fall" }) });
    expect(response.status).toBe(200);
    expect(getOfficialSeasonLeaderboard).toHaveBeenCalledWith("fall");
    await expect(response.json()).resolves.toMatchObject({ season: { id: "fall", title: "Fall" } });
  });
});
