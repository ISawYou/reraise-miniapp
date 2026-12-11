import { describe, expect, it } from "vitest";
import { calculateRatingPlaceStructureForTournament, calculateRatingPointsForTournament, calculateRatingPointsV2 } from "@/features/rating-v2";
import { allocateExactPlacementBudget, getDefaultNewTournamentScoringRulesVersion, rebalancedPlacementBudget } from "@/lib/rating-scoring-rules";
import { replayPkoEvents } from "@/lib/progressive-knockout-core";
import { getTournamentTypeBonusLines, getTournamentTypeInstructionLines } from "@/lib/tournament-helpers";
import { assertTournamentCreationShape, prepareTournamentCreation } from "@/lib/tournament-creation";
import { FAQ_CONTENT } from "@/config/faq-content";

const field = (n: number, entries: number, addons: number, koRate = 1) => Array.from({ length: n }, (_, i) => ({
  player_id: `p${i + 1}`, place: i + 1, arrived: true,
  entries: Math.floor(entries / n) + (i < entries % n ? 1 : 0),
  addons: Math.floor(addons / n) + (i < addons % n ? 1 : 0), knockouts: i === 0 ? (entries - 1) * koRate : 0,
  boss_knockouts: i < 2 ? 1 : 0,
}));

describe("versioned Bounty rating rebalance", () => {
  it.each([
    { players: 10, entries: 12, addons: 0 },
    { players: 20, entries: 26, addons: 3 },
    { players: 35, entries: 44, addons: 5 },
    { players: 60, entries: 72, addons: 8 },
  ])("preserves modeled Bounty and PKO total pool for $players-player synthetic fields", ({ players: n, entries: e, addons: d }) => {
    const roster = field(n, e, d);
    const p = calculateRatingPlaceStructureForTournament(roster, "bounty", "v2").reduce((sum, item) => sum + item.points, 0);
    const target = p + 2 * n + 5 * (e - 1);
    const bounty = calculateRatingPointsV2(roster, "bounty", { scoringRulesVersion: "bounty_rebalance_v1" }).results.reduce((sum, row) => sum + row.rating_points, 0);
    expect(bounty).toBe(target);

    const pkoRoster = roster.map(row => ({ ...row, knockouts: 0 }));
    const pkoParticipation = calculateRatingPointsV2(pkoRoster, "progressive_knockout", { scoringRulesVersion: "bounty_rebalance_v1" }).results.reduce((sum, row) => sum + row.rating_points, 0);
    expect(pkoParticipation + 10 * e).toBe(target);
  });

  it("keeps FAQ current values explicit and describes the opt-in ruleset", () => {
    const faq = FAQ_CONTENT.join("\n");
    expect(FAQ_CONTENT[2]).toContain("Размер стартового баунти указан в карточке конкретного турнира");
    expect(FAQ_CONTENT[2]).not.toContain("начальные **6 рейтинговых очков**");
    expect(faq).toContain("Версия правил `bounty_rebalance_v1`");
    expect(faq).toContain("каждый вход создаёт баунти **10 очков**");
    expect(faq).toContain("Каждому входу соответствует начальный счётчик 6 очков");
  });

  it("uses one kill-switch policy for new bounty-format defaults only", () => {
    expect(getDefaultNewTournamentScoringRulesVersion("bounty", true)).toBe("bounty_rebalance_v1");
    expect(getDefaultNewTournamentScoringRulesVersion("boss_bounty", true)).toBe("bounty_rebalance_v1");
    expect(getDefaultNewTournamentScoringRulesVersion("progressive_knockout", true)).toBe("bounty_rebalance_v1");
    for (const type of ["classic", "deep_stack", "mystery_bounty"] as const) {
      expect(getDefaultNewTournamentScoringRulesVersion(type, true)).toBe("current");
    }
    expect(getDefaultNewTournamentScoringRulesVersion("bounty", false)).toBe("current");
  });

  it("keeps current scoring as the default and changes only the three named formats", () => {
    const players = field(35, 44, 5);
    const bountyCurrent = calculateRatingPointsV2(players, "bounty");
    const bountyRebalanced = calculateRatingPointsV2(players, "bounty", { scoringRulesVersion: "bounty_rebalance_v1" });
    expect(bountyCurrent).toEqual(calculateRatingPointsV2(players, "bounty", { scoringRulesVersion: "current" }));
    expect(bountyRebalanced.results[0].knockout_points).toBe(bountyCurrent.results[0].knockout_points * 2);
    expect(calculateRatingPointsV2(players, "boss_bounty", { scoringRulesVersion: "bounty_rebalance_v1" }).results.map(x => x.boss_bounty_points))
      .toEqual(calculateRatingPointsV2(players, "boss_bounty").results.map(x => x.boss_bounty_points));
    for (const type of ["classic", "deep_stack", "mystery_bounty"] as const) {
      expect(calculateRatingPointsV2(players, type, { scoringRulesVersion: "bounty_rebalance_v1" }))
        .toEqual(calculateRatingPointsV2(players, type));
    }
  });

  it.each(["bounty", "boss_bounty", "progressive_knockout"] as const)("allocates exact sum and positive places for %s", type => {
    const players = field(35, 44, 5);
    const oldPlaces = calculateRatingPlaceStructureForTournament(players, type, "v2");
    const currentPool = oldPlaces.reduce((sum, p) => sum + p.points, 0);
    const budget = rebalancedPlacementBudget({ tournamentType: type, currentPlacementPool: currentPool, uniquePlayers: 35, physicalEntries: 44, ratedPlaces: oldPlaces.length })!;
    const newer = calculateRatingPlaceStructureForTournament(players, type, "v2", { scoringRulesVersion: "bounty_rebalance_v1" });
    expect(newer.reduce((sum, p) => sum + p.points, 0)).toBe(budget);
    expect(newer).toHaveLength(oldPlaces.length);
    expect(newer.every(p => p.points > 0)).toBe(true);
    expect(allocateExactPlacementBudget(budget, oldPlaces, type)).toEqual(newer);
  });

  it("matches the common target for modeled Bounty and PKO fields and cannot inflate Boss", () => {
    const players = field(35, 44, 5);
    const oldBounty = calculateRatingPointsV2(players, "bounty").results.reduce((s, r) => s + r.rating_points, 0);
    const newBounty = calculateRatingPointsV2(players, "bounty", { scoringRulesVersion: "bounty_rebalance_v1" }).results.reduce((s, r) => s + r.rating_points, 0);
    const p = calculateRatingPlaceStructureForTournament(players, "bounty", "v2").reduce((s, r) => s + r.points, 0);
    const target = p + 2 * 35 + 5 * (44 - 1);
    expect(oldBounty).toBe(p + 2 * 35 + 5 * (44 - 1));
    expect(newBounty).toBe(target);

    const oldBoss = calculateRatingPointsV2(players, "boss_bounty").results.reduce((s, r) => s + r.rating_points, 0);
    const newBoss = calculateRatingPointsV2(players, "boss_bounty", { scoringRulesVersion: "bounty_rebalance_v1" }).results.reduce((s, r) => s + r.rating_points, 0);
    expect(newBoss).toBeLessThanOrEqual(oldBoss);

    const pkoPlayers = field(35, 44, 5).map(p => ({ ...p, knockouts: 0 }));
    const oldPkoPlace = calculateRatingPlaceStructureForTournament(pkoPlayers, "progressive_knockout", "v2").reduce((s, r) => s + r.points, 0);
    const newPkoPlace = calculateRatingPlaceStructureForTournament(pkoPlayers, "progressive_knockout", "v2", { scoringRulesVersion: "bounty_rebalance_v1" }).reduce((s, r) => s + r.points, 0);
    const newPkoBase = calculateRatingPointsV2(pkoPlayers, "progressive_knockout", { scoringRulesVersion: "bounty_rebalance_v1" }).results.reduce((s, r) => s + r.rating_points, 0);
    expect(newPkoBase).toBe(newPkoPlace + 2 * 35);
    expect(newPkoPlace + 2 * 35 + 10 * 44).toBe(oldPkoPlace + 2 * 35 + 5 * (44 - 1));
  });

  it("detects infeasible budgets explicitly, with no negative or removed places", () => {
    expect(() => allocateExactPlacementBudget(-3, [{ place: 1, points: 10 }], "bounty")).toThrow(/Недостаточный фонд/);
    expect(() => allocateExactPlacementBudget(2, [{ place: 1, points: 10 }, { place: 2, points: 8 }, { place: 3, points: 6 }], "bounty")).toThrow(/Недостаточный фонд/);
    expect(rebalancedPlacementBudget({ tournamentType: "bounty", currentPlacementPool: 140, uniquePlayers: 10, physicalEntries: 60, ratedPlaces: 3 })).toBe(28);
  });

  it.each([
    { p: 100, e: 2, m: 2, raw: 95, floor: 20, expected: 95 },
    { p: 100, e: 17, m: 3, raw: 20, floor: 20, expected: 20 },
    { p: 100, e: 30, m: 3, raw: -45, floor: 20, expected: 20 },
    { p: 9, e: 100, m: 4, raw: -486, floor: 2, expected: 4 },
  ])("applies the Bounty minimum placement floor for P=$p E=$e M=$m", ({ p, e, m, raw, floor, expected }) => {
    expect(rebalancedPlacementBudget({ tournamentType: "bounty", currentPlacementPool: p, uniquePlayers: Math.max(m, 1), physicalEntries: e, ratedPlaces: m })).toBe(expected);
    expect(Math.max(raw, Math.ceil(p * 0.2), m)).toBe(expected);
    expect(expected).toBeGreaterThanOrEqual(floor);
    expect(allocateExactPlacementBudget(expected, Array.from({ length: m }, (_, i) => ({ place: i + 1, points: 10 - i })), "bounty").every(place => place.points >= 1)).toBe(true);
  });

  it("keeps exact-sum allocation at the minimum floor and reports the exceptional issuance", () => {
    const places = [{ place: 1, points: 100 }, { place: 2, points: 50 }, { place: 3, points: 25 }];
    const budget = rebalancedPlacementBudget({ tournamentType: "progressive_knockout", currentPlacementPool: 100, uniquePlayers: 10, physicalEntries: 60, ratedPlaces: 3 });
    expect(budget).toBe(20);
    const allocated = allocateExactPlacementBudget(budget!, places, "progressive_knockout");
    expect(allocated.reduce((sum, item) => sum + item.points, 0)).toBe(20);
    expect(allocated.every(item => item.points > 0)).toBe(true);
  });

  it("consumes frozen placement points without recalculating the infeasible candidate budget", () => {
    const p = field(10, 60, 0).map((player, index) => ({ ...player, entries: index < 5 ? 7 : 6 }));
    const frozen = Array.from({ length: 3 }, (_, i) => ({ place: i + 1, points: 2 }));
    expect(() => calculateRatingPointsForTournament(p, "bounty", "v2", { scoringRulesVersion: "bounty_rebalance_v1", ratingPlaces: frozen })).not.toThrow();
    expect(calculateRatingPointsForTournament(p, "bounty", "v2", { scoringRulesVersion: "bounty_rebalance_v1", ratingPlaces: frozen }).results[0].itm_points).toBe(2);
  });

  it("replays historical PKO entries at 6 and explicit rebalance entries at 10", () => {
    const old = replayPkoEvents([{ kind: "entry", eventId: "old", entryId: "old-entry", playerId: "p1" }]);
    const newer = replayPkoEvents([{ kind: "entry", eventId: "new", entryId: "new-entry", playerId: "p1", startingBounty: 10 }]);
    expect(old.entries[0].bounty).toBe(6);
    expect(newer.entries[0].bounty).toBe(10);
    expect(old.totalBountyCreated).toBe(6);
    expect(newer.totalBountyCreated).toBe(10);
  });

  it("keeps new-version re-entry, shared odd splits, winner payout and void accounting conserved", () => {
    const events = [
      { kind: "entry", eventId: "e1", entryId: "a1", playerId: "a", startingBounty: 10 },
      { kind: "entry", eventId: "e2", entryId: "b1", playerId: "b", startingBounty: 10 },
      { kind: "entry", eventId: "e3", entryId: "c1", playerId: "c", startingBounty: 10 },
      { kind: "knockout", eventId: "k1", eliminatedEntryId: "b1", shares: [
        { recipientEntryId: "a1", points: 5 }, { recipientEntryId: "c1", points: 5 },
      ] },
      { kind: "entry", eventId: "e4", entryId: "b2", playerId: "b", startingBounty: 10 },
      { kind: "knockout", eventId: "k2", eliminatedEntryId: "c1", shares: [{ recipientEntryId: "a1", points: 13 }] },
      { kind: "knockout", eventId: "k3", eliminatedEntryId: "b2", shares: [{ recipientEntryId: "a1", points: 10 }] },
    ] as const;
    expect(replayPkoEvents(events.slice(0, 5)).entries.find(entry => entry.entryId === "b2")).toMatchObject({ bounty: 10, status: "active" });
    const live = replayPkoEvents(events);
    expect(live.entries.find(entry => entry.entryId === "b2")).toMatchObject({ bounty: 0, status: "eliminated" });
    expect(live.players.find(player => player.playerId === "a")).toMatchObject({ earnedKoPoints: 13, entryCount: 1 });
    expect(live.totalBountyCreated).toBe(40);
    const finished = replayPkoEvents([...events, { kind: "finish", eventId: "f1", winnerEntryId: "a1" }]);
    expect(finished.distributedRatingPoints).toBe(40);
    expect(finished.outstandingBounty).toBe(0);
    const voided = replayPkoEvents([...events, { kind: "finish", eventId: "f1", winnerEntryId: "a1" }, { kind: "void_finish", eventId: "vf1", targetEventId: "f1" }]);
    expect(voided.distributedRatingPoints).toBe(15);
    expect(voided.outstandingBounty).toBe(25);
  });

  it("shows version-aware rules and applies the canonical new-create default with a kill switch", () => {
    expect(getTournamentTypeBonusLines("bounty", "v2")).toContain("Нокауты: +5 очков");
    expect(getTournamentTypeBonusLines("bounty", "v2", "bounty_rebalance_v1")[0]).toContain("нокаут — 10 очков");
    expect(getTournamentTypeInstructionLines("progressive_knockout", "bounty_rebalance_v1").join(" ")).toContain("вход создаёт баунти 10");
    expect(getTournamentTypeBonusLines("boss_bounty", "v2", "bounty_rebalance_v1").join(" ")).toContain("Обычный нокаут — 5 очков; при нокауте игрока со статусом Босс к обычным 5 начисляется дополнительный бонус +10");
    const newDescriptions = [
      ...getTournamentTypeBonusLines("bounty", "v2", "bounty_rebalance_v1"),
      ...getTournamentTypeBonusLines("boss_bounty", "v2", "bounty_rebalance_v1"),
      ...getTournamentTypeInstructionLines("progressive_knockout", "bounty_rebalance_v1"),
    ].join(" ");
    expect(newDescriptions).toContain("ceil(20% P)");
    expect(newDescriptions).toContain("теоретическое число выбывших");
    expect(getTournamentTypeBonusLines("boss_bounty", "v2").join(" ")).toContain("дополнительный бонус +10");
    const input = { title: "B", description: "B", location: "Tver", start_at: "2026-12-20T16:00:00Z", max_players: 46, tournament_type: "bounty" as const, scoring_rules_version: "bounty_rebalance_v1" as const };
    const previous = process.env.ENABLE_BOUNTY_RATING_REBALANCE_V1;
    process.env.ENABLE_BOUNTY_RATING_REBALANCE_V1 = "true";
    expect(() => assertTournamentCreationShape(input)).not.toThrow();
    expect(prepareTournamentCreation({ ...input, scoring_rules_version: undefined }, "season").scoring_rules_version).toBe("bounty_rebalance_v1");
    process.env.ENABLE_BOUNTY_RATING_REBALANCE_V1 = "false";
    expect(() => assertTournamentCreationShape(input)).toThrow(/отключена/);
    if (previous === undefined) delete process.env.ENABLE_BOUNTY_RATING_REBALANCE_V1;
    else process.env.ENABLE_BOUNTY_RATING_REBALANCE_V1 = previous;
    expect(prepareTournamentCreation({ ...input, scoring_rules_version: "current" }, "season").scoring_rules_version).toBe("current");
    expect(() => calculateRatingPointsForTournament(field(10, 10, 0), "bounty", "legacy", { scoringRulesVersion: "bounty_rebalance_v1" })).toThrow(/требует Rating Engine v2/);
  });
});
