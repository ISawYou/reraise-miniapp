import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL, { max: 1 });
try {
  await sql`INSERT INTO players (id, display_name, role) VALUES
    ('00000000-0000-4000-8000-000000000901', 'Synthetic E2E Admin', 'admin'),
    ('00000000-0000-4000-8000-000000000902', 'Synthetic E2E Player', 'player')
    ON CONFLICT (id) DO UPDATE SET display_name = EXCLUDED.display_name, role = EXCLUDED.role`;
} finally {
  await sql.end();
}
