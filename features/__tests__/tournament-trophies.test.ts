import { describe, expect, it } from "vitest";
import { buildTournamentTrophyCollection, buildTournamentTrophyFormatStats, buildTournamentTrophySummary, formatVictoryCount, TOURNAMENT_TROPHY_FORMATS } from "../tournament-trophies";

describe("completed tournament trophy collection", () => {
  it("returns 13 displayed medals, marks earned and locked states, and counts each completed victory", () => {
    const collection = buildTournamentTrophyCollection([
      { tournament_id: "classic-2", tournament_title: "Classic Sunday", tournament_start_at: "2026-12-13T16:00:00.000Z", tournament_type: "classic" },
      { tournament_id: "classic-1", tournament_title: "Classic Historic", tournament_start_at: "2024-01-03T16:00:00.000Z", tournament_type: "classic" },
      { tournament_id: "bounty-1", tournament_title: "Bounty Night", tournament_start_at: "2025-06-02T16:00:00.000Z", tournament_type: "bounty" },
      { tournament_id: "qualification-1", tournament_title: "Qualification Final", tournament_start_at: "2025-05-01T16:00:00.000Z", tournament_type: "qualification_final" },
    ]);

    expect(collection.trophies).toHaveLength(13);
    expect(collection.totalVictories).toBe(3);
    expect(collection.trophies[0]).toMatchObject({ type: "classic", count: 2, earned: true });
    expect(collection.trophies[0].victories.map((item) => item.tournamentId)).toEqual(["classic-2", "classic-1"]);
    expect(collection.trophies.find((item) => item.type === "bounty")).toMatchObject({ count: 1, earned: true });
    expect(collection.trophies.find((item) => item.type === "phoenix")).toMatchObject({ count: 0, earned: false });
    expect(TOURNAMENT_TROPHY_FORMATS.map((item) => item.type)).toHaveLength(13);
    expect(TOURNAMENT_TROPHY_FORMATS.some((item) => item.type === "qualification_final")).toBe(false);
    expect(TOURNAMENT_TROPHY_FORMATS.find((item) => item.type === "boost_rating")).toMatchObject({
      slug: "boost-rating",
      name: "Main Event",
    });
  });

  it("does not infer a championship trophy or count unknown formats", () => {
    const collection = buildTournamentTrophyCollection([
      { tournament_id: "special", tournament_title: "Championship", tournament_start_at: "2026-01-01T00:00:00.000Z", tournament_type: "championship" },
      { tournament_id: "final-preset", tournament_title: "Финал месяца", tournament_start_at: "2026-01-02T00:00:00.000Z", tournament_type: "classic" },
    ]);

    expect(collection.totalVictories).toBe(1);
    expect(collection.trophies.find((item) => item.type === "classic")?.count).toBe(1);
    expect(collection.trophies.some((item) => item.slug === "championship")).toBe(false);
  });

  it("uses correct Russian victory count forms", () => {
    expect([0, 1, 2, 4, 5, 11, 21].map(formatVictoryCount)).toEqual([
      "0 побед", "1 победа", "2 победы", "4 победы", "5 побед", "11 побед", "21 победа",
    ]);
  });

  it("creates a count-only summary and ignores non-format award categories", () => {
    const summary = buildTournamentTrophySummary([
      { tournament_type: "classic", count: 4 },
      { tournament_type: "championship", count: 2 },
    ]);
    expect(summary.totalVictories).toBe(4);
    expect(summary.trophies).toHaveLength(13);
    expect(summary.trophies.every((item) => item.victories.length === 0)).toBe(true);
    expect(summary.trophies.find((item) => item.type === "classic")?.count).toBe(4);
  });

  it("sorts earned medals by wins and keeps format-order tie breaks deterministic", () => {
    const summary = buildTournamentTrophySummary([
      { tournament_type: "bounty", count: 2 },
      { tournament_type: "classic", count: 2 },
      { tournament_type: "phoenix", count: 5 },
    ]);
    expect(summary.trophies.slice(0, 3).map((item) => item.type)).toEqual([
      "phoenix", "classic", "bounty",
    ]);
    expect(summary.trophies.slice(3).every((item) => !item.earned)).toBe(true);
  });

  it("assigns shared competition ranks, deterministic leader order, and empty states", () => {
    const rows = [
      { player_id: "player-b", display_name: "Boris", count: 3 },
      { player_id: "player-a", display_name: "Anna", count: 3 },
      { player_id: "player-c", display_name: "Cyril", count: 1 },
      { player_id: "zero", display_name: "Zero", count: 0 },
    ];
    const tiedStats = buildTournamentTrophyFormatStats(rows, "player-b");
    expect(tiedStats).toMatchObject({ playerVictories: 3, playerRank: 1, holderCount: 3 });
    expect(tiedStats.leaders.map((item) => item.player_id)).toEqual([
      "player-a", "player-b", "player-c",
    ]);
    expect(buildTournamentTrophyFormatStats([], "new-player")).toEqual({
      playerVictories: 0,
      playerRank: null,
      holderCount: 0,
      leaders: [],
    });
  });
});
