import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { replayPkoEvents } from "@/lib/progressive-knockout-core";

const url = process.env.RERAISE_BOUNTY_RULES_TEST_DATABASE_URL;
if (url) {
  const parsed = new URL(url);
  if (!["localhost", "127.0.0.1"].includes(parsed.hostname) || !parsed.pathname.startsWith("/reraise_bounty_rules_test")) {
    throw new Error("Bounty scoring migration tests require the named disposable localhost database");
  }
}
const entries = JSON.parse(readFileSync("lib/db/migrations/meta/_journal.json", "utf8")).entries as Array<{idx:number;tag:string;when:number}>;
const targetMigrationTags = ["0049_bounty_rating_rules_v1", "0050_audited_bounty_rule_transition"];
const targetStartIndex = entries.findIndex(entry => entry.tag === targetMigrationTags[0]);
const historicalPrefix = targetStartIndex < 0 ? [] : entries.slice(0, targetStartIndex);
const tid = randomUUID(), pid = randomUUID(), actor = randomUUID();
let client: ReturnType<typeof postgres>;
let folder: string;

describe.runIf(!!url)("Bounty rating rules migration on disposable PostgreSQL", () => {
  beforeAll(async () => {
    process.env.DATABASE_URL ??= url;
    process.env.DATABASE_PROVIDER = "postgres";
    process.env.ENABLE_BOUNTY_RATING_REBALANCE_V1 = "true";
    client = postgres(url!, { max: 4, prepare: false, onnotice: () => {} });
    await client.unsafe("DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE;");
    if (targetStartIndex < 0) throw new Error(`Missing target migration ${targetMigrationTags[0]}`);
    if (entries.some((entry, index) => index > 0 && entry.idx <= entries[index - 1].idx)) throw new Error("Migration journal indexes must be strictly ordered");
    expect(entries.slice(targetStartIndex, targetStartIndex + targetMigrationTags.length).map(entry => entry.tag)).toEqual(targetMigrationTags);
    const firstTargetIndex = entries[targetStartIndex].idx;
    expect(entries.slice(targetStartIndex, targetStartIndex + targetMigrationTags.length).map(entry => entry.idx)).toEqual(targetMigrationTags.map((_, index) => firstTargetIndex + index));
    folder = mkdtempSync(path.join(tmpdir(), "reraise-bounty-rules-prefix-"));
    mkdirSync(path.join(folder, "meta"));
    writeFileSync(path.join(folder, "meta/_journal.json"), JSON.stringify({ ...JSON.parse(readFileSync("lib/db/migrations/meta/_journal.json", "utf8")), entries: historicalPrefix }));
    for (const entry of historicalPrefix) symlinkSync(path.resolve("lib/db/migrations", `${entry.tag}.sql`), path.join(folder, `${entry.tag}.sql`));
    await migrate(drizzle(client), { migrationsFolder: folder });
    await client`insert into players(id,display_name) values (${pid},'Historical sentinel'),(${actor},'Staff sentinel')`;
    await client`insert into tournaments(id,title,kind,status,start_at,max_players,tournament_type,rating_formula_version) values (${tid},'Historical Bounty','free','completed','2026-01-01',46,'progressive_knockout','v2')`;
    await client`insert into results(tournament_id,player_id,place,rating_points,knockouts) values (${tid},${pid},1,123,2)`;
    await client`insert into tournament_pko_events(tournament_id,sequence,event_id,event_data,actor_id) values (${tid},1,'old-entry',${JSON.stringify({kind:"entry",eventId:"old-entry",entryId:"historical-entry",playerId:pid})}::jsonb,${actor})`;
  }, 120_000);

  afterAll(async () => { await client?.end(); if (folder) rmSync(folder, { recursive: true, force: true }); });

  it("adds default-current version fields and guards frozen tournament/snapshot rules without rewriting historical facts", async () => {
    const beforeResults = await client`select place,rating_points,knockouts from results where tournament_id=${tid}`;
    const beforeEvent = await client`select event_data from tournament_pko_events where tournament_id=${tid}`;
    const prefix = await client`select hash,created_at::text from drizzle.__drizzle_migrations order by created_at,id`;
    await migrate(drizzle(client), { migrationsFolder: "lib/db/migrations" });
    const afterResults = await client`select place,rating_points,knockouts from results where tournament_id=${tid}`;
    const afterEvent = await client`select event_data from tournament_pko_events where tournament_id=${tid}`;
    expect(afterResults).toEqual(beforeResults);
    expect(afterEvent).toEqual(beforeEvent);
    expect(replayPkoEvents([afterEvent[0].event_data as never]).entries[0].bounty).toBe(6);
    expect(await client`select scoring_rules_version from tournaments where id=${tid}`).toEqual([{ scoring_rules_version: "current" }]);
    const chain = await client`select hash,created_at::text from drizzle.__drizzle_migrations order by created_at,id`;
    expect(chain.slice(0, prefix.length)).toEqual(prefix);
    const expectedHashes = entries.map(entry => createHash("sha256").update(readFileSync(`lib/db/migrations/${entry.tag}.sql`)).digest("hex"));
    expect(chain.map(migration => migration.hash)).toEqual(expectedHashes);
    for (const tag of targetMigrationTags) {
      const journalIndex = entries.findIndex(entry => entry.tag === tag);
      expect(chain[journalIndex]?.hash).toBe(expectedHashes[journalIndex]);
    }
    expect(await client`select to_regclass('public.tournament_late_registration') as table_name`).toMatchObject([{ table_name: "tournament_late_registration" }]);
    const tournament = randomUUID(), player = randomUUID();
    await client`insert into players(id,display_name) values (${player},'New version sentinel')`;
    await client`insert into tournaments(id,title,kind,status,start_at,max_players,tournament_type,rating_formula_version,scoring_rules_version) values (${tournament},'New bounty','free','open','2026-12-01',46,'bounty','v2','bounty_rebalance_v1')`;
    await client`insert into registrations(tournament_id,player_id,status) values (${tournament},${player},'registered')`;
    await expect(client`update tournaments set scoring_rules_version='current' where id=${tournament}`).rejects.toThrow(/audited pre-game|immutable/);
    await expect(client`insert into tournament_late_registration(tournament_id,arrived_players_count,initial_stacks_count,total_entries_count,rebuys_count,addons_count,tournament_type,rating_formula_version,scoring_rules_version,rating_places) values (${tournament},1,1,1,0,0,'bounty','v2','current','[]'::jsonb)`).rejects.toThrow(/must match/);
    await client`insert into tournament_late_registration(tournament_id,arrived_players_count,initial_stacks_count,total_entries_count,rebuys_count,addons_count,tournament_type,rating_formula_version,scoring_rules_version,rating_places) values (${tournament},1,1,1,0,0,'bounty','v2','bounty_rebalance_v1','[]'::jsonb)`;
    expect(await client`select scoring_rules_version from tournament_late_registration where tournament_id=${tournament}`).toEqual([{ scoring_rules_version: "bounty_rebalance_v1" }]);
  }, 120_000);

  it("atomically transitions a registered upcoming tournament and keeps its registrations", async () => {
    const tournament = randomUUID(), player = randomUUID();
    await client`insert into players(id,display_name) values (${player},'Transition registrant')`;
    await client`update players set role='admin' where id=${actor}`;
    await client`insert into tournaments(id,title,kind,status,start_at,max_players,tournament_type,rating_formula_version,scoring_rules_version) values (${tournament},'Upcoming Bounty','free','open','2099-12-11T19:00:00+03:00',46,'bounty','v2','current')`;
    const [created] = await client`insert into registrations(tournament_id,player_id,status) values (${tournament},${player},'registered') returning id`;
    const startAt = "2099-12-11T16:00:00.000Z";
    const { transitionUpcomingTournamentScoringRules } = await import("@/features/tournament-scoring-rule-transition");
    // The feature switch governs defaults for newly created tournaments;
    // it must not rewrite/block an explicit transition of an already-created
    // tournament, and does not alter any tournament's persisted version.
    const enabled = process.env.ENABLE_BOUNTY_RATING_REBALANCE_V1;
    process.env.ENABLE_BOUNTY_RATING_REBALANCE_V1 = "false";
    const result = await (async () => {
      try {
        return await transitionUpcomingTournamentScoringRules({ tournamentId: tournament, actorId: actor, expectedVersion: "current", expectedStartAt: startAt, confirmation: "ПЕРЕВЕСТИ НА НОВЫЕ ПРАВИЛА" });
      } finally {
        if (enabled === undefined) delete process.env.ENABLE_BOUNTY_RATING_REBALANCE_V1;
        else process.env.ENABLE_BOUNTY_RATING_REBALANCE_V1 = enabled;
      }
    })();
    expect(result).toMatchObject({ id: tournament, scoringRulesVersion: "bounty_rebalance_v1", registrations: 1, transitioned: true });
    expect(await client`select id from registrations where tournament_id=${tournament}`).toEqual([{ id: created.id }]);
    expect(await client`select from_version,to_version,actor_id from tournament_scoring_rule_transitions where tournament_id=${tournament}`).toEqual([{ from_version: "current", to_version: "bounty_rebalance_v1", actor_id: actor }]);
    await expect(transitionUpcomingTournamentScoringRules({ tournamentId: tournament, actorId: actor, expectedVersion: "current", expectedStartAt: startAt, confirmation: "ПЕРЕВЕСТИ НА НОВЫЕ ПРАВИЛА" })).rejects.toThrow(/изменились|версия/i);
    await expect(client`update tournaments set scoring_rules_version='current' where id=${tournament}`).rejects.toThrow(/audited pre-game|immutable/i);
  }, 120_000);

  it("rejects frozen or started tournaments and rolls back any transition audit row", async () => {
    const { transitionUpcomingTournamentScoringRules } = await import("@/features/tournament-scoring-rule-transition");
    const started = randomUUID();
    await client`insert into tournaments(id,title,kind,status,start_at,max_players,tournament_type,rating_formula_version) values (${started},'Started Bounty','free','open','2020-01-01',46,'bounty','v2')`;
    await expect(transitionUpcomingTournamentScoringRules({ tournamentId: started, actorId: actor, expectedVersion: "current", expectedStartAt: "2020-01-01T00:00:00.000Z", confirmation: "ПЕРЕВЕСТИ НА НОВЫЕ ПРАВИЛА" })).rejects.toThrow(/предстоящий/);
    expect(await client`select count(*)::int as n from tournament_scoring_rule_transitions where tournament_id=${started}`).toEqual([{ n: 0 }]);

    const frozen = randomUUID();
    await client`insert into tournaments(id,title,kind,status,start_at,max_players,tournament_type,rating_formula_version) values (${frozen},'Frozen Bounty','free','open','2099-12-11T19:00:00+03:00',46,'bounty','v2')`;
    await client`insert into tournament_late_registration(tournament_id,arrived_players_count,initial_stacks_count,total_entries_count,rebuys_count,addons_count,tournament_type,rating_formula_version,rating_places) values (${frozen},1,1,1,0,0,'bounty','v2','[]'::jsonb)`;
    await expect(transitionUpcomingTournamentScoringRules({ tournamentId: frozen, actorId: actor, expectedVersion: "current", expectedStartAt: "2099-12-11T16:00:00.000Z", confirmation: "ПЕРЕВЕСТИ НА НОВЫЕ ПРАВИЛА" })).rejects.toThrow(/игровые, рейтинговые/);
    expect(await client`select scoring_rules_version from tournaments where id=${frozen}`).toEqual([{ scoring_rules_version: "current" }]);
    expect(await client`select count(*)::int as n from tournament_scoring_rule_transitions where tournament_id=${frozen}`).toEqual([{ n: 0 }]);
  }, 120_000);

  it("serializes concurrent transition attempts to one version change and one audit", async () => {
    const tournament = randomUUID();
    await client`insert into tournaments(id,title,kind,status,start_at,max_players,tournament_type,rating_formula_version) values (${tournament},'Concurrent Bounty','free','open','2099-12-11T19:00:00+03:00',46,'boss_bounty','v2')`;
    const { transitionUpcomingTournamentScoringRules } = await import("@/features/tournament-scoring-rule-transition");
    const input = { tournamentId: tournament, actorId: actor, expectedVersion: "current" as const, expectedStartAt: "2099-12-11T16:00:00.000Z", confirmation: "ПЕРЕВЕСТИ НА НОВЫЕ ПРАВИЛА" };
    const results = await Promise.allSettled([transitionUpcomingTournamentScoringRules(input), transitionUpcomingTournamentScoringRules(input)]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(await client`select scoring_rules_version from tournaments where id=${tournament}`).toEqual([{ scoring_rules_version: "bounty_rebalance_v1" }]);
    expect(await client`select count(*)::int as n from tournament_scoring_rule_transitions where tournament_id=${tournament}`).toEqual([{ n: 1 }]);
  }, 120_000);
});
