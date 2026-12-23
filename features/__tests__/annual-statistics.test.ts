import { afterEach, describe, expect, it, vi } from "vitest";
import { buildAnnualStatistics, type AnnualResult, WRAPPED_YEAR_END, WRAPPED_YEAR_START } from "@/features/annual-statistics";
import { isWrappedOwnerPreviewAvailable, isWrappedPubliclyAvailable } from "@/lib/wrapped-campaign";

const identity = { displayName: "Игрок", username: "player", avatarUrl: null };
afterEach(() => vi.unstubAllEnvs());
function result(playerId: string, tournamentId: number, place: number, format = "classic", day = tournamentId): AnnualResult {
  return { playerId, displayName: playerId, username: null, avatarUrl: null, tournamentId: String(tournamentId), title: `Турнир ${tournamentId}`, startAt: new Date(`2026-01-${String(Math.min(day, 28)).padStart(2, "0")}T12:00:00+03:00`), format, place, ratingPoints: 5 + place, knockouts: 0 };
}

describe("annual statistics", () => {
  it("returns a clean zero-history profile without fabricated results", () => {
    const stats = buildAnnualStatistics("p", [], [], new Date("2026-12-20T12:00:00Z"), identity);
    expect(stats.hasHistory).toBe(false);
    expect(stats.player.displayName).toBe("Игрок");
    expect(stats.tournaments).toBe(0);
    expect(stats.winRate).toBeNull();
    expect(stats.firstTournament).toBeNull();
    expect(stats.bestResults).toEqual([]);
  });

  it("uses the Europe/Moscow calendar year as a half-open interval", () => {
    expect(WRAPPED_YEAR_START.toISOString()).toBe("2025-12-31T21:00:00.000Z");
    expect(WRAPPED_YEAR_END.toISOString()).toBe("2026-12-31T21:00:00.000Z");
    expect(WRAPPED_YEAR_END.getTime() - WRAPPED_YEAR_START.getTime()).toBe(365 * 24 * 60 * 60 * 1000);
  });

  it("handles one tournament and no wins with exact ratios", () => {
    const stats = buildAnnualStatistics("p", [result("p", 1, 4)], [], undefined, identity);
    expect(stats.tournaments).toBe(1);
    expect(stats.wins).toBe(0);
    expect(stats.winRate).toBe(0);
    expect(stats.topThree).toBe(0);
    expect(stats.favoriteFormat?.count).toBe(1);
  });

  it("counts multiple wins, top three, active month and format wins", () => {
    const rows = [result("p", 1, 1, "classic", 2), result("p", 2, 1, "bomb_pot", 10), result("p", 3, 2, "classic", 11), result("p", 4, 1, "classic", 12)];
    const stats = buildAnnualStatistics("p", rows, [], undefined, identity);
    expect([stats.tournaments, stats.wins, stats.topThree, stats.formatsWon]).toEqual([4, 3, 4, 2]);
    expect(stats.strongestFormat?.name).toBe("Классический");
    expect(stats.mostActiveMonth?.name).toBe("январе");
  });

  it("recognizes a verified solo leader by actual wins", () => {
    const rows: AnnualResult[] = [];
    for (let player = 0; player < 12; player += 1) {
      for (let tournament = 1; tournament <= 5; tournament += 1) rows.push(result(`p${player}`, tournament, player === 0 && tournament <= 3 ? 1 : 5));
    }
    const stats = buildAnnualStatistics("p0", rows, [], undefined, identity);
    expect(stats.recognition).toMatchObject({ metric: "wins", title: "Настоящий чемпион", value: "№1", rank: 1, tiedPlayers: 1, count: 3 });
    expect(stats.recognition?.body).toBe("Единоличное первое место: 3 победы за год.");
    expect(stats.recognition?.body).not.toContain("перцентиль");
    expect(stats.finalTables).toBeNull();
    expect(stats.knockouts).toBeNull();
  });

  it("explains equal results without calling a shared leader the sole champion", () => {
    const rows: AnnualResult[] = [];
    for (let player = 0; player < 12; player += 1) {
      for (let tournament = 1; tournament <= 5; tournament += 1) rows.push(result(`p${player}`, tournament, player < 2 && tournament <= 4 ? 1 : 5));
    }
    const stats = buildAnnualStatistics("p0", rows, [], undefined, identity);
    expect(stats.recognition).toMatchObject({ title: "В числе лидеров", value: "ТОП-5", rank: 1, tiedPlayers: 2, count: 4 });
    expect(stats.recognition?.body).toBe("Делишь первое место: 4 победы за год. Вместе с тобой — ещё одним игроком.");
  });

  it("omits recognition for small history, small cohorts, and indistinct records", () => {
    const smallPlayer = [result("p", 1, 1), result("p", 2, 1), result("p", 3, 1), result("p", 4, 1)];
    expect(buildAnnualStatistics("p", smallPlayer, []).recognition).toBeNull();
    const smallCohort = Array.from({ length: 5 }, (_, i) => result("p", i + 1, 1));
    expect(buildAnnualStatistics("p", smallCohort, []).recognition).toBeNull();

    const rows: AnnualResult[] = [];
    for (let player = 0; player < 12; player += 1) {
      for (let tournament = 1; tournament <= 15; tournament += 1) rows.push(result(`p${player}`, tournament, 4));
    }
    expect(buildAnnualStatistics("p0", rows, []).recognition).toBeNull();
  });

  it("keeps achievement completion timestamps as supplied", () => {
    const completedAt = new Date("2026-12-31T20:59:59Z");
    const stats = buildAnnualStatistics("p", [], [{ code: "first_win", completedAt }, { code: "unknown", completedAt }], undefined, identity);
    expect(stats.achievements).toEqual([{ code: "first_win", name: "Первая победа", description: "Победить в одном турнире", visualKey: "triumphator", tier: "bronze", completedAt: completedAt.toISOString() }]);
  });

  it("keeps per-format wins as statistics and never calls them earned trophies", () => {
    const stats = buildAnnualStatistics("p", [result("p", 1, 1, "classic"), result("p", 2, 1, "classic"), result("p", 3, 4)], []);
    expect(stats.formatWins).toEqual([{ format: "Классический", count: 2 }]);
    expect("earnedTrophies" in stats).toBe(false);
  });
});

describe("wrapped campaign gates", () => {
  it("is disabled by default even after the Moscow launch date", () => {
    vi.stubEnv("WRAPPED_2026_ENABLED", undefined);
    expect(isWrappedPubliclyAvailable(new Date("2026-12-22T12:00:00Z"))).toBe(false);
  });

  it("opens at 00:00 Moscow only when the runtime flag is true", () => {
    vi.stubEnv("WRAPPED_2026_ENABLED", "true");
    expect(isWrappedPubliclyAvailable(new Date("2026-12-21T20:59:59Z"))).toBe(false);
    expect(isWrappedPubliclyAvailable(new Date("2026-12-21T21:00:00Z"))).toBe(true);
    vi.stubEnv("WRAPPED_2026_ENABLED", "false");
    expect(isWrappedPubliclyAvailable(new Date("2026-12-22T12:00:00Z"))).toBe(false);
  });

  it("allows owner preview only when explicitly enabled in development", () => {
    const oldFlag = process.env.WRAPPED_2026_OWNER_PREVIEW;
    vi.stubEnv("NODE_ENV", "development");
    process.env.WRAPPED_2026_OWNER_PREVIEW = "true";
    expect(isWrappedOwnerPreviewAvailable()).toBe(true);
    process.env.WRAPPED_2026_OWNER_PREVIEW = "false";
    expect(isWrappedOwnerPreviewAvailable()).toBe(false);
    if (oldFlag === undefined) delete process.env.WRAPPED_2026_OWNER_PREVIEW;
    else process.env.WRAPPED_2026_OWNER_PREVIEW = oldFlag;
  });
});
