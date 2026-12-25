import { describe, expect, it } from "vitest";
import { toggleExpandedLeaderboardPlayer } from "@/lib/leaderboard-expansion";

describe("toggleExpandedLeaderboardPlayer", () => {
  it("keeps at most one row open and a second tap closes it", () => {
    expect(toggleExpandedLeaderboardPlayer(null, "player-a")).toBe("player-a");
    expect(toggleExpandedLeaderboardPlayer("player-a", "player-b")).toBe("player-b");
    expect(toggleExpandedLeaderboardPlayer("player-b", "player-b")).toBeNull();
  });
});
