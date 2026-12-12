import { describe, expect, it } from "vitest";
import { tournaments } from "@/lib/db/schema";
import type { TournamentRow } from "@/types/database";
import {
  mapRowToTournament,
  tournamentColumnValues,
} from "../PostgresTournamentRepository";

function dbRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "t1",
    title: "T",
    description: null,
    location: null,
    googleSheetTabName: null,
    startAt: new Date("2026-01-01T00:00:00.000Z"),
    maxPlayers: 20,
    startingStack: 50_000,
    lateRegistrationEndsAt: null,
    kind: "free",
    tournamentType: "classic",
    seasonId: null,
    status: "open",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    ratingFormulaVersion: "v2",
    scoringRulesVersion: "current",
    ratingGuarantee: null,
    placementPointsMultiplier: 1,
    isFinal: false,
    ...overrides,
  } as typeof tournaments.$inferSelect;
}

describe("PostgreSQL tournament mapping", () => {
  it("maps the final-tournament flag from the canonical row", () => {
    expect(mapRowToTournament(dbRow({ isFinal: true })).is_final).toBe(true);
    expect(mapRowToTournament(dbRow({ isFinal: false })).is_final).toBe(false);
  });

  it("preserves is_final on create, update and patch payloads", () => {
    const input = { is_final: true } satisfies Partial<TournamentRow>;
    expect(tournamentColumnValues(input).isFinal).toBe(true);
  });

  it("defaults a missing final flag to false", () => {
    const row = dbRow() as Record<string, unknown>;
    delete row.isFinal;
    expect(mapRowToTournament(row as typeof tournaments.$inferSelect).is_final).toBe(false);
  });
});
