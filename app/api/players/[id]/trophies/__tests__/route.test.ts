import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  findPlayer: vi.fn(),
  resolvePlayer: vi.fn(),
  countVictories: vi.fn(),
  findVictories: vi.fn(),
  formatCounts: vi.fn(),
  memorialAwards: vi.fn(),
}));

vi.mock("@/lib/repositories", () => ({
  playerRepository: { findById: m.findPlayer },
  resultRepository: {
    countCompletedTournamentVictoriesByPlayerId: m.countVictories,
    findCompletedTournamentVictoriesByPlayerId: m.findVictories,
    listCanonicalTournamentTrophyCounts: m.formatCounts,
  },
}));
vi.mock("@/lib/canonical-player", () => ({ resolveCanonicalPlayer: m.resolvePlayer }));
vi.mock("@/lib/repositories/advent-2026/PostgresAdvent2026Repository", () => ({
  advent2026Repository: { getGrantedMemorialAwards: m.memorialAwards },
}));

const { GET } = await import("../route");

beforeEach(() => {
  vi.clearAllMocks();
  m.findPlayer.mockResolvedValue({ id: "player-1", display_name: "Synthetic Player" });
  m.resolvePlayer.mockImplementation((player) => player);
  m.countVictories.mockResolvedValue([]);
  m.findVictories.mockResolvedValue([]);
  m.formatCounts.mockResolvedValue([]);
  m.memorialAwards.mockResolvedValue([]);
});

it("serves all format counters without transferring event histories", async () => {
  m.countVictories.mockResolvedValue([{ tournament_type: "classic", count: 3 }]);

  const response = await GET(new Request("http://localhost/api/players/player-1/trophies"), { params: Promise.resolve({ id: "player-1" }) });
  const body = await response.json();
  expect(response.status).toBe(200);
  expect(body.player.display_name).toBe("Synthetic Player");
  expect(body.totalVictories).toBe(3);
  expect(body.trophies).toHaveLength(13);
  expect(body.trophies.find((item: { slug: string }) => item.slug === "classic")).toMatchObject({ count: 3, earned: true, victories: [] });
  expect(body.trophies.find((item: { slug: string }) => item.slug === "bounty")).toMatchObject({ count: 0, earned: false });
});

it("loads the selected format's actual completed win history", async () => {
  m.formatCounts.mockResolvedValue([{ player_id: "player-1", display_name: "Synthetic Player", count: 1 }]);
  m.findVictories.mockResolvedValue([{
    tournament_id: "event-1",
    tournament_title: "Synthetic Classic",
    tournament_start_at: "2026-12-01T16:00:00.000Z",
    tournament_type: "classic",
  }]);

  const response = await GET(new Request("http://localhost/api/players/player-1/trophies?format=classic"), { params: Promise.resolve({ id: "player-1" }) });
  const body = await response.json();
  expect(response.status).toBe(200);
  expect(body.trophies).toHaveLength(13);
  expect(body.player.display_name).toBe("Synthetic Player");
  expect(body.totalVictories).toBe(1);
  expect(body.stats).toMatchObject({ playerVictories: 1, playerRank: 1, holderCount: 1 });
  expect(body.trophies.find((item: { slug: string }) => item.slug === "classic")).toMatchObject({ count: 1, earned: true, victories: [{ tournamentId: "event-1" }] });
  expect(m.findVictories).toHaveBeenCalledWith("player-1", "classic");
  expect(m.formatCounts).toHaveBeenCalledWith("classic");
});

it("returns 404 for an unknown profile", async () => {
  m.findPlayer.mockResolvedValue(null);
  m.resolvePlayer.mockResolvedValue(null);
  const response = await GET(new Request("http://localhost/api/players/missing/trophies"), { params: Promise.resolve({ id: "missing" }) });
  expect(response.status).toBe(404);
  expect(m.countVictories).not.toHaveBeenCalled();
  expect(m.findVictories).not.toHaveBeenCalled();
  expect(m.formatCounts).not.toHaveBeenCalled();
});

it("rejects unsupported history formats", async () => {
  const response = await GET(new Request("http://localhost/api/players/player-1/trophies?format=qualification-final"), { params: Promise.resolve({ id: "player-1" }) });
  expect(response.status).toBe(400);
  expect(m.findVictories).not.toHaveBeenCalled();
  expect(m.formatCounts).not.toHaveBeenCalled();
});
