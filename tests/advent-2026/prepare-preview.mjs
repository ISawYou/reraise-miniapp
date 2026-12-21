import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL, { max: 1 });
const adminId = "00000000-0000-4000-8000-000000000804";
const gift = { id: "local_preview_tea", type: "free_tea", title: "Синтетический чай клуба", description: "Предъяви карточку сотруднику клуба. Только локальный preview.", imageUrl: "", active: true, weight: 1, maxIssues: 50, estimatedCost: 80, maxDiscount: null, validDays: 30, eventCode: "local-preview" };
const days = Array.from({ length: 9 }, (_, i) => {
  const day = i + 22;
  const wrapped = day === 22;
  const memorial = day === 30;
  return {
    day, published: wrapped || day === 24 || memorial,
    title: wrapped ? "RERAISE WRAPPED 2026" : memorial ? "Памятная награда RERAISE 2026" : day === 24 ? "Синтетический подарок дня" : "",
    description: wrapped ? "Ваш год за игровыми столами — в персональном Wrapped." : day === 24 ? gift.description : "Ваш год в клубе.",
    imageUrl: "", contentType: wrapped ? "wrapped" : memorial ? "memorial_trophy" : "message",
    targetUrl: wrapped ? "/wrapped/2026" : "", itemCode: memorial ? "reraise-2026-memorial" : "", message: "",
    gifts: wrapped ? [] : [{ ...gift, title: memorial ? "Чай клуба · synthetic" : gift.title }], dailyBudget: 4000,
  };
});
try {
  await sql`UPDATE players SET role='admin' WHERE id=${adminId}`;
  await sql`INSERT INTO app_settings (key,value) VALUES ('reraise_advent_2026',${sql.json({ enabled: true, days })})
    ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value,updated_at=now()`;
  await sql`INSERT INTO advent_2026_claims (player_id,day,reward_snapshot,reward_granted,memorial_award_granted,redemption_code,status,estimated_cost,opened_at)
    VALUES (${adminId},22,${sql.json({ day: 22, title: "RERAISE WRAPPED 2026", description: "Ваш год за игровыми столами — в персональном Wrapped.", imageUrl: "", contentType: "wrapped", targetUrl: "/wrapped/2026", granted: true })},true,false,null,'available',0,'2026-12-22 12:00:00+03')
    ON CONFLICT (player_id,day) DO UPDATE SET reward_snapshot=EXCLUDED.reward_snapshot,reward_granted=true,opened_at=EXCLUDED.opened_at`;
  await sql`INSERT INTO advent_2026_claims (player_id,day,reward_snapshot,reward_granted,memorial_award_granted,redemption_code,status,estimated_cost,opened_at)
    VALUES (${adminId},30,${sql.json({ day: 30, title: "Чай клуба · synthetic", description: gift.description, imageUrl: "", contentType: "free_tea", giftType: "free_tea", giftId: gift.id, redemptionCode: "RR26-LOCAL804", validUntil: "2027-01-29T09:00:00.000Z", granted: true })},true,true,'RR26-LOCAL804','available',80,'2026-12-30 12:00:00+03')
    ON CONFLICT (player_id,day) DO UPDATE SET reward_snapshot=EXCLUDED.reward_snapshot,reward_granted=true,memorial_award_granted=true,redemption_code=EXCLUDED.redemption_code,status='available',estimated_cost=80,opened_at=EXCLUDED.opened_at`;
} finally { await sql.end(); }
