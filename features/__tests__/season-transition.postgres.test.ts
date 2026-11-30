import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { seasons, tournaments } from "@/lib/db/schema";
import { PostgresSeasonRepository } from "@/lib/repositories/season/PostgresSeasonRepository";

const enabled = process.env.RERAISE_SEASON_TRANSITION_POSTGRES === "true";
const postgresSuite = enabled ? describe : describe.skip;
const createdSeasonIds: string[] = [];
const createdTournamentIds: string[] = [];

type Fixture = {
  fallId: string;
  decemberId: string;
  completedId: string;
  input: {
    currentSeasonId: string;
    currentEndDate: string;
    next: { title: string; start_date: string; end_date: string };
  };
};

async function fixture(): Promise<Fixture> {
  const fallId = randomUUID();
  const decemberId = randomUUID();
  const completedId = randomUUID();
  const winterTitle = `WINTER TEST ${fallId}`;
  createdSeasonIds.push(fallId);
  createdTournamentIds.push(decemberId, completedId);
  await db.insert(seasons).values({
    id: fallId,
    title: `Fall TEST ${fallId}`,
    startDate: "2026-09-01",
    endDate: null,
    isActive: true,
  });
  await db.insert(tournaments).values([
    {
      id: decemberId,
      title: `December TEST ${decemberId}`,
      startAt: new Date("2026-12-15T16:00:00.000Z"),
      maxPlayers: 46,
      status: "open",
      seasonId: null,
    },
    {
      id: completedId,
      title: `Completed TEST ${completedId}`,
      startAt: new Date("2026-10-15T16:00:00.000Z"),
      maxPlayers: 46,
      status: "completed",
      seasonId: fallId,
    },
  ]);
  return {
    fallId,
    decemberId,
    completedId,
    input: {
      currentSeasonId: fallId,
      currentEndDate: "2026-11-30",
      next: { title: winterTitle, start_date: "2026-12-01", end_date: "2027-02-28" },
    },
  };
}

async function cleanup() {
  if (createdTournamentIds.length) {
    await db.delete(tournaments).where(inArray(tournaments.id, createdTournamentIds.splice(0)));
  }
  if (createdSeasonIds.length) {
    await db.delete(seasons).where(inArray(seasons.id, createdSeasonIds.splice(0)));
  }
}

postgresSuite("PostgresSeasonRepository.createNextSeason", () => {
  beforeAll(async () => {
    await db.execute(sql`select 1`);
  });
  afterEach(cleanup);
  afterAll(cleanup);

  it("transitions Fall atomically and preserves completed assignment", async () => {
    const f = await fixture();
    const result = await new PostgresSeasonRepository().createNextSeason(f.input);
    createdSeasonIds.push(result.season.id);
    const rows = await db.select().from(seasons).where(inArray(seasons.id, [f.fallId, result.season.id]));
    const [december] = await db.select().from(tournaments).where(eq(tournaments.id, f.decemberId));
    const [completed] = await db.select().from(tournaments).where(eq(tournaments.id, f.completedId));

    expect(rows.find((row) => row.id === f.fallId)).toMatchObject({ endDate: "2026-11-30", isActive: true });
    expect(rows.find((row) => row.id === result.season.id)).toMatchObject({ startDate: "2026-12-01", isActive: false });
    expect(december?.seasonId).toBe(result.season.id);
    expect(completed?.seasonId).toBe(f.fallId);
  });

  it("rolls back all writes after an injected post-write failure", async () => {
    const f = await fixture();
    const repository = new PostgresSeasonRepository(() => { throw new Error("injected after season write"); });
    await expect(repository.createNextSeason(f.input)).rejects.toThrow("injected after season write");
    const [fall] = await db.select().from(seasons).where(eq(seasons.id, f.fallId));
    const [december] = await db.select().from(tournaments).where(eq(tournaments.id, f.decemberId));
    const winterRows = await db.select().from(seasons).where(eq(seasons.title, f.input.next.title));
    expect(fall?.endDate).toBeNull();
    expect(december?.seasonId).toBeNull();
    expect(winterRows).toHaveLength(0);
  });

  it("is idempotent on repeat and concurrent apply", async () => {
    const f = await fixture();
    const repository = new PostgresSeasonRepository();
    const results = await Promise.all([
      repository.createNextSeason(f.input),
      repository.createNextSeason(f.input),
    ]);
    createdSeasonIds.push(results[0].season.id);
    const matching = await db.select().from(seasons).where(and(
      eq(seasons.title, f.input.next.title),
      eq(seasons.startDate, f.input.next.start_date),
    ));
    const repeated = await repository.createNextSeason(f.input);
    expect(results[0].season.id).toBe(results[1].season.id);
    expect(repeated.season.id).toBe(results[0].season.id);
    expect(matching).toHaveLength(1);
  });
});
