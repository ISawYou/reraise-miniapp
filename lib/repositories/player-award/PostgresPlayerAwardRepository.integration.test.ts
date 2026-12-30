import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import postgres from "postgres";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const databaseUrl = process.env.AWARDS_TEST_DATABASE_URL;
let raw: ReturnType<typeof postgres> | null = null;

if (databaseUrl) {
  const parsed = new URL(databaseUrl);
  if (!(["127.0.0.1", "localhost", "::1"].includes(parsed.hostname)) || parsed.pathname !== "/awards_test") {
    throw new Error("AWARDS_TEST_DATABASE_URL must point only to the loopback awards_test database");
  }
  // The Drizzle proxy reads this only when the repository is first used.
  process.env.DATABASE_URL = databaseUrl;
  raw = postgres(databaseUrl);
}

const { PostgresPlayerAwardRepository } = await import("./PostgresPlayerAwardRepository");
const repository = new PostgresPlayerAwardRepository();
const rootId = "00000000-0000-4000-8000-000000000001";
const aliasId = "00000000-0000-4000-8000-000000000002";
const adminId = "00000000-0000-4000-8000-000000000003";
const duplicateId = "00000000-0000-4000-8000-000000000004";
const lateId = "00000000-0000-4000-8000-000000000006";

const integration = databaseUrl ? describe : describe.skip;

integration("PostgresPlayerAwardRepository against disposable PostgreSQL", () => {
  beforeAll(async () => {
    if (!raw) return;
    const setup = `
      DROP TABLE IF EXISTS public.player_award_preparations CASCADE;
      DROP TABLE IF EXISTS public.player_awards CASCADE;
      DROP TABLE IF EXISTS public.player_achievements CASCADE;
      DROP TABLE IF EXISTS public.players CASCADE;
      CREATE TABLE public.players (
        id uuid PRIMARY KEY,
        display_name text NOT NULL,
        admin_display_name text,
        username text,
        role text NOT NULL DEFAULT 'player',
        merged_into_player_id uuid REFERENCES public.players(id)
      );
      CREATE TABLE public.player_achievements (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        player_id uuid NOT NULL REFERENCES public.players(id),
        achievement_code text NOT NULL,
        current_value integer NOT NULL DEFAULT 0,
        completed_at timestamptz,
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (player_id, achievement_code)
      );
    `;
    for (const statement of setup.split(";").map((part) => part.trim()).filter(Boolean)) {
      await raw.unsafe(statement);
    }
    const migration = await readFile(join(process.cwd(), "lib/db/migrations/0056_awards_2026_personal_awards.sql"), "utf8");
    for (const statement of migration.split("--> statement-breakpoint").map((part) => part.trim()).filter(Boolean)) {
      await raw.unsafe(statement);
    }
  });

  beforeEach(async () => {
    if (!raw) return;
    await raw.unsafe("TRUNCATE public.player_award_preparations, public.player_awards, public.player_achievements, public.players CASCADE");
    await raw`INSERT INTO public.players (id, display_name, role) VALUES (${rootId}, 'Exact Alias Root', 'player'), (${adminId}, 'Awards Admin', 'admin'), (${duplicateId}, 'Duplicate Name', 'player')`;
    await raw`INSERT INTO public.players (id, display_name, merged_into_player_id) VALUES (${aliasId}, 'Historical Alias', ${rootId})`;
    await raw`INSERT INTO public.players (id, display_name) VALUES ('00000000-0000-4000-8000-000000000005', 'Duplicate Name')`;
  });

  afterAll(async () => {
    if (raw) await raw.end({ timeout: 2 });
  });

  it("resolves exact names through merged aliases and preserves ambiguous duplicate names", async () => {
    const result = await repository.resolveExactNames(["Historical Alias", "Duplicate Name", "Missing"]);
    expect(result.get("Historical Alias")).toEqual([{ id: rootId, displayName: "Exact Alias Root" }]);
    expect(result.get("Duplicate Name")).toHaveLength(2);
    expect(result.get("Missing")).toEqual([]);
    expect(await repository.searchCanonicalPlayers("Duplicate")).toHaveLength(2);
  });

  it("imports preparations idempotently, leaves unmatched records deferred, and never grants during import", async () => {
    const prepared = [
      { awardYear: 2026 as const, recipientKey: "awards_2026:champion:synthetic-one", recipientName: "Exact Alias Root", awardKey: "awards_2026_champion", title: "Synthetic Champion", nomination: "Synthetic nomination", description: "Synthetic citation", location: null, matchedPlayerId: rootId, manualMatch: false },
      { awardYear: 2026 as const, recipientKey: "awards_2026:team:synthetic-two", recipientName: "Not Registered Yet", awardKey: "awards_2026_team", title: "Synthetic Team", nomination: "Synthetic nomination", description: "Synthetic citation", location: null, matchedPlayerId: null, manualMatch: false },
    ];
    const first = await repository.savePreparations(prepared, adminId);
    expect(first.insertedKeys).toEqual(prepared.map((item) => item.recipientKey));
    expect(first.rows).toHaveLength(2);
    expect(first.rows[1].matchedPlayerId).toBeNull();
    expect(await repository.listByRecipientKeys(prepared.map((item) => item.recipientKey))).toHaveLength(0);

    const repeated = await repository.savePreparations(prepared, adminId);
    expect(repeated.insertedKeys).toEqual([]);
    expect(await repository.listPreparations()).toHaveLength(2);
    expect(await raw!.unsafe("SELECT count(*)::int AS count FROM public.player_awards")).toMatchObject([{ count: 0 }]);
  });

  it("does not overwrite an existing preparation when a duplicate key has changed content", async () => {
    const item = { awardYear: 2026 as const, recipientKey: "awards_2026:laureate:synthetic", recipientName: "Exact Alias Root", awardKey: "awards_2026_laureate", title: "Synthetic Laureate", nomination: "Synthetic nomination", description: "Original citation", location: null, matchedPlayerId: rootId, manualMatch: false };
    await repository.savePreparations([item], adminId);
    await expect(repository.savePreparations([{ ...item, description: "Changed citation" }], adminId)).rejects.toThrow();
    expect((await repository.listPreparations())[0].description).toBe("Original citation");
  });

  it("allows a late exact match and records an explicit manual account choice", async () => {
    const late = { awardYear: 2026 as const, recipientKey: "awards_2026:team:late", recipientName: "Registered Later", awardKey: "awards_2026_team", title: "Synthetic Team", nomination: "Synthetic nomination", description: "Synthetic citation", location: null, matchedPlayerId: null, manualMatch: false };
    await repository.savePreparations([late], adminId);
    await raw!.unsafe(`INSERT INTO public.players (id, display_name) VALUES ('${lateId}', 'Registered Later')`);
    const lateMatches = await repository.resolveExactNames([late.recipientName]);
    expect(lateMatches.get(late.recipientName)).toEqual([{ id: lateId, displayName: "Registered Later" }]);
    await repository.savePreparations([{ ...late, matchedPlayerId: lateId, manualMatch: false }], adminId);
    const lateStored = (await repository.listPreparations())[0];
    expect(lateStored.matchedPlayerId).toBe(lateId);
    expect(lateStored.manualMatch).toBe(false);

    const ambiguous = { ...late, recipientKey: "awards_2026:ambassador:synthetic", recipientName: "Duplicate Name", awardKey: "awards_2026_ambassador", title: "Synthetic Ambassador", matchedPlayerId: null };
    await repository.savePreparations([ambiguous], adminId);
    const matches = await repository.resolveExactNames([ambiguous.recipientName]);
    expect(matches.get(ambiguous.recipientName)).toHaveLength(2);
    const mapped = await repository.setManualPreparationMatch(ambiguous.recipientKey, duplicateId, adminId);
    expect(mapped?.matchedPlayerId).toBe(duplicateId);
    const stored = (await repository.listPreparations()).find((row) => row.recipientKey === ambiguous.recipientKey);
    expect(stored?.matchedPlayerId).toBe(duplicateId);
    expect(stored?.manualMatch).toBe(true);
    expect(stored?.matchedByPlayerId).toBe(adminId);
    expect(stored?.matchedAt).toBeInstanceOf(Date);
    expect(await repository.listByRecipientKeys([ambiguous.recipientKey])).toHaveLength(0);
  });

  it("grants several permanent awards once, upserts showcase achievements, and keeps the first audit timestamp", async () => {
    const grants = [
      { playerId: rootId, awardKey: "awards_2026_champion", recipientKey: "award:champion", title: "Champion", nomination: "Champion of 2026", description: "Citation", location: null },
      { playerId: rootId, awardKey: "awards_2026_ambassador", recipientKey: "award:ambassador", title: "Ambassador", nomination: "Sochi and Kaliningrad", description: "Citation", location: "Synthetic regional award" },
    ];
    const first = await repository.grantMany(grants, adminId);
    expect(first.insertedRecipientKeys).toEqual(["award:champion", "award:ambassador"]);
    expect(first.rows).toHaveLength(2);

    const firstTimestamps = new Map(first.rows.map((row) => [row.recipientKey, row.grantedAt.getTime()]));
    const repeated = await repository.grantMany(grants, adminId);
    expect(repeated.insertedRecipientKeys).toEqual([]);
    expect(repeated.rows).toHaveLength(2);
    for (const row of repeated.rows) expect(row.grantedAt.getTime()).toBe(firstTimestamps.get(row.recipientKey));

    const achievements = await raw!.unsafe("SELECT achievement_code, current_value, completed_at FROM public.player_achievements ORDER BY achievement_code");
    expect(achievements).toHaveLength(2);
    expect(achievements.every((row) => row.current_value === 1 && row.completed_at !== null)).toBe(true);
    expect(await repository.findForCanonicalPlayer(rootId)).toHaveLength(2);
  });

  it("rolls back the complete batch when actor audit integrity fails", async () => {
    const grant = { playerId: rootId, awardKey: "awards_2026_team", recipientKey: "award:team", title: "Team", nomination: "Team 2026", description: "Citation", location: null };
    await expect(repository.grantMany([grant], "00000000-0000-4000-8000-000000000099")).rejects.toBeTruthy();
    const awards = await raw!.unsafe("SELECT count(*)::int AS count FROM public.player_awards");
    const achievements = await raw!.unsafe("SELECT count(*)::int AS count FROM public.player_achievements");
    expect(awards[0].count).toBe(0);
    expect(achievements[0].count).toBe(0);
  });

  it("acknowledges the canonical player's award greeting once", async () => {
    await repository.grantMany([
      { playerId: aliasId, awardKey: "awards_2026_laureate", recipientKey: "award:laureate", title: "Laureate", nomination: "Hunter", description: "Citation", location: null },
    ], adminId);
    expect(await repository.acknowledgeForCanonicalPlayer(rootId)).toBe(1);
    expect(await repository.acknowledgeForCanonicalPlayer(rootId)).toBe(0);
    const rows = await repository.findForCanonicalPlayer(rootId);
    expect(rows).toHaveLength(1);
    expect(rows[0].acknowledgedAt).toBeInstanceOf(Date);
  });
});
