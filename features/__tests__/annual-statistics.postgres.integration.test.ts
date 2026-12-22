import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres, { type Sql } from "postgres";

const TEST_URL = process.env.RERAISE_WRAPPED_TEST_DATABASE_URL;
const describePostgres = TEST_URL ? describe : describe.skip;
const PLAYER_ID = "92000000-0000-4000-8000-000000000001";
const OTHER_PLAYER_ID = "92000000-0000-4000-8000-000000000002";
const TOURNAMENT_IDS = Array.from({ length: 8 }, (_, index) =>
  `92000000-0000-4000-8000-${(0x10 + index).toString(16).padStart(12, "0")}`,
);

function assertDisposableDatabase(value: string) {
  const url = new URL(value);
  if (!["localhost", "127.0.0.1"].includes(url.hostname) || !url.pathname.includes("wrapped_test")) {
    throw new Error("Wrapped PostgreSQL integration test requires a disposable localhost database named wrapped_test");
  }
}

describePostgres("getAnnualStatistics against disposable PostgreSQL", () => {
  let client: Sql;
  let getAnnualStatistics: typeof import("@/features/annual-statistics")["getAnnualStatistics"];

  beforeAll(async () => {
    assertDisposableDatabase(TEST_URL!);
    process.env.DATABASE_PROVIDER = "postgres";
    process.env.DATABASE_URL = TEST_URL!;
    client = postgres(TEST_URL!, { max: 4, onnotice: () => undefined });
    for (const id of TOURNAMENT_IDS) await client`DELETE FROM tournaments WHERE id = ${id}::uuid`;
    await client`DELETE FROM players WHERE id IN (${PLAYER_ID}::uuid, ${OTHER_PLAYER_ID}::uuid)`;
    await client`INSERT INTO players (id, display_name, role) VALUES
      (${PLAYER_ID}::uuid, 'Wrapped synthetic', 'player'),
      (${OTHER_PLAYER_ID}::uuid, 'Wrapped other', 'player')`;
    const fixtures = [
      { at: "2025-12-31T20:59:59.999Z", status: "completed", player: PLAYER_ID, arrived: true, points: 90, place: 1 }, // before Moscow year
      { at: "2025-12-31T21:00:00.000Z", status: "completed", player: PLAYER_ID, arrived: true, points: 7, place: 2 }, // inclusive boundary
      { at: "2026-06-01T09:00:00.000Z", status: "completed", player: PLAYER_ID, arrived: null, points: 19, place: 3 }, // legacy participation and frozen historical points
      { at: "2026-06-02T09:00:00.000Z", status: "completed", player: PLAYER_ID, arrived: false, points: 100, place: 1 },
      { at: "2026-06-03T09:00:00.000Z", status: "completed", player: PLAYER_ID, arrived: null, points: 0, place: 1 },
      { at: "2026-06-04T09:00:00.000Z", status: "open", player: PLAYER_ID, arrived: true, points: 80, place: 1 },
      { at: "2026-12-31T21:00:00.000Z", status: "completed", player: PLAYER_ID, arrived: true, points: 70, place: 1 }, // exclusive boundary
      { at: "2026-08-01T09:00:00.000Z", status: "completed", player: OTHER_PLAYER_ID, arrived: true, points: 1000, place: 1 },
    ];
    for (const [index, fixture] of fixtures.entries()) {
      const tournamentId = TOURNAMENT_IDS[index]!;
      await client`INSERT INTO tournaments (id, title, start_at, max_players, status, tournament_type)
        VALUES (${tournamentId}::uuid, ${`Wrapped fixture ${index}`}, ${fixture.at}, 20, ${fixture.status}, 'classic')`;
      await client`INSERT INTO results (tournament_id, player_id, place, rating_points, arrived)
        VALUES (${tournamentId}::uuid, ${fixture.player}::uuid, ${fixture.place}, ${fixture.points}, ${fixture.arrived})`;
    }
    ({ getAnnualStatistics } = await import("@/features/annual-statistics"));
  });

  afterAll(async () => {
    if (!client) return;
    for (const id of TOURNAMENT_IDS) await client`DELETE FROM tournaments WHERE id = ${id}::uuid`;
    await client`DELETE FROM players WHERE id IN (${PLAYER_ID}::uuid, ${OTHER_PLAYER_ID}::uuid)`;
    await client.end();
  });

  it("filters status, participation, Moscow boundaries and other players while preserving stored rating points", async () => {
    const stats = await getAnnualStatistics(PLAYER_ID, new Date("2026-12-20T12:00:00.000Z"));
    expect(stats.tournaments).toBe(2);
    expect(stats.wins).toBe(0);
    expect(stats.ratingPoints).toBe(26);
    expect(stats.bestResults.map((item) => item.place)).toEqual([2, 3]);
    expect(stats.player).toMatchObject({ id: PLAYER_ID, displayName: "Wrapped synthetic" });
  });
});
