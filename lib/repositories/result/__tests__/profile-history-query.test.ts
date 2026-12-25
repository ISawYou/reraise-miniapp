import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/db", async () => {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  return { db: drizzle(async (sql, params) => { m.query(sql, params); return { rows: [] }; }) };
});
const { PostgresResultRepository } = await import("../PostgresResultRepository");
const repo = new PostgresResultRepository();
beforeEach(() => vi.clearAllMocks());

it("applies completed status, stable tournament ordering and database-side limit/offset", async () => {
  await repo.findHistoryWithTournamentByPlayerId("player", { limit: 21, offset: 60 });
  const [sql, params] = m.query.mock.calls[0];
  expect(sql).toContain('"tournaments"."status" =');
  expect(sql).toContain('order by "tournaments"."start_at" desc, "tournaments"."id" desc');
  expect(sql).toContain('limit');
  expect(sql).toContain('offset');
  expect(params).toEqual(["player", "completed", 21, 60]);
});

it("preserves legacy unpaged callers without a completed-status filter", async () => {
  await repo.findHistoryWithTournamentByPlayerId("player");
  const [sql, params] = m.query.mock.calls[0];
  expect(sql).toContain('order by "results"."created_at" desc');
  expect(sql).not.toContain('limit');
  expect(params).toEqual(["player"]);
});

it("aggregates the original all-time knockout facts without loading historical rows", async () => {
  await repo.sumHistoryKnockoutsByPlayerId("player");
  const [sql, params] = m.query.mock.calls[0];
  expect(sql).toContain('sum("results"."knockouts")');
  expect(sql).not.toContain('"tournaments"."status" =');
  expect(params).toEqual(["player"]);
});

it("calculates performance summary from completed frozen results inside the requested season", async () => {
  await repo.getPlayerPerformanceSummary("player", "season-1");
  const [query, params] = m.query.mock.calls[0];
  expect(query).toContain("t.status = 'completed'");
  expect(query).toContain("r.season_id =");
  expect(query).toContain("avg(place)");
  expect(query).toContain("place = 1");
  expect(query).toContain("place <= 10");
  expect(query).toContain("order by start_at asc, tournament_id asc");
  expect(params).toEqual(["player", "season-1"]);
});

it("returns a bounded newest-first performance history with frozen points and confirmed field size", async () => {
  await repo.findPlayerPerformanceResults("player", 7, "season-1");
  const [query, params] = m.query.mock.calls[0];
  expect(query).toContain("r.rating_points");
  expect(query).toContain("participants.arrived = true");
  expect(query).toContain("t.status = 'completed'");
  expect(query).toContain("r.season_id =");
  expect(query).toContain("order by t.start_at desc, t.id desc");
  expect(query).toContain("limit");
  expect(params).toEqual(["player", "season-1", 7]);
});

it("selects only completed first-place results for trophy history and orders newest first", async () => {
  await repo.findCompletedTournamentVictoriesByPlayerId("player");
  const [sql, params] = m.query.mock.calls[0];
  expect(sql).toContain('"results"."place" =');
  expect(sql).toContain('"tournaments"."status" =');
  expect(sql).toContain('order by "tournaments"."start_at" desc, "tournaments"."id" desc');
  expect(params).toEqual(["player", 1, "completed"]);
});

it("groups the trophy summary counts in PostgreSQL without loading event histories", async () => {
  await repo.countCompletedTournamentVictoriesByPlayerId("player");
  const [sql, params] = m.query.mock.calls[0];
  expect(sql).toContain("count(*)::int");
  expect(sql).toContain('group by "tournaments"."tournament_type"');
  expect(sql).toContain('"results"."place" =');
  expect(sql).toContain('"tournaments"."status" =');
  expect(params).toEqual(["player", 1, "completed"]);
});

it("aggregates format holders by canonical player without transferring result histories", async () => {
  await repo.listCanonicalTournamentTrophyCounts("classic");
  const [sql, params] = m.query.mock.calls[0];
  expect(sql).toContain('count("results"."id")::int');
  expect(sql).toContain('"tournaments"."tournament_type" =');
  expect(sql).toContain('"tournaments"."status" =');
  expect(sql).toContain('"results"."place" =');
  expect(sql).toContain('"players"."merged_into_player_id" IS NULL');
  expect(sql).toContain('group by "players"."id", "players"."display_name"');
  expect(sql).toContain('order by count("results"."id") DESC');
  expect(sql).not.toContain('"tournaments"."title"');
  expect(sql).not.toContain('"tournaments"."start_at"');
  expect(params).toEqual([1, "completed", "classic"]);
});

it("filters the selected tournament format before loading individual victories", async () => {
  await repo.findCompletedTournamentVictoriesByPlayerId("player", "bounty");
  const [sql, params] = m.query.mock.calls[0];
  expect(sql).toContain('"tournaments"."tournament_type" =');
  expect(params).toEqual(["player", 1, "completed", "bounty"]);
});
