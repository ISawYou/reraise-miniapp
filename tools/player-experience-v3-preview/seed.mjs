import postgres from "postgres";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required for the disposable preview database");
const sql = postgres(databaseUrl, { max: 1 });
const players = [
  { id: "00000000-0000-4000-8000-000000000801", name: "Новый игрок", username: "v3_new", scenario: "newbie" },
  { id: "00000000-0000-4000-8000-000000000802", name: "Без наград", username: "v3_empty", scenario: "empty" },
  { id: "00000000-0000-4000-8000-000000000803", name: "Александр Волков", username: "v3_veteran", scenario: "veteran" },
  { id: "00000000-0000-4000-8000-000000000804", name: "Дмитрий Орлов", username: "v3_collector", scenario: "collector" },
  { id: "00000000-0000-4000-8000-000000000805", name: "Гость клуба", username: "v3_visitor", scenario: "visitor" },
];
const owner = players[3];
const formats = ["classic", "phoenix", "deep_stack", "bounty", "boss_bounty", "win_the_button", "mystery_bounty", "crazy_pineapple", "bomb_pot", "boost_rating", "free_roll", "omaha_holdem_mix", "progressive_knockout"];
const activeSeasonId = "00000000-0000-4000-8000-000000000810";
const syntheticAvatar = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#b79b55"/><stop offset="1" stop-color="#173c2b"/></linearGradient></defs><rect width="160" height="160" rx="36" fill="url(#g)"/><circle cx="80" cy="62" r="29" fill="#eadbb2"/><path d="M26 156c4-37 22-57 54-57s50 20 54 57" fill="#111a15"/><path d="M60 59c3 2 7 3 11 3m18-3c-3 2-7 3-11 3" fill="none" stroke="#17231b" stroke-width="4" stroke-linecap="round"/><path d="M69 77q11 8 22 0" fill="none" stroke="#17231b" stroke-width="4" stroke-linecap="round"/></svg>')}`;

try {
  await sql.begin(async (tx) => {
    await tx`UPDATE seasons SET is_active=false WHERE is_active=true`;
    await tx`INSERT INTO seasons (id,title,start_date,end_date,is_active)
      VALUES (${activeSeasonId},'Синтетический демо-сезон','2022-01-01','2027-12-31',true)
      ON CONFLICT (id) DO UPDATE SET title=EXCLUDED.title,start_date=EXCLUDED.start_date,end_date=EXCLUDED.end_date,is_active=true`;
    for (const p of players) {
      await tx`INSERT INTO players (id, display_name, username, email, custom_avatar_url, role, accepted_terms_at, accepted_terms_version, profile_completed_at)
        VALUES (${p.id}, ${p.name}, ${p.username}, ${`${p.username}@example.test`}, ${p === owner ? syntheticAvatar : null}, 'player', now(), 'v1', now())
        ON CONFLICT (id) DO UPDATE SET display_name=EXCLUDED.display_name, username=EXCLUDED.username, email=EXCLUDED.email, custom_avatar_url=EXCLUDED.custom_avatar_url,
          accepted_terms_at=now(), accepted_terms_version='v1', profile_completed_at=now()`;
      await tx`DELETE FROM player_achievements WHERE player_id=${p.id}`;
      await tx`DELETE FROM player_featured_achievements WHERE player_id=${p.id}`;
    }

    const resultOwners = [players[0], players[1], players[2], owner];
    for (const p of resultOwners) {
      await tx`DELETE FROM results WHERE player_id=${p.id}`;
    }
    for (const p of players) {
      await tx`DELETE FROM registrations WHERE player_id=${p.id}`;
    }

    let n = 0;
    for (const p of resultOwners) {
      const count = p === players[0] ? 1 : p === players[1] ? 0 : p === players[2] ? 4 : formats.length + 8;
      for (let i = 0; i < count; i += 1) {
        const type = formats[i % formats.length];
        const suffix = 820 + n++;
        const tournamentId = `00000000-0000-4000-8000-${String(suffix).padStart(12, "0")}`;
        const eventDate = new Date(Date.UTC(2023 + (i % 4), i % 12, 12 + (i % 15), 18));
        const title = `${type === "boost_rating" ? "Main Event" : type.replaceAll("_", " ")} · ${p.name} · ${i + 1}`;
        const isNewbie = p === players[0];
        const place = isNewbie ? 7 : 1;
        const knockouts = isNewbie ? 0 : 2;
        const points = isNewbie ? 20 : 120;
        const participation = isNewbie ? 20 : 40;
        const knockoutPoints = isNewbie ? 0 : 20;
        const itmPoints = isNewbie ? 0 : 60;
        await tx`INSERT INTO tournaments (id,title,start_at,max_players,kind,status,tournament_type,is_final,season_id)
          VALUES (${tournamentId},${title},${eventDate},80,'free','completed',${type},${type === "boost_rating"},${activeSeasonId})
          ON CONFLICT (id) DO UPDATE SET title=EXCLUDED.title,start_at=EXCLUDED.start_at,status='completed',tournament_type=EXCLUDED.tournament_type,is_final=EXCLUDED.is_final,season_id=${activeSeasonId}`;
        await tx`INSERT INTO results (tournament_id,player_id,season_id,place,reentries,knockouts,rating_points,arrived,participation_points,knockout_points,boss_bounty_points,itm_points,mystery_bounty_points)
          VALUES (${tournamentId},${p.id},${activeSeasonId},${place},0,${knockouts},${points},true,${participation},${knockoutPoints},0,${itmPoints},0)
          ON CONFLICT (tournament_id,player_id) DO UPDATE SET season_id=${activeSeasonId},place=${place},knockouts=${knockouts},rating_points=${points},arrived=true,participation_points=${participation},knockout_points=${knockoutPoints},boss_bounty_points=0,itm_points=${itmPoints},mystery_bounty_points=0`;
      }
    }

    const qualificationId = "00000000-0000-4000-8000-000000000811";
    await tx`INSERT INTO qualification_events (id,slug,title,rules,timezone,final_date,status,version)
      VALUES (${qualificationId},'put-v-kaliningrad-2026','Синтетический отбор для preview','Локальные демонстрационные данные','Europe/Moscow','2027-01-15','qualifying',1)
      ON CONFLICT (id) DO UPDATE SET slug=EXCLUDED.slug,title=EXCLUDED.title,status='qualifying'`;
    await tx`DELETE FROM qualification_tournament_slots WHERE event_id=${qualificationId}`;
    for (const [displayOrder, scheduledDate] of ["2027-01-06","2027-01-07","2027-01-08","2027-01-11","2027-01-12","2027-01-13"].entries()) {
      await tx`INSERT INTO qualification_tournament_slots (event_id,scheduled_date,display_order)
        VALUES (${qualificationId},${scheduledDate},${displayOrder})`;
    }

    for (let i = 0; i < 4; i += 1) {
      const id = `00000000-0000-4000-8000-${String(880 + i).padStart(12, "0")}`;
      const start = new Date(Date.now() + (i + 1) * 86400000);
      const upcoming = [
        { title: "Зимний PKO", type: "progressive_knockout" },
        { title: "Клубный Bomb Pot", type: "bomb_pot" },
        { title: "Омаха / Холдем микс", type: "omaha_holdem_mix" },
        { title: "Клубный фриролл", type: "free_roll" },
      ][i];
      await tx`INSERT INTO tournaments (id,title,start_at,max_players,kind,status,tournament_type,is_final,location,season_id)
        VALUES (${id},${upcoming.title},${start},80,'free','open',${upcoming.type},false,'Москва',${activeSeasonId})
        ON CONFLICT (id) DO UPDATE SET title=EXCLUDED.title,start_at=EXCLUDED.start_at,status='open',tournament_type=EXCLUDED.tournament_type,season_id=${activeSeasonId}`;
    }
    for (const p of [players[2], owner]) {
      await tx`INSERT INTO player_achievements (player_id,achievement_code,current_value,completed_at)
        VALUES (${p.id},'first_win',1,now()),(${p.id},'ten_tournaments',10,now()),(${p.id},'ten_knockouts',10,now())
        ON CONFLICT (player_id,achievement_code) DO UPDATE SET current_value=EXCLUDED.current_value,completed_at=EXCLUDED.completed_at,updated_at=now()`;
      await tx`INSERT INTO player_featured_achievements (player_id,achievement_keys)
        VALUES (${p.id},'["triumphator","in_game","terminator"]'::jsonb)
        ON CONFLICT (player_id) DO UPDATE SET achievement_keys=EXCLUDED.achievement_keys,updated_at=now()`;
    }
  });
  console.log(`Seeded ${players.length} synthetic accounts and disposable tournament fixtures.`);
  console.log(players.map(({ id, name, scenario }) => `${scenario}: ${id} — ${name}`).join("\n"));
} finally {
  await sql.end();
}
