import { vi, describe, it, expect, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  findById: vi.fn(),
  hasMergeSources: vi.fn(),
  deletePlayer: vi.fn(),
  deleteLiveEntries: vi.fn(),
  deleteAchievements: vi.fn(),
  deleteResults: vi.fn(),
  deleteRegistrations: vi.fn(),
}));

vi.mock("@/lib/repositories", () => ({
  playerRepository: {
    findById: mocks.findById,
    hasMergeSources: mocks.hasMergeSources,
    delete: mocks.deletePlayer,
  },
  tournamentLiveStateRepository: { deleteLiveEntriesByPlayerId: mocks.deleteLiveEntries },
  achievementRepository: { deleteByPlayerId: mocks.deleteAchievements },
  resultRepository: { deleteByPlayerId: mocks.deleteResults },
  registrationRepository: { deleteByPlayerId: mocks.deleteRegistrations },
}));

import { deleteManualPlayer } from "@/features/admin";

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.findById.mockResolvedValue({ id: "player-1", telegram_id: 123456789, role: "player" });
  mocks.hasMergeSources.mockResolvedValue(false);
});

describe("deleteManualPlayer", () => {
  it("deletes Telegram players and their related records", async () => {
    await expect(deleteManualPlayer("player-1")).resolves.toBeUndefined();

    expect(mocks.findById).toHaveBeenCalledWith("player-1");
    expect(mocks.hasMergeSources).toHaveBeenCalledWith("player-1");
    expect(mocks.deleteLiveEntries).toHaveBeenCalledWith("player-1");
    expect(mocks.deleteAchievements).toHaveBeenCalledWith("player-1");
    expect(mocks.deleteResults).toHaveBeenCalledWith("player-1");
    expect(mocks.deleteRegistrations).toHaveBeenCalledWith("player-1");
    expect(mocks.deletePlayer).toHaveBeenCalledWith("player-1");
  });
});
