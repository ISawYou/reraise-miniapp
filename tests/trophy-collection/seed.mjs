import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL, { max: 1 });
const ownerId = "00000000-0000-4000-8000-000000000721";
const visitorId = "00000000-0000-4000-8000-000000000722";

try {
  await sql`INSERT INTO players (id, display_name, role, username)
    VALUES (${ownerId}, 'Synthetic Trophy Owner', 'player', 'synthetic_owner'),
           (${visitorId}, 'Synthetic Trophy Visitor', 'player', 'synthetic_visitor')
    ON CONFLICT (id) DO UPDATE SET display_name = EXCLUDED.display_name, role = EXCLUDED.role, username = EXCLUDED.username`;

  const fixtures = [
    { title: "Synthetic Classic Night", type: "classic", date: "2026-12-10T16:00:00Z" },
    { title: "Synthetic Bounty Event", type: "bounty", date: "2025-08-21T16:00:00Z" },
    { title: "Synthetic Historic Classic", type: "classic", date: "2022-05-14T16:00:00Z" },
  ];
  for (const [index, fixture] of fixtures.entries()) {
    const tournamentId = `00000000-0000-4000-8000-00000000073${index}`;
    await sql`INSERT INTO tournaments (id, title, start_at, max_players, kind, status, tournament_type, is_final)
      VALUES (${tournamentId}, ${fixture.title}, ${fixture.date}, 80, 'free', 'completed', ${fixture.type}, false)
      ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, start_at = EXCLUDED.start_at, status = EXCLUDED.status, tournament_type = EXCLUDED.tournament_type`;
    await sql`INSERT INTO results (tournament_id, player_id, season_id, place, reentries, knockouts, rating_points)
      VALUES (${tournamentId}, ${ownerId}, null, 1, 0, 0, 10)
      ON CONFLICT (tournament_id, player_id) DO UPDATE SET place = 1, rating_points = 10`;
  }
  await sql`INSERT INTO tournaments (id, title, start_at, max_players, kind, status, tournament_type, is_final)
    VALUES ('00000000-0000-4000-8000-000000000733', 'Synthetic Visitor Phoenix', '2026-03-15T16:00:00Z', 80, 'free', 'completed', 'phoenix', false)
    ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, start_at = EXCLUDED.start_at, status = EXCLUDED.status, tournament_type = EXCLUDED.tournament_type`;
  await sql`INSERT INTO results (tournament_id, player_id, season_id, place, reentries, knockouts, rating_points)
    VALUES ('00000000-0000-4000-8000-000000000733', ${visitorId}, null, 1, 0, 0, 10)
    ON CONFLICT (tournament_id, player_id) DO UPDATE SET place = 1, rating_points = 10`;
} finally {
  await sql.end();
}
