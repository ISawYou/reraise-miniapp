import postgres from "postgres";

const databaseUrl = process.env.DATABASE_URL;
if (process.env.FLOOR_SHADOW_DISPOSABLE_DATABASE !== "true" || process.env.CI !== "true" || !databaseUrl) {
  throw new Error("E2E seed refused: CI and FLOOR_SHADOW_DISPOSABLE_DATABASE=true are required");
}
const target = new URL(databaseUrl);
if (!["localhost", "127.0.0.1", "postgres"].includes(target.hostname) || target.pathname !== "/reraise" || target.username !== "reraise") {
  throw new Error("E2E seed refused: target must be the disposable local reraise database");
}

const sql = postgres(databaseUrl, { max: 1 });
try {
  await sql`INSERT INTO players (id, display_name, role) VALUES
    ('00000000-0000-4000-8000-000000000901', 'Synthetic E2E Admin', 'admin'),
    ('00000000-0000-4000-8000-000000000902', 'Synthetic E2E Player', 'player'),
    ('00000000-0000-4000-8000-000000000903', 'Synthetic E2E Operator', 'operator'),
    ('00000000-0000-4000-8000-000000000904', 'Synthetic E2E Dealer', 'player')
    ON CONFLICT (id) DO UPDATE SET display_name = EXCLUDED.display_name, role = EXCLUDED.role`;
  await sql`INSERT INTO dealer_profiles (player_id, is_active) VALUES ('00000000-0000-4000-8000-000000000904', true) ON CONFLICT (player_id) DO UPDATE SET is_active = true`;
} finally {
  await sql.end();
}
