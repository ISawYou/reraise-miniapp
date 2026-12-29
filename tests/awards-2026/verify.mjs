#!/usr/bin/env node
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = process.cwd();
const sqlFile = path.join(root, "scripts/awards-2026-readonly.sql");
const fixtureFile = path.join(root, "tests/awards-2026/fixture.sql");
const reportFile = path.join(os.tmpdir(), `awards-2026-${process.pid}.json`);
const psqlArgs = [
  "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1",
  "-v", "year_start=2026-01-01T00:00:00+03:00",
  "-v", "year_end=2027-01-01T00:00:00+03:00",
];

function psql(args, input) {
  const result = spawnSync(process.env.PSQL ?? "psql", [...psqlArgs, ...args], {
    cwd: root,
    encoding: "utf8",
    input,
    env: process.env,
    timeout: 30_000,
  });
  return result;
}

try {
  const fixture = psql(["-f", fixtureFile]);
  assert.equal(fixture.status, 0, `Disposable fixture failed: ${fixture.stderr}`);

  const before = psql(["-c", "SELECT count(*) FROM public.players"]);
  assert.equal(before.status, 0, before.stderr);
  assert.equal(before.stdout.trim(), "5");

  const query = psql(["-f", sqlFile]);
  assert.equal(query.status, 0, `Read-only report query failed: ${query.stderr}`);
  const document = JSON.parse(query.stdout.trim());
  fs.writeFileSync(reportFile, query.stdout.trim() + "\n", { mode: 0o600 });

  assert.equal(document.period.timezone, "Europe/Moscow");
  assert.equal(document.club.completed_tournaments, 3);
  assert.equal(document.club.completed_without_results, 0);
  assert.equal(document.club.account_rows_total, 5);
  assert.equal(document.club.account_rows_created_2026, 2);
  assert.equal(document.club.canonical_accounts, 4);
  assert.equal(document.club.unique_players, 3);
  assert.equal(document.club.factual_participations, 8);
  assert.equal(document.club.recorded_total_entries, 8);
  assert.equal(document.club.recorded_reentries, 1);
  assert.equal(document.club.recorded_addons, 1);
  assert.equal(document.club.unique_winners, 2);
  assert.equal(document.club.standard_recorded_ko_credits, 4);
  assert.equal(document.club.boss_recorded_ko_credits, 1);
  assert.equal(document.club.pko_nonvoid_ko_events, 2);
  assert.equal(document.club.confirmed_ko_events, 7);
  assert.equal(document.club.average_attendance, 2.67);
  assert.equal(document.dataQuality.duplicate_canonical_player_tournaments, 1);
  assert.equal(document.dataQuality.arrived_false_result_rows, 1);
  assert.equal(document.dataQuality.legacy_participation_fallback_rows, 1);
  assert.equal(document.dataQuality.completed_pko_without_active_finish, 0);
  assert.equal(document.dataQuality.pko_unresolved_recipient_rows, 0);
  assert.equal(document.nominations.finalTables.available, false);
  assert.equal(document.monthly.length, 12);
  assert.deepEqual(document.monthly.filter((x) => x.participations > 0).map((x) => [x.month, x.participations]), [
    ["2026-01", 3], ["2026-06", 2], ["2026-12", 3],
  ]);
  assert.equal(document.monthly.find((x) => x.month === "2026-07").tournaments, 0);
  assert.equal(document.activeTop30.length, 3);
  const mergedAlice = document.activeTop30.find((x) => x.nickname === "Alice");
  assert.equal(mergedAlice.played, 3);
  assert.equal(mergedAlice.wins, null, "duplicate canonical results withhold wins but do not hide active player");
  assert.equal(document.dealers.find((x) => x.nickname === "Club Admin").shifts2026, 1);
  assert.equal(document.dealers.find((x) => x.nickname === "Club Admin").linkedTournaments2026, 1);
  assert.equal(document.dealers.find((x) => x.nickname === "Alice").shifts2026, 1, "merged dealer account history resolves to the canonical player");
  assert.equal(JSON.stringify(document).includes("00000000-0000-4000-8000-00000000000"), false);
  assert.equal(JSON.stringify(document).includes("email"), false);
  assert.equal(JSON.stringify(document).includes("telegram"), false);

  const after = psql(["-c", "SELECT count(*) FROM public.players"]);
  assert.equal(after.status, 0, after.stderr);
  assert.equal(after.stdout.trim(), before.stdout.trim(), "report must not change fixture rows");

  const extended = psql(["-f", path.join(root, "tests/awards-2026/extended-fixture.sql")]);
  assert.equal(extended.status, 0, `Extended fixture failed: ${extended.stderr}`);
  const extendedQuery = psql(["-f", sqlFile]);
  assert.equal(extendedQuery.status, 0, `Extended read-only report query failed: ${extendedQuery.stderr}`);
  const extendedDocument = JSON.parse(extendedQuery.stdout.trim());
  assert.equal(extendedDocument.efficiency.eligiblePlayerCount, 6);
  assert.equal(extendedDocument.efficiency.winRateTop15.length, 6);
  const winTop = extendedDocument.efficiency.winRateTop15;
  assert.equal(winTop[0].nickname, "Gafar0112");
  assert.equal(winTop[0].played, 22);
  assert.equal(winTop[0].wins, 11);
  assert.equal(winTop[0].podiums, 19);
  assert.equal(winTop[0].win_rate, 50);
  assert.equal(winTop[0].podium_rate, 86.36);
  const podiumTop = extendedDocument.efficiency.podiumRateTop15;
  assert.equal(podiumTop[0].nickname, "Gafar0112");
  assert.equal(podiumTop[0].podium_rate, podiumTop[1].podium_rate, "podium ties use deterministic secondary ordering");
  const named = Object.fromEntries(extendedDocument.namedPlayerWins.map((x) => [x.requestedNickname, x]));
  assert.equal(named.Gafar0112.available, true);
  assert.equal(named.Gafar0112.winningFormats.reduce((sum, x) => sum + x.wins, 0), 11);
  assert.ok(named.Gafar0112.winningFormats.some((x) => x.format === "qualification_final"));
  assert.equal(named.LLlAU6A.winningFormats.reduce((sum, x) => sum + x.wins, 0), 6);
  assert.equal(named["The Black Pearl"].winningFormats.reduce((sum, x) => sum + x.wins, 0), 2);
  assert.equal(extendedDocument.specialEvents.qualificationFinals.length, 1);
  assert.equal(extendedDocument.specialEvents.qualificationFinals[0].results.length, 6);
  assert.equal(extendedDocument.specialEvents.mainEvents.length, 1);
  assert.equal(extendedDocument.specialEvents.mainEvents[0].title, "RERAISE Main Event");
  assert.equal(extendedDocument.specialEvents.mainEvents[0].results.length, 6);
  fs.writeFileSync(reportFile, extendedQuery.stdout.trim() + "\n", { mode: 0o600 });
  const extendedMarkdown = spawnSync(process.execPath, ["scripts/awards-2026-format.mjs", reportFile], {
    cwd: root, encoding: "utf8", timeout: 10_000,
  });
  assert.equal(extendedMarkdown.status, 0, extendedMarkdown.stderr);
  assert.match(extendedMarkdown.stdout, /TOP-15 по проценту побед/);
  assert.match(extendedMarkdown.stdout, /TOP-15 по проценту TOP-3/);
  assert.match(extendedMarkdown.stdout, /Gafar0112/);
  assert.match(extendedMarkdown.stdout, /RERAISE Main Event/);

  const mutation = psql(["-c", "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; UPDATE public.players SET display_name=display_name; ROLLBACK;"]);
  assert.notEqual(mutation.status, 0, "read-only transaction unexpectedly accepted an UPDATE");
  assert.match(mutation.stderr, /read-only transaction/i);

  const sql = fs.readFileSync(sqlFile, "utf8");
  assert.match(sql, /^BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;/);
  assert.match(sql, /SET LOCAL statement_timeout\s*=\s*'10s'/);
  assert.match(sql, /ROLLBACK;\s*$/);
  assert.doesNotMatch(sql, /^\s*(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|DROP)\b/im);

  const workflow = fs.readFileSync(path.join(root, ".github/workflows/awards-2026-readonly.yml"), "utf8");
  assert.match(workflow, /workflow_dispatch:\s*\{\}/);
  assert.doesNotMatch(workflow, /^\s{2}(push|pull_request|schedule):/m);
  assert.match(workflow, /contents:\s*read/);
  assert.match(workflow, /github\.ref == 'refs\/heads\/main'/);
  assert.match(workflow, /group:\s*production-deploy/);
  assert.match(workflow, /StrictHostKeyChecking=yes/);
  assert.match(workflow, /flock -n -x \/var\/lock\/poker-production\.lock/);
  assert.doesNotMatch(workflow, /workflow_dispatch:\s*\n\s+inputs:/);

  const deploy = fs.readFileSync(path.join(root, ".github/workflows/deploy.yml"), "utf8");
  for (const file of [
    ".github/workflows/awards-2026-readonly.yml",
    ".github/workflows/awards-2026-verification.yml",
    "scripts/awards-2026-readonly.sql",
    "scripts/awards-2026-format.mjs",
    "tests/awards-2026/**",
  ]) assert.ok(deploy.includes(`'${file}'`), `Deploy path-ignore missing ${file}`);

  const formatter = spawnSync(process.execPath, ["scripts/awards-2026-format.mjs", reportFile], {
    cwd: root, encoding: "utf8", timeout: 10_000,
  });
  assert.equal(formatter.status, 0, formatter.stderr);
  assert.match(formatter.stdout, /Король финальных столов/);
  assert.match(formatter.stdout, /не показаны|спорные строки/);

  console.log("Awards 2026 disposable PostgreSQL + workflow safety + added statistics checks: PASS");
} finally {
  fs.rmSync(reportFile, { force: true });
}
