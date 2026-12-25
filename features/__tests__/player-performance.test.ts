import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findPlayer: vi.fn(),
  resolveCanonicalPlayer: vi.fn(),
  summary: vi.fn(),
  results: vi.fn(),
}));

vi.mock("@/lib/repositories", () => ({
  playerRepository: { findById: mocks.findPlayer },
  resultRepository: {
    getPlayerPerformanceSummary: mocks.summary,
    findPlayerPerformanceResults: mocks.results,
  },
}));
vi.mock("@/lib/canonical-player", () => ({ resolveCanonicalPlayer: mocks.resolveCanonicalPlayer }));

const { getPlayerPerformance } = await import("@/features/player-performance");
const PLAYER_ID = "11111111-1111-4111-8111-111111111111";
const CANONICAL_ID = "22222222-2222-4222-8222-222222222222";
const SEASON_ID = "33333333-3333-4333-8333-333333333333";

describe("getPlayerPerformance", () => {
  beforeEach(() => {
    mocks.findPlayer.mockReset().mockResolvedValue({ id: PLAYER_ID, display_name: "Merged player", email: "private@example.test" });
    mocks.resolveCanonicalPlayer.mockReset().mockResolvedValue({ id: CANONICAL_ID, display_name: "Canonical player", email: "private@example.test" });
    mocks.summary.mockReset().mockResolvedValue({ tournament_count: 2, wins: 1, average_place: 2.5, best_place: 1, longest_top10_streak: 2 });
    mocks.results.mockReset().mockResolvedValue([]);
  });

  it("resolves merged identities and returns only public statistics for the selected period", async () => {
    const response = await getPlayerPerformance(PLAYER_ID, { limit: 7, seasonId: SEASON_ID });
    expect(mocks.findPlayer).toHaveBeenCalledWith(PLAYER_ID);
    expect(mocks.summary).toHaveBeenCalledWith(CANONICAL_ID, SEASON_ID);
    expect(mocks.results).toHaveBeenCalledWith(CANONICAL_ID, 7, SEASON_ID);
    expect(response.player).toEqual({ id: CANONICAL_ID, display_name: "Canonical player" });
    expect(response.period).toEqual({ type: "season", season_id: SEASON_ID });
    expect(response).not.toHaveProperty("player.email");
  });

  it("keeps all-time results unfiltered by season", async () => {
    const response = await getPlayerPerformance(PLAYER_ID, { limit: 100 });
    expect(response.period).toEqual({ type: "all-time" });
    expect(mocks.summary).toHaveBeenCalledWith(CANONICAL_ID, undefined);
    expect(mocks.results).toHaveBeenCalledWith(CANONICAL_ID, 100, undefined);
  });
});
