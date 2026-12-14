import { describe, expect, it } from "vitest";
import { prepareTournamentCreation } from "@/lib/tournament-creation";

const base = {
  title: "AKIS — Финальный турнир",
  description: "Synthetic acceptance fixture",
  location: "Club",
  start_at: "2026-12-19T15:00:00.000Z",
  max_players: 18,
  tournament_type: "phoenix" as const,
};

describe("closed tournament creation axes", () => {
  it("keeps the approved AKIS shape explicit and independent", () => {
    expect(prepareTournamentCreation({
      ...base,
      registration_mode: "invite_only",
      rating_enabled: false,
      max_reentries: 1,
      reentry_fee_rub: 1500,
    }, "synthetic-season")).toMatchObject({
      registration_mode: "invite_only",
      rating_enabled: false,
      max_reentries: 1,
      reentry_fee_rub: 1500,
      starting_stack: 50000,
      max_players: 18,
      is_final: false,
    });
  });

  it("does not couple private admission to ratings or format for other tournaments", () => {
    expect(prepareTournamentCreation({
      ...base,
      registration_mode: "public",
      rating_enabled: false,
      max_reentries: 0,
    }, "synthetic-season")).toMatchObject({
      registration_mode: "public",
      rating_enabled: false,
      max_reentries: 0,
      tournament_type: "phoenix",
    });
    expect(prepareTournamentCreation({
      ...base,
      tournament_type: "classic",
      registration_mode: "invite_only",
      rating_enabled: true,
    }, "synthetic-season")).toMatchObject({
      registration_mode: "invite_only",
      rating_enabled: true,
      tournament_type: "classic",
    });
  });
});
