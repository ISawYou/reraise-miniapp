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
const current = entries.filter(entry => entry.tag !== "0049_bounty_rating_rules_v1");
const tid = randomUUID(), pid = randomUUID(), actor = randomUUID();
let client: ReturnType<typeof postgres>;
let folder: string;

describe.runIf(!!url)("Bounty rating rules migration on disposable PostgreSQL", () => {
  beforeAll(async () => {
    client = postgres(url!, { max: 4, prepare: false, onnotice: () => {} });
    await client.unsafe("DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE;");
    folder = mkdtempSync(path.join(tmpdir(), "reraise-bounty-rules-prefix-"));
    mkdirSync(path.join(folder, "meta"));
    writeFileSync(path.join(folder, "meta/_journal.json"), JSON.stringify({ ...JSON.parse(readFileSync("lib/db/migrations/meta/_journal.json", "utf8")), entries: current }));
    for (const entry of current) symlinkSync(path.resolve("lib/db/migrations", `${entry.tag}.sql`), path.join(folder, `${entry.tag}.sql`));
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
    expect(chain.at(-1)?.hash).toBe(createHash("sha256").update(readFileSync("lib/db/migrations/0049_bounty_rating_rules_v1.sql")).digest("hex"));
    expect(await client`select to_regclass('public.tournament_late_registration') as table_name`).toMatchObject([{ table_name: "tournament_late_registration" }]);
    const tournament = randomUUID(), player = randomUUID();
    await client`insert into players(id,display_name) values (${player},'New version sentinel')`;
    await client`insert into tournaments(id,title,kind,status,start_at,max_players,tournament_type,rating_formula_version,scoring_rules_version) values (${tournament},'New bounty','free','open','2026-12-01',46,'bounty','v2','bounty_rebalance_v1')`;
    await client`insert into registrations(tournament_id,player_id,status) values (${tournament},${player},'registered')`;
    await expect(client`update tournaments set scoring_rules_version='current' where id=${tournament}`).rejects.toThrow(/immutable/);
    await expect(client`insert into tournament_late_registration(tournament_id,arrived_players_count,initial_stacks_count,total_entries_count,rebuys_count,addons_count,tournament_type,rating_formula_version,scoring_rules_version,rating_places) values (${tournament},1,1,1,0,0,'bounty','v2','current','[]'::jsonb)`).rejects.toThrow(/must match/);
    await client`insert into tournament_late_registration(tournament_id,arrived_players_count,initial_stacks_count,total_entries_count,rebuys_count,addons_count,tournament_type,rating_formula_version,scoring_rules_version,rating_places) values (${tournament},1,1,1,0,0,'bounty','v2','bounty_rebalance_v1','[]'::jsonb)`;
    expect(await client`select scoring_rules_version from tournament_late_registration where tournament_id=${tournament}`).toEqual([{ scoring_rules_version: "bounty_rebalance_v1" }]);
  }, 120_000);
});
