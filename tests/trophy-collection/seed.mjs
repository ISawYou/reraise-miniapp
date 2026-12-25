import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL, { max: 1 });
const ownerId = "00000000-0000-4000-8000-000000000721";
const visitorId = "00000000-0000-4000-8000-000000000722";
const bountyTieId = "00000000-0000-4000-8000-000000000723";
const bountyLeaderId = "00000000-0000-4000-8000-000000000724";
const mergedAliasId = "00000000-0000-4000-8000-000000000725";
const performanceId = "00000000-0000-4000-8000-000000000726";
const currentSeasonId = "00000000-0000-4000-8000-000000000727";
const archiveSeasonId = "00000000-0000-4000-8000-000000000728";

try {
  for (const suffix of [...[730, 731, 732, 733, 734, 740, 741, 742, 743, 744], ...Array.from({ length: 100 }, (_, index) => 800 + index)]) {
    const tournamentId = `00000000-0000-4000-8000-${String(suffix).padStart(12, "0")}`;
    await sql`DELETE FROM results WHERE tournament_id = ${tournamentId}`;
    await sql`DELETE FROM tournaments WHERE id = ${tournamentId}`;
  }
  await sql`INSERT INTO players (id, display_name, role, username)
    VALUES (${ownerId}, 'Synthetic Trophy Owner', 'player', 'synthetic_owner'),
           (${visitorId}, 'Synthetic Trophy Visitor', 'player', 'synthetic_visitor'),
           (${bountyTieId}, 'Synthetic Bounty Co-Winner', 'player', 'synthetic_bounty_tie'),
           (${bountyLeaderId}, 'Synthetic Bounty Leader', 'player', 'synthetic_bounty_leader'),
           (${mergedAliasId}, 'Synthetic Merged Alias', 'player', 'synthetic_merged_alias'),
           (${performanceId}, 'Synthetic Long Nickname Performance Player', 'player', 'synthetic_performance_player')
    ON CONFLICT (id) DO UPDATE SET display_name = EXCLUDED.display_name, role = EXCLUDED.role, username = EXCLUDED.username`;
  await sql`UPDATE players SET accepted_terms_at = now(), accepted_terms_version = 'v1', profile_completed_at = now() WHERE id IN (${ownerId}, ${visitorId}, ${bountyTieId}, ${bountyLeaderId}, ${mergedAliasId}, ${performanceId})`;
  await sql`UPDATE players SET merged_into_player_id = ${ownerId} WHERE id = ${mergedAliasId}`;

  await sql`UPDATE seasons SET is_active = false WHERE is_active = true AND id <> ${currentSeasonId}`;
  await sql`INSERT INTO seasons (id, title, start_date, end_date, is_active)
    VALUES (${currentSeasonId}, 'Synthetic Current Season', '2026-01-01', null, true)
    ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, start_date = EXCLUDED.start_date, end_date = EXCLUDED.end_date, is_active = true`;
  await sql`INSERT INTO seasons (id, title, start_date, end_date, is_active)
    VALUES (${archiveSeasonId}, 'Synthetic Archived Season', '2025-01-01', '2025-12-31', false)
    ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, start_date = EXCLUDED.start_date, end_date = EXCLUDED.end_date, is_active = false`;

  const fixtures = [
    { suffix: 730, title: "Synthetic Classic Night", type: "classic", date: "2026-12-10T16:00:00Z" },
    { suffix: 731, title: "Synthetic Bounty Event", type: "bounty", date: "2025-08-21T16:00:00Z" },
    { suffix: 732, title: "Synthetic Historic Classic", type: "classic", date: "2022-05-14T16:00:00Z" },
    { suffix: 734, title: "Synthetic Main Event", type: "boost_rating", date: "2026-11-18T16:00:00Z" },
  ];
  for (const fixture of fixtures) {
    const tournamentId = `00000000-0000-4000-8000-${String(fixture.suffix).padStart(12, "0")}`;
    await sql`INSERT INTO tournaments (id, title, start_at, max_players, kind, status, tournament_type, is_final)
      VALUES (${tournamentId}, ${fixture.title}, ${fixture.date}, 80, 'free', 'completed', ${fixture.type}, false)
      ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, start_at = EXCLUDED.start_at, status = EXCLUDED.status, tournament_type = EXCLUDED.tournament_type`;
    await sql`INSERT INTO results (tournament_id, player_id, season_id, place, reentries, knockouts, rating_points)
      VALUES (${tournamentId}, ${ownerId}, ${currentSeasonId}, 1, 0, 0, 10)
      ON CONFLICT (tournament_id, player_id) DO UPDATE SET season_id = EXCLUDED.season_id, place = 1, rating_points = 10`;
  }
  await sql`INSERT INTO tournaments (id, title, start_at, max_players, kind, status, tournament_type, is_final)
    VALUES ('00000000-0000-4000-8000-000000000733', 'Synthetic Visitor Phoenix', '2026-03-15T16:00:00Z', 80, 'free', 'completed', 'phoenix', false)
    ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, start_at = EXCLUDED.start_at, status = EXCLUDED.status, tournament_type = EXCLUDED.tournament_type`;
  await sql`INSERT INTO results (tournament_id, player_id, season_id, place, reentries, knockouts, rating_points)
    VALUES ('00000000-0000-4000-8000-000000000733', ${visitorId}, ${currentSeasonId}, 1, 0, 0, 10)
    ON CONFLICT (tournament_id, player_id) DO UPDATE SET season_id = EXCLUDED.season_id, place = 1, rating_points = 10`;

  const bountyCounts = [
    { playerId: bountyTieId, count: 1, offset: 0 },
    { playerId: bountyLeaderId, count: 3, offset: 1 },
    { playerId: mergedAliasId, count: 1, offset: 4 },
  ];
  for (const { playerId, count, offset } of bountyCounts) {
    for (let index = 0; index < count; index += 1) {
      const suffix = 740 + offset + index;
      const tournamentId = `00000000-0000-4000-8000-${String(suffix).padStart(12, "0")}`;
      await sql`INSERT INTO tournaments (id, title, start_at, max_players, kind, status, tournament_type, is_final)
        VALUES (${tournamentId}, ${`Synthetic Bounty Rank ${suffix}`}, ${`2026-08-${String(index + 1).padStart(2, "0")}T16:00:00Z`}, 80, 'free', 'completed', 'bounty', false)
        ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, start_at = EXCLUDED.start_at, status = EXCLUDED.status, tournament_type = EXCLUDED.tournament_type`;
      await sql`INSERT INTO results (tournament_id, player_id, season_id, place, reentries, knockouts, rating_points)
        VALUES (${tournamentId}, ${playerId}, ${currentSeasonId}, 1, 0, 0, 10)
        ON CONFLICT (tournament_id, player_id) DO UPDATE SET season_id = EXCLUDED.season_id, place = 1, rating_points = 10`;
    }
  }

  for (let index = 0; index < 100; index += 1) {
    const suffix = 800 + index;
    const tournamentId = `00000000-0000-4000-8000-${String(suffix).padStart(12, "0")}`;
    const archived = index >= 50;
    const startAt = archived
      ? new Date(Date.UTC(2025, 0, index - 49, 16)).toISOString()
      : new Date(Date.UTC(2026, 0, index + 1, 16)).toISOString();
    const title = index === 99
      ? "Synthetic Performance Tournament 100 — Long Tournament Name for Wrap Check"
      : `Synthetic Performance Tournament ${index + 1}`;
    await sql`INSERT INTO tournaments (id, title, start_at, max_players, kind, status, tournament_type, is_final)
      VALUES (${tournamentId}, ${title}, ${startAt}, 80, 'free', 'completed', 'classic', false)
      ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, start_at = EXCLUDED.start_at, status = EXCLUDED.status`;
    await sql`INSERT INTO results (tournament_id, player_id, season_id, place, reentries, knockouts, rating_points)
      VALUES (${tournamentId}, ${performanceId}, ${archived ? archiveSeasonId : currentSeasonId}, ${(index % 12) + 1}, 0, 0, ${index === 0 ? 5 : 0})
      ON CONFLICT (tournament_id, player_id) DO UPDATE SET season_id = EXCLUDED.season_id, place = EXCLUDED.place, rating_points = EXCLUDED.rating_points`;
  }
} finally {
  await sql.end();
}
