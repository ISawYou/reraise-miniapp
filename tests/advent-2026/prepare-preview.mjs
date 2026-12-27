import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL, { max: 1 });
const adminId = "00000000-0000-4000-8000-000000000804";
const gift = { id: "local_preview_tea", type: "free_tea", title: "Синтетический чай клуба", description: "Предъяви карточку сотруднику клуба. Только локальный preview.", imageUrl: "", active: true, weight: 1, maxIssues: 50, estimatedCost: 80, maxDiscount: null, validDays: 30, eventCode: "local-preview" };
const tournamentId = "00000000-0000-4000-8000-000000000824";
const giftTemplates = [
  ["stack_5000", "+5 000 фишек к стартовому стеку", "/advent/gifts/stack-5000.svg", 40],
  ["stack_10000", "+10 000 фишек к стартовому стеку", "/advent/gifts/stack-10000.svg", 25],
  ["free_tea", "Праздничный чай", "/advent/gifts/tea.svg", 8],
  ["free_coffee", "Кофейная пауза", "/advent/gifts/coffee.svg", 6],
  ["free_soft_drink", "Безалкогольный напиток", "/advent/gifts/soft-drink.svg", 5],
  ["bar_discount_10", "Скидка 10% на бар", "/advent/gifts/discount-10.svg", 5],
  ["bar_discount_20", "Скидка 20% на бар", "/advent/gifts/discount-20.svg", 4],
  ["bar_discount_30", "Скидка 30% на бар", "/advent/gifts/discount-30.svg", 2],
  ["free_addon", "Бесплатный add-on", "/advent/gifts/addon.svg", 2],
  ["free_reentry", "Бесплатный re-entry", "/advent/gifts/reentry.svg", 2],
  ["free_entry", "Бесплатный первый вход", "/advent/gifts/entry.svg", 1],
];
const days = Array.from({ length: 9 }, (_, i) => {
  const day = i + 22;
  const wrapped = day === 22;
  const gifts = wrapped ? [] : giftTemplates.map(([type, title, imageUrl, weight]) => ({
    id: `preview_${day}_${type}`,
    type,
    title,
    description: "Синтетическая карточка для локальной проверки интерфейса. Не имеет production-ценности.",
    imageUrl,
    active: true,
    weight,
    maxIssues: null,
    estimatedCost: 0,
    maxDiscount: null,
    validDays: 30,
    eventCode: "",
  }));
  return {
    day, published: true,
    title: wrapped ? "Итоги года 2026" : `Синтетический подарок · ${day} декабря`,
    description: wrapped ? "Ваши персональные итоги года в РЕРЕЙЗ." : "Открой синтетическую дверь в локальном browser preview.",
    imageUrl: "", contentType: wrapped ? "wrapped" : "message",
    targetUrl: wrapped ? "/wrapped/2026" : "", itemCode: "", message: "",
    gifts, dailyBudget: null,
  };
});
try {
  await sql`UPDATE players SET role='admin' WHERE id=${adminId}`;
  await sql`INSERT INTO tournaments (id,title,start_at,max_players,starting_stack,kind,status,tournament_type,max_reentries,reentry_fee_rub,is_final)
    VALUES (${tournamentId},'Synthetic Advent tournament', '2026-12-24 16:00:00+00',40,30000,'free','open','classic',1,0,false)
    ON CONFLICT (id) DO UPDATE SET title=EXCLUDED.title,start_at=EXCLUDED.start_at,max_players=EXCLUDED.max_players,starting_stack=EXCLUDED.starting_stack,kind=EXCLUDED.kind,status=EXCLUDED.status,tournament_type=EXCLUDED.tournament_type,max_reentries=EXCLUDED.max_reentries,reentry_fee_rub=EXCLUDED.reentry_fee_rub,is_final=EXCLUDED.is_final`;
  await sql`DELETE FROM advent_2026_claims WHERE player_id=${adminId} AND day=22`;
  await sql`INSERT INTO app_settings (key,value) VALUES ('reraise_advent_2026',${sql.json({ enabled: true, distributionVersion: 2, tournamentBindingVersion: 1, days })})
    ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value,updated_at=now()`;
  await sql`INSERT INTO advent_2026_claims (player_id,day,reward_snapshot,reward_granted,memorial_award_granted,redemption_code,status,estimated_cost,opened_at)
    VALUES (${adminId},22,${sql.json({ day: 22, title: "RERAISE WRAPPED 2026", description: "Ваш персональный Wrapped.", contentType: "wrapped", targetUrl: "/wrapped/2026", granted: false })},false,false,null,'available',0,'2026-12-22 12:00:00+03')`;
  await sql`INSERT INTO advent_2026_claims (player_id,day,reward_snapshot,reward_granted,memorial_award_granted,redemption_code,status,estimated_cost,opened_at)
    VALUES (${adminId},30,${sql.json({ day: 30, title: "Чай клуба · synthetic", description: gift.description, imageUrl: "", contentType: "free_tea", giftType: "free_tea", giftId: gift.id, redemptionCode: "RR26-LOCAL804", validUntil: "2027-01-29T09:00:00.000Z", granted: true })},true,false,'RR26-LOCAL804','available',80,'2026-12-30 12:00:00+03')
    ON CONFLICT (player_id,day) DO UPDATE SET reward_snapshot=EXCLUDED.reward_snapshot,reward_granted=true,memorial_award_granted=false,redemption_code=EXCLUDED.redemption_code,status='available',estimated_cost=80,opened_at=EXCLUDED.opened_at`;
  await sql`INSERT INTO player_achievements (player_id,achievement_code,current_value,completed_at)
    VALUES (${adminId},'reraise_2026',1,'2026-12-28 12:00:00+00')
    ON CONFLICT (player_id,achievement_code) DO UPDATE SET current_value=1,completed_at=EXCLUDED.completed_at,updated_at=now()`;
  await sql`INSERT INTO player_featured_achievements (player_id,achievement_keys)
    VALUES (${adminId},'["reraise_2026"]'::jsonb)
    ON CONFLICT (player_id) DO UPDATE SET achievement_keys=EXCLUDED.achievement_keys,updated_at=now()`;
  await sql`INSERT INTO advent_2026_claims (player_id,day,reward_snapshot,reward_granted,redemption_code,status,estimated_cost,opened_at)
    VALUES (${adminId},28,${sql.json({ day: 28, title: "Синтетический кофе", description: "Synthetic unredeemed claim before the annual medal replacement.", contentType: "free_coffee", giftType: "free_coffee", giftId: "preview-coffee", granted: true })},true,'RR28-PREVIEW804','available',200,'2026-12-28 12:00:00+03')
    ON CONFLICT (player_id,day) DO UPDATE SET reward_snapshot=EXCLUDED.reward_snapshot,reward_granted=true,redemption_code=EXCLUDED.redemption_code,status='available',used_at=null,used_by=null,estimated_cost=200,opened_at=EXCLUDED.opened_at`;
  await sql`INSERT INTO advent_2026_claims (player_id,day,reward_snapshot,reward_granted,redemption_code,status,estimated_cost,used_at,used_by,opened_at)
    VALUES ('00000000-0000-4000-8000-000000000801',28,${sql.json({ day: 28, title: "Синтетический чай", description: "Synthetic used gift must be preserved.", contentType: "free_tea", giftType: "free_tea", giftId: "preview-tea", granted: true })},true,'RR28-USED801','used',100,'2026-12-28 16:00:00+03',${adminId},'2026-12-28 12:00:00+03')
    ON CONFLICT (player_id,day) DO UPDATE SET reward_snapshot=EXCLUDED.reward_snapshot,reward_granted=true,redemption_code=EXCLUDED.redemption_code,status='used',used_at=EXCLUDED.used_at,used_by=EXCLUDED.used_by,estimated_cost=100,opened_at=EXCLUDED.opened_at`;
} finally { await sql.end(); }
