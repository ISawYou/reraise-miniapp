import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL, { max: 1 });
const adminId = "00000000-0000-4000-8000-000000000804";
const days = [23, 24, 25, 26, 27, 28, 29, 30].map((day) => ({
  day,
  published: day === 23 || day === 24 || day === 30,
  title: day === 23 ? "RERAISE WRAPPED 2026" : day === 24 ? "Синтетический подарок дня" : day === 30 ? "Памятный трофей RERAISE 2026" : "",
  description: day === 23 ? "Ваш год за игровыми столами — в персональном Wrapped." : day === 24 ? "Подарок только для локального browser preview." : "",
  imageUrl: "",
  contentType: day === 23 ? "wrapped" : day === 30 ? "memorial_trophy" : "message",
  targetUrl: day === 23 ? "/wrapped/2026" : "",
  itemCode: day === 30 ? "reraise-2026-memorial" : "",
  message: day === 24 ? "Synthetic preview gift" : "",
}));
try {
  await sql`UPDATE players SET role='admin' WHERE id=${adminId}`;
  await sql`INSERT INTO app_settings (key,value) VALUES ('reraise_advent_2026',${sql.json({ enabled: true, days })})
    ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value,updated_at=now()`;
  await sql`INSERT INTO advent_2026_claims (player_id,day,reward_snapshot,reward_granted,opened_at)
    VALUES (${adminId},23,${sql.json({ day: 23, title: "RERAISE WRAPPED 2026", description: "Ваш год за игровыми столами — в персональном Wrapped.", imageUrl: "", contentType: "wrapped", targetUrl: "/wrapped/2026", itemCode: "", message: "", granted: true })},true,'2026-12-23 12:00:00+03')
    ON CONFLICT (player_id,day) DO UPDATE SET reward_snapshot=EXCLUDED.reward_snapshot,reward_granted=true,opened_at=EXCLUDED.opened_at`;
  await sql`INSERT INTO advent_2026_claims (player_id,day,reward_snapshot,reward_granted,opened_at)
    VALUES (${adminId},30,${sql.json({ day: 30, title: "Памятный трофей RERAISE 2026", description: "Ваш год в клубе.", imageUrl: "", contentType: "memorial_trophy", targetUrl: "", itemCode: "reraise-2026-memorial", message: "", granted: true })},true,'2026-12-30 12:00:00+03')
    ON CONFLICT (player_id,day) DO UPDATE SET reward_snapshot=EXCLUDED.reward_snapshot,reward_granted=true,opened_at=EXCLUDED.opened_at`;
} finally {
  await sql.end();
}
