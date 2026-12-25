import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getPlayerPerformance: vi.fn() }));
vi.mock("@/features/player-performance", () => ({
  getPlayerPerformance: mocks.getPlayerPerformance,
  MAX_PLAYER_PERFORMANCE_RESULTS: 100,
  PlayerPerformancePlayerNotFoundError: class PlayerPerformancePlayerNotFoundError extends Error {},
}));

const { GET } = await import("@/app/api/players/[id]/performance/route");
const PLAYER_ID = "11111111-1111-4111-8111-111111111111";
const SEASON_ID = "22222222-2222-4222-8222-222222222222";

function request(query = "") {
  return new Request(`http://localhost/api/players/${PLAYER_ID}/performance${query}`);
}

describe("GET /api/players/:id/performance", () => {
  beforeEach(() => mocks.getPlayerPerformance.mockReset());

  it("rejects malformed, zero, or over-limit history requests", async () => {
    for (const query of ["?limit=nope", "?limit=0", "?limit=101"]) {
      const response = await GET(request(query), { params: Promise.resolve({ id: PLAYER_ID }) });
      expect(response.status).toBe(400);
    }
    expect(mocks.getPlayerPerformance).not.toHaveBeenCalled();
  });

  it("rejects malformed season ids before repository access", async () => {
    const response = await GET(request("?seasonId=all-time"), { params: Promise.resolve({ id: PLAYER_ID }) });
    expect(response.status).toBe(400);
    expect(mocks.getPlayerPerformance).not.toHaveBeenCalled();
  });

  it("returns only public performance fields and keeps the selected season", async () => {
    const publicResponse = {
      player: { id: PLAYER_ID, display_name: "Synthetic Player" },
      period: { type: "season", season_id: SEASON_ID },
      summary: { tournament_count: 2, wins: 1, average_place: 2, best_place: 1, longest_top10_streak: 2 },
      results: [{ tournament_id: "t1", tournament_title: "Synthetic tournament", tournament_start_at: "2026-01-01T10:00:00.000Z", place: 1, participant_count: 12, rating_points: 0 }],
    };
    mocks.getPlayerPerformance.mockResolvedValue(publicResponse);
    const response = await GET(request(`?limit=7&seasonId=${SEASON_ID}`), { params: Promise.resolve({ id: PLAYER_ID }) });
    expect(response.status).toBe(200);
    expect(mocks.getPlayerPerformance).toHaveBeenCalledWith(PLAYER_ID, { limit: 7, seasonId: SEASON_ID });
    expect(await response.json()).toEqual(publicResponse);
  });

});
