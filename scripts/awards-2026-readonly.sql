BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '10s';
SET LOCAL lock_timeout = '2s';

WITH RECURSIVE
params AS (
  SELECT :'year_start'::timestamptz AS year_start, :'year_end'::timestamptz AS year_end
),
player_walk(original_id, resolved_id, merged_into_player_id, display_name, role, depth) AS (
  SELECT p.id, p.id, p.merged_into_player_id, p.display_name, p.role, 0
  FROM public.players p
  UNION ALL
  SELECT w.original_id, p.id, p.merged_into_player_id, p.display_name, p.role, w.depth + 1
  FROM player_walk w
  JOIN public.players p ON p.id = w.merged_into_player_id
  WHERE w.merged_into_player_id IS NOT NULL AND w.depth < 64
),
canonical_players AS (
  SELECT DISTINCT ON (original_id)
    original_id, resolved_id AS player_id, display_name, role
  FROM player_walk
  WHERE merged_into_player_id IS NULL
  ORDER BY original_id, depth DESC
),
completed AS (
  SELECT t.id, t.title, t.start_at, t.tournament_type
  FROM public.tournaments t CROSS JOIN params p
  WHERE t.status = 'completed' AND t.start_at >= p.year_start AND t.start_at < p.year_end
),
result_rows AS (
  SELECT r.tournament_id, r.player_id AS original_player_id, cp.player_id,
    cp.display_name, cp.role, c.title, c.start_at, c.tournament_type,
    r.place, r.reentries, r.addons, r.knockouts, r.boss_knockouts, r.rating_points, r.arrived
  FROM public.results r
  JOIN completed c ON c.id = r.tournament_id
  JOIN canonical_players cp ON cp.original_id = r.player_id
),
participation_rows AS (
  SELECT * FROM result_rows
  WHERE arrived IS TRUE OR (arrived IS NULL AND rating_points > 0)
),
duplicate_player_tournaments AS (
  SELECT tournament_id, player_id, count(*)::int AS rows
  FROM participation_rows
  GROUP BY tournament_id, player_id
  HAVING count(*) > 1
),
participant_keys AS (
  SELECT DISTINCT tournament_id, player_id, display_name, role, title, start_at, tournament_type
  FROM participation_rows
),
clean_participation AS (
  SELECT r.* FROM participation_rows r
  WHERE NOT EXISTS (
    SELECT 1 FROM duplicate_player_tournaments d
    WHERE d.tournament_id = r.tournament_id AND d.player_id = r.player_id
  )
),
all_pko_events AS (
  SELECT e.tournament_id, e.sequence, e.event_data,
    e.event_data->>'kind' AS kind,
    e.event_data->>'eventId' AS event_id
  FROM public.tournament_pko_events e
  JOIN completed c ON c.id = e.tournament_id AND c.tournament_type = 'progressive_knockout'
),
active_pko_knockouts AS (
  SELECT k.* FROM all_pko_events k
  WHERE k.kind = 'knockout'
    AND NOT EXISTS (
      SELECT 1 FROM all_pko_events v
      WHERE v.tournament_id = k.tournament_id
        AND v.kind = 'void_knockout'
        AND v.event_data->>'targetEventId' = k.event_id
    )
),
active_pko_finishes AS (
  SELECT f.* FROM all_pko_events f
  WHERE f.kind = 'finish'
    AND NOT EXISTS (
      SELECT 1 FROM all_pko_events v
      WHERE v.tournament_id = f.tournament_id
        AND v.kind = 'void_finish'
        AND v.event_data->>'targetEventId' = f.event_id
    )
),
pko_entries AS (
  SELECT tournament_id, event_data->>'entryId' AS entry_id, event_data->>'playerId' AS original_player_id
  FROM all_pko_events
  WHERE kind = 'entry'
),
pko_recipient_rows AS (
  SELECT k.tournament_id, k.event_id, s.share->>'recipientEntryId' AS recipient_entry_id,
    e.original_player_id, cp.player_id, jsonb_array_length(k.event_data->'shares') = 1 AS is_solo
  FROM active_pko_knockouts k
  CROSS JOIN LATERAL jsonb_array_elements(k.event_data->'shares') AS s(share)
  LEFT JOIN pko_entries e ON e.tournament_id = k.tournament_id AND e.entry_id = s.share->>'recipientEntryId'
  LEFT JOIN canonical_players cp ON cp.original_id::text = e.original_player_id
),
pko_player_credits AS (
  SELECT DISTINCT pr.tournament_id, pr.event_id, pr.player_id, pr.is_solo
  FROM pko_recipient_rows pr
  JOIN participant_keys p ON p.tournament_id = pr.tournament_id AND p.player_id = pr.player_id
  WHERE pr.player_id IS NOT NULL
),
pko_event_totals AS (
  SELECT c.id AS tournament_id, count(k.event_id)::int AS active_ko_events
  FROM completed c
  LEFT JOIN active_pko_knockouts k ON k.tournament_id = c.id
  WHERE c.tournament_type = 'progressive_knockout'
  GROUP BY c.id
),
pko_solo_counts AS (
  SELECT tournament_id, player_id, count(DISTINCT event_id)::int AS solo_ko_count
  FROM pko_player_credits
  WHERE is_solo
  GROUP BY tournament_id, player_id
),
standard_ko_by_player AS (
  SELECT player_id,
    sum(greatest(knockouts, 0) + greatest(boss_knockouts, 0))::int AS ko_count
  FROM clean_participation
  WHERE tournament_type <> 'progressive_knockout'
  GROUP BY player_id
),
pko_ko_by_player AS (
  SELECT player_id, count(DISTINCT event_id)::int AS ko_count
  FROM pko_player_credits
  GROUP BY player_id
),
player_metrics AS (
  SELECT p.player_id, p.display_name, p.role,
    count(DISTINCT p.tournament_id)::int AS played,
    count(DISTINCT p.tournament_id) FILTER (WHERE p.place = 1)::int AS wins,
    count(DISTINCT p.tournament_type) FILTER (WHERE p.place = 1 AND p.tournament_type <> 'qualification_final')::int AS winning_formats,
    count(DISTINCT p.tournament_id) FILTER (WHERE p.place BETWEEN 1 AND 3)::int AS podiums,
    min(p.start_at) AS first_played, max(p.start_at) AS last_played,
    coalesce(sk.ko_count, 0) + coalesce(pk.ko_count, 0) AS confirmed_ko_credits,
    coalesce(bool_or(p.role <> 'player'), false) AS has_staff_role,
    coalesce(bool_or(p.display_name ~* '(^|[^[:alnum:]])(test|demo|synthetic|bot)([^[:alnum:]]|$)'), false) AS has_test_like_nickname
  FROM clean_participation p
  LEFT JOIN standard_ko_by_player sk ON sk.player_id = p.player_id
  LEFT JOIN pko_ko_by_player pk ON pk.player_id = p.player_id
  WHERE NOT EXISTS (SELECT 1 FROM duplicate_player_tournaments d WHERE d.player_id = p.player_id)
  GROUP BY p.player_id, p.display_name, p.role, sk.ko_count, pk.ko_count
),
active_player_metrics AS (
  SELECT p.player_id, p.display_name, p.role,
    count(DISTINCT p.tournament_id)::int AS played,
    min(p.start_at) AS first_played,
    max(p.start_at) AS last_played,
    coalesce(bool_or(p.role <> 'player'), false) AS has_staff_role,
    coalesce(bool_or(p.display_name ~* '(^|[^[:alnum:]])(test|demo|synthetic|bot)([^[:alnum:]]|$)'), false) AS has_test_like_nickname
  FROM participant_keys p
  GROUP BY p.player_id, p.display_name, p.role
),
efficiency_players AS (
  SELECT m.*,
    round(100.0 * m.wins / nullif(m.played, 0), 2) AS win_rate,
    round(100.0 * m.podiums / nullif(m.played, 0), 2) AS podium_rate
  FROM player_metrics m
  WHERE m.played >= 20
),
win_rate_top15 AS (
  SELECT row_number() OVER (ORDER BY win_rate DESC, wins DESC, played DESC, display_name)::int AS rank,
    display_name AS nickname, played, wins, podiums, win_rate, podium_rate
  FROM efficiency_players
  ORDER BY win_rate DESC, wins DESC, played DESC, display_name
  LIMIT 15
),
podium_rate_top15 AS (
  SELECT row_number() OVER (ORDER BY podium_rate DESC, podiums DESC, wins DESC, played DESC, display_name)::int AS rank,
    display_name AS nickname, played, wins, podiums, win_rate, podium_rate
  FROM efficiency_players
  ORDER BY podium_rate DESC, podiums DESC, wins DESC, played DESC, display_name
  LIMIT 15
),
requested_players AS (
  SELECT * FROM (VALUES ('Gafar0112'), ('LLlAU6A'), ('The Black Pearl')) AS target(nickname)
),
named_matches AS (
  SELECT t.nickname AS requested_nickname, cp.player_id::text AS player_id, cp.display_name
  FROM requested_players t
  JOIN canonical_players cp ON lower(cp.display_name) = lower(t.nickname)
),
named_resolution AS (
  SELECT t.nickname AS requested_nickname,
    count(DISTINCT nm.player_id)::int AS matched_accounts,
    min(nm.player_id) AS player_id,
    min(nm.display_name) AS nickname,
    coalesce(bool_or(EXISTS (SELECT 1 FROM duplicate_player_tournaments d WHERE d.player_id::text = nm.player_id)), false) AS has_duplicate_results
  FROM requested_players t
  LEFT JOIN named_matches nm ON nm.requested_nickname = t.nickname
  GROUP BY t.nickname
),
named_wins AS (
  SELECT nm.requested_nickname, nm.player_id, p.tournament_type, p.title, p.start_at
  FROM named_matches nm
  JOIN clean_participation p ON p.player_id::text = nm.player_id AND p.place = 1
  WHERE NOT EXISTS (SELECT 1 FROM duplicate_player_tournaments d WHERE d.player_id::text = nm.player_id)
),
named_format_json AS (
  SELECT requested_nickname, player_id, tournament_type, count(*)::int AS wins,
    coalesce(jsonb_agg(jsonb_build_object(
      'title', title, 'dateMoscow', to_char(start_at AT TIME ZONE 'Europe/Moscow', 'YYYY-MM-DD')
    ) ORDER BY start_at, title), '[]'::jsonb) AS tournaments
  FROM named_wins
  GROUP BY requested_nickname, player_id, tournament_type
),
named_player_json AS (
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'requestedNickname', r.requested_nickname,
    'available', r.matched_accounts = 1 AND NOT r.has_duplicate_results,
    'matchedAccounts', r.matched_accounts,
    'nickname', CASE WHEN r.matched_accounts = 1 THEN r.nickname END,
    'reason', CASE
      WHEN r.matched_accounts = 0 THEN 'No canonical account matched this nickname.'
      WHEN r.matched_accounts > 1 THEN 'Multiple canonical accounts matched; manual identity review required.'
      WHEN r.has_duplicate_results THEN 'Duplicate canonical player-tournament results make wins ambiguous.'
      ELSE NULL END,
    'winningFormats', CASE WHEN r.matched_accounts = 1 AND NOT r.has_duplicate_results
      THEN coalesce((SELECT jsonb_agg(jsonb_build_object(
        'format', f.tournament_type, 'wins', f.wins, 'tournaments', f.tournaments
      ) ORDER BY f.tournament_type) FROM named_format_json f
        WHERE f.requested_nickname = r.requested_nickname AND f.player_id = r.player_id), '[]'::jsonb)
      ELSE '[]'::jsonb END
  ) ORDER BY r.requested_nickname), '[]'::jsonb) AS data
  FROM named_resolution r
),
special_event_groups AS (
  SELECT c.id, c.title, c.start_at, c.tournament_type,
    CASE WHEN c.tournament_type = 'qualification_final' THEN 'qualificationFinals'
      WHEN c.title ~* '(main[[:space:]]+event|главн[а-я]*[[:space:]]+турнир)' THEN 'mainEvents'
      ELSE NULL END AS category
  FROM completed c
),
special_event_results AS (
  SELECT g.category, g.id, g.title, g.start_at, g.tournament_type,
    p.display_name AS nickname, p.place
  FROM special_event_groups g
  JOIN clean_participation p ON p.tournament_id = g.id
  WHERE g.category IS NOT NULL
),
special_event_json AS (
  SELECT jsonb_build_object(
    'qualificationFinals', coalesce((SELECT jsonb_agg(event_json ORDER BY event_date, event_title) FROM (
      SELECT title AS event_title, start_at AS event_date, jsonb_build_object(
        'title', title, 'dateMoscow', to_char(start_at AT TIME ZONE 'Europe/Moscow', 'YYYY-MM-DD'),
        'format', tournament_type,
        'results', jsonb_agg(jsonb_build_object('place', place, 'nickname', nickname) ORDER BY place NULLS LAST, nickname)
      ) AS event_json
      FROM special_event_results WHERE category = 'qualificationFinals'
      GROUP BY id, title, start_at, tournament_type
    ) q), '[]'::jsonb),
    'mainEvents', coalesce((SELECT jsonb_agg(event_json ORDER BY event_date, event_title) FROM (
      SELECT title AS event_title, start_at AS event_date, jsonb_build_object(
        'title', title, 'dateMoscow', to_char(start_at AT TIME ZONE 'Europe/Moscow', 'YYYY-MM-DD'),
        'format', tournament_type,
        'results', jsonb_agg(jsonb_build_object('place', place, 'nickname', nickname) ORDER BY place NULLS LAST, nickname)
      ) AS event_json
      FROM special_event_results WHERE category = 'mainEvents'
      GROUP BY id, title, start_at, tournament_type
    ) m), '[]'::jsonb)
  ) AS data
),
nomination_rows AS (
  SELECT 'champion'::text AS category, m.*, m.wins AS metric FROM player_metrics m WHERE m.wins > 0
  UNION ALL SELECT 'hunter', m.*, m.confirmed_ko_credits FROM player_metrics m WHERE m.confirmed_ko_credits > 0
  UNION ALL SELECT 'universal', m.*, m.winning_formats FROM player_metrics m WHERE m.winning_formats > 0
  UNION ALL SELECT 'loyal', m.*, m.played FROM player_metrics m WHERE m.played > 0
  UNION ALL SELECT 'podiums', m.*, m.podiums FROM player_metrics m WHERE m.podiums > 0
),
ranked_nominations AS (
  SELECT n.*, rank() OVER (PARTITION BY category ORDER BY metric DESC) AS metric_rank
  FROM nomination_rows n
),
attendance_by_tournament AS (
  SELECT c.id, c.title, c.start_at, c.tournament_type,
    count(pk.player_id)::int AS attendance
  FROM completed c LEFT JOIN participant_keys pk ON pk.tournament_id = c.id
  GROUP BY c.id, c.title, c.start_at, c.tournament_type
),
format_stats AS (
  SELECT tournament_type, count(*)::int AS tournaments,
    sum(attendance)::int AS participations,
    round(avg(attendance)::numeric, 2) AS average_attendance,
    max(attendance)::int AS largest_field
  FROM attendance_by_tournament GROUP BY tournament_type
),
monthly_stats AS (
  SELECT to_char(months.month_start AT TIME ZONE 'Europe/Moscow', 'YYYY-MM') AS month,
    count(a.id)::int AS tournaments,
    coalesce(sum(a.attendance), 0)::int AS participations,
    round(avg(a.attendance)::numeric, 2) AS average_attendance
  FROM (
    SELECT (
      date_trunc('year', p.year_start AT TIME ZONE 'Europe/Moscow')
        + make_interval(months => month_number)
    ) AT TIME ZONE 'Europe/Moscow' AS month_start
    FROM params p CROSS JOIN generate_series(0, 11) AS calendar(month_number)
  ) months
  LEFT JOIN attendance_by_tournament a
    ON date_trunc('month', a.start_at AT TIME ZONE 'Europe/Moscow') = date_trunc('month', months.month_start AT TIME ZONE 'Europe/Moscow')
  GROUP BY months.month_start ORDER BY months.month_start
),
standard_ko_total AS (
  SELECT coalesce(sum(greatest(knockouts, 0)), 0)::int AS count
  FROM clean_participation WHERE tournament_type <> 'progressive_knockout'
),
boss_ko_total AS (
  SELECT coalesce(sum(greatest(boss_knockouts, 0)), 0)::int AS count
  FROM clean_participation WHERE tournament_type = 'boss_bounty'
),
pko_ko_total AS (
  SELECT coalesce(sum(active_ko_events), 0)::int AS count FROM pko_event_totals
),
club_stats AS (
  SELECT
    (SELECT count(*)::int FROM public.players) AS account_rows_total,
    (SELECT count(*)::int FROM public.players p CROSS JOIN params x WHERE p.created_at >= x.year_start AND p.created_at < x.year_end) AS account_rows_created_2026,
    (SELECT count(DISTINCT player_id)::int FROM canonical_players) AS canonical_accounts,
    (SELECT count(*)::int FROM completed) AS completed_tournaments,
    (SELECT count(*)::int FROM completed c WHERE NOT EXISTS (SELECT 1 FROM public.results r WHERE r.tournament_id=c.id)) AS completed_without_results,
    (SELECT count(*)::int FROM completed WHERE tournament_type = 'qualification_final') AS qualification_finals,
    (SELECT count(DISTINCT player_id)::int FROM participant_keys) AS unique_players,
    (SELECT count(*)::int FROM participant_keys) AS factual_participations,
    (SELECT coalesce(sum(reentries), 0)::int FROM clean_participation) AS recorded_total_entries,
    (SELECT count(*)::int FROM clean_participation WHERE reentries < 1) AS participation_rows_with_entries_below_one,
    (SELECT coalesce(sum(greatest(reentries - 1, 0)), 0)::int FROM clean_participation WHERE reentries >= 1) AS recorded_reentries,
    (SELECT coalesce(sum(greatest(addons, 0)), 0)::int FROM clean_participation) AS recorded_addons,
    (SELECT count(DISTINCT player_id)::int FROM clean_participation WHERE place = 1) AS unique_winners,
    (SELECT count FROM standard_ko_total) AS standard_recorded_ko_credits,
    (SELECT count FROM boss_ko_total) AS boss_recorded_ko_credits,
    (SELECT count FROM pko_ko_total) AS pko_nonvoid_ko_events,
    (SELECT count FROM standard_ko_total) + (SELECT count FROM boss_ko_total) + (SELECT count FROM pko_ko_total) AS confirmed_ko_events,
    (SELECT count FROM boss_ko_total) AS boss_specific_counter_separate,
    (SELECT round(avg(attendance)::numeric, 2) FROM attendance_by_tournament) AS average_attendance
),
quality AS (
  SELECT
    (SELECT count(*)::int FROM participation_rows) AS participation_result_rows,
    (SELECT count(*)::int FROM duplicate_player_tournaments) AS duplicate_canonical_player_tournaments,
    (SELECT count(DISTINCT player_id)::int FROM duplicate_player_tournaments) AS players_with_duplicate_result_identity,
    (SELECT count(*)::int FROM result_rows WHERE arrived IS FALSE) AS arrived_false_result_rows,
    (SELECT count(*)::int FROM result_rows WHERE arrived IS NULL AND rating_points > 0) AS legacy_participation_fallback_rows,
    (SELECT count(*)::int FROM result_rows WHERE arrived IS NULL AND rating_points <= 0) AS unresolved_legacy_attendance_rows,
    (SELECT count(*)::int FROM public.players p LEFT JOIN canonical_players cp ON cp.original_id = p.id WHERE cp.original_id IS NULL) AS unresolved_merge_chains,
    (SELECT count(*)::int FROM completed c WHERE c.tournament_type = 'progressive_knockout' AND NOT EXISTS (SELECT 1 FROM all_pko_events e WHERE e.tournament_id = c.id)) AS completed_pko_without_ledger,
    (SELECT count(*)::int FROM completed c WHERE c.tournament_type = 'progressive_knockout' AND NOT EXISTS (SELECT 1 FROM active_pko_finishes f WHERE f.tournament_id = c.id)) AS completed_pko_without_active_finish,
    (SELECT count(*)::int FROM pko_recipient_rows WHERE player_id IS NULL) AS pko_unresolved_recipient_rows,
    (SELECT count(*)::int FROM clean_participation p JOIN public.results r ON r.tournament_id=p.tournament_id AND r.player_id=p.original_player_id LEFT JOIN pko_solo_counts s ON s.tournament_id=p.tournament_id AND s.player_id=p.player_id WHERE p.tournament_type='progressive_knockout' AND r.knockouts <> coalesce(s.solo_ko_count,0)) AS pko_solo_result_mismatches,
    (SELECT count(*)::int FROM clean_participation WHERE role <> 'player') AS staff_role_participation_rows,
    (SELECT count(*)::int FROM clean_participation WHERE display_name ~* '(^|[^[:alnum:]])(test|demo|synthetic|bot)([^[:alnum:]]|$)') AS test_like_nickname_participation_rows
),
players_with_duplicate_names AS (
  SELECT DISTINCT cp.display_name
  FROM duplicate_player_tournaments d JOIN canonical_players cp ON cp.player_id = d.player_id
),
nomination_json AS (
  SELECT jsonb_object_agg(category, rows) AS data
  FROM (
    SELECT categories.category,
      coalesce(jsonb_agg(jsonb_build_object(
        'rank', rn.metric_rank, 'nickname', rn.display_name,
        'played', rn.played, 'wins', rn.wins, 'metric', rn.metric,
        'role', rn.role,
        'reviewFlags', to_jsonb(array_remove(ARRAY[
          CASE WHEN rn.has_staff_role THEN 'staff-role account: verify it is a genuine player' END,
          CASE WHEN rn.has_test_like_nickname THEN 'test-like nickname: manual review required' END
        ], NULL))
      ) ORDER BY rn.metric_rank, rn.display_name) FILTER (WHERE rn.metric_rank <= 10), '[]'::jsonb) AS rows
    FROM (VALUES ('champion'), ('hunter'), ('universal'), ('loyal'), ('podiums')) categories(category)
    LEFT JOIN ranked_nominations rn ON rn.category = categories.category
    GROUP BY categories.category
  ) grouped
),
active_top30 AS (
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'nickname', a.display_name,
    'played', a.played,
    'wins', CASE WHEN EXISTS (SELECT 1 FROM duplicate_player_tournaments d WHERE d.player_id=a.player_id) THEN NULL ELSE coalesce(m.wins, 0) END,
    'firstPlayedMoscow', to_char(a.first_played AT TIME ZONE 'Europe/Moscow', 'YYYY-MM-DD'),
    'lastPlayedMoscow', to_char(a.last_played AT TIME ZONE 'Europe/Moscow', 'YYYY-MM-DD'),
    'reviewFlags', to_jsonb(array_remove(ARRAY[
      CASE WHEN a.has_staff_role THEN 'staff-role account: verify it is a genuine player' END,
      CASE WHEN a.has_test_like_nickname THEN 'test-like nickname: manual review required' END,
      CASE WHEN EXISTS (SELECT 1 FROM duplicate_player_tournaments d WHERE d.player_id=a.player_id) THEN 'merged identity has duplicate results; wins withheld' END
    ], NULL))
  ) ORDER BY a.played DESC, a.last_played DESC, a.display_name), '[]'::jsonb) AS data
  FROM (
    SELECT a.* FROM active_player_metrics a
    ORDER BY a.played DESC, a.last_played DESC, a.display_name
    LIMIT 30
  ) a
  LEFT JOIN player_metrics m ON m.player_id = a.player_id
),
dealer_profile_owners AS (
  SELECT cp.player_id, cp.display_name AS nickname,
    bool_or(dp.is_active) AS profile_active,
    count(*) FILTER (WHERE dp.is_active) > 1 AS multiple_active_profiles
  FROM public.dealer_profiles dp
  JOIN canonical_players cp ON cp.original_id = dp.player_id
  GROUP BY cp.player_id, cp.display_name
),
dealer_metrics AS (
  SELECT dpo.player_id, dpo.nickname, dpo.profile_active, dpo.multiple_active_profiles,
    count(s.id) FILTER (WHERE s.started_at >= x.year_start AND s.started_at < x.year_end)::int AS shifts_2026,
    count(DISTINCT s.tournament_id) FILTER (WHERE s.started_at >= x.year_start AND s.started_at < x.year_end AND s.tournament_id IS NOT NULL)::int AS linked_tournaments_2026,
    min(s.started_at) FILTER (WHERE s.started_at >= x.year_start AND s.started_at < x.year_end) AS first_shift,
    max(coalesce(s.ended_at, s.started_at)) FILTER (WHERE s.started_at >= x.year_start AND s.started_at < x.year_end) AS last_shift,
    coalesce(sum(s.worked_minutes) FILTER (WHERE s.started_at >= x.year_start AND s.started_at < x.year_end AND s.ended_at IS NOT NULL),0)::int AS recorded_worked_minutes,
    count(*) FILTER (WHERE s.started_at >= x.year_start AND s.started_at < x.year_end AND s.ended_at IS NULL)::int AS open_shifts_2026
  FROM dealer_profile_owners dpo
  CROSS JOIN params x
  LEFT JOIN public.dealer_shifts s ON EXISTS (
    SELECT 1 FROM canonical_players shift_owner
    WHERE shift_owner.original_id = s.dealer_player_id
      AND shift_owner.player_id = dpo.player_id
  )
  WHERE dpo.profile_active OR EXISTS (
    SELECT 1 FROM public.dealer_shifts ds
    JOIN canonical_players shift_owner ON shift_owner.original_id = ds.dealer_player_id
    WHERE shift_owner.player_id = dpo.player_id
      AND ds.started_at >= x.year_start AND ds.started_at < x.year_end
  )
  GROUP BY dpo.player_id, dpo.nickname, dpo.profile_active, dpo.multiple_active_profiles, x.year_start, x.year_end
),
dealer_json AS (
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'nickname', nickname, 'currentlyActive', profile_active, 'shifts2026', shifts_2026,
    'reviewFlags', CASE WHEN multiple_active_profiles THEN jsonb_build_array('multiple merged dealer profiles are active; manual review required') ELSE '[]'::jsonb END,
    'linkedTournaments2026', linked_tournaments_2026,
    'firstShiftMoscow', CASE WHEN first_shift IS NULL THEN NULL ELSE to_char(first_shift AT TIME ZONE 'Europe/Moscow', 'YYYY-MM-DD') END,
    'lastShiftMoscow', CASE WHEN last_shift IS NULL THEN NULL ELSE to_char(last_shift AT TIME ZONE 'Europe/Moscow', 'YYYY-MM-DD') END,
    'recordedWorkedHours', round(recorded_worked_minutes::numeric / 60, 2),
    'openShifts2026', open_shifts_2026
  ) ORDER BY nickname), '[]'::jsonb) AS data FROM dealer_metrics
),
largest_fields AS (
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'title', title, 'dateMoscow', to_char(start_at AT TIME ZONE 'Europe/Moscow', 'YYYY-MM-DD'),
    'format', tournament_type, 'players', attendance
  ) ORDER BY start_at, title), '[]'::jsonb) AS data
  FROM attendance_by_tournament
  WHERE attendance = (SELECT max(attendance) FROM attendance_by_tournament)
),
format_json AS (
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'format', tournament_type, 'tournaments', tournaments,
    'participations', participations, 'averageAttendance', average_attendance,
    'largestField', largest_field
  ) ORDER BY participations DESC, tournament_type), '[]'::jsonb) AS data FROM format_stats
),
monthly_json AS (
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'month', month, 'tournaments', tournaments,
    'participations', participations, 'averageAttendance', average_attendance
  ) ORDER BY month), '[]'::jsonb) AS data FROM monthly_stats
),
record_ko AS (
  SELECT coalesce(jsonb_agg(jsonb_build_object('nickname', display_name, 'kos', confirmed_ko_credits) ORDER BY display_name), '[]'::jsonb) AS data
  FROM player_metrics WHERE confirmed_ko_credits = (SELECT max(confirmed_ko_credits) FROM player_metrics) AND confirmed_ko_credits > 0
),
record_entries AS (
  SELECT coalesce(jsonb_agg(jsonb_build_object('title', title, 'dateMoscow', to_char(start_at AT TIME ZONE 'Europe/Moscow','YYYY-MM-DD'), 'entries', entries) ORDER BY title), '[]'::jsonb) AS data
  FROM (
    SELECT c.title, c.start_at, sum(cp.reentries)::int AS entries
    FROM clean_participation cp JOIN completed c ON c.id=cp.tournament_id
    GROUP BY c.id,c.title,c.start_at
  ) e WHERE entries=(SELECT max(x.entries) FROM (
    SELECT sum(cp.reentries)::int AS entries FROM clean_participation cp GROUP BY cp.tournament_id
  ) x)
),
report AS (
  SELECT jsonb_build_object(
    'snapshotMoscow', to_char(transaction_timestamp() AT TIME ZONE 'Europe/Moscow', 'YYYY-MM-DD HH24:MI:SS'),
    'period', jsonb_build_object('timezone','Europe/Moscow','start','2026-01-01','endExclusive','2027-01-01'),
    'club', (SELECT to_jsonb(club_stats) FROM club_stats),
    'monthly', (SELECT data FROM monthly_json),
    'formats', (SELECT data FROM format_json),
    'largestTournaments', (SELECT data FROM largest_fields),
    'records', jsonb_build_object('highestPlayerKos',(SELECT data FROM record_ko),'highestRecordedEntries',(SELECT data FROM record_entries)),
    'nominations', coalesce((SELECT data FROM nomination_json), '{}'::jsonb) || jsonb_build_object('finalTables',jsonb_build_object('available',false,'reason','No persisted final-table marker or verified final-table boundary was found in the canonical results model.')),
    'efficiency', jsonb_build_object(
      'eligiblePlayerCount', (SELECT count(*)::int FROM efficiency_players),
      'winRateTop15', coalesce((SELECT jsonb_agg(to_jsonb(w) ORDER BY w.rank) FROM win_rate_top15 w), '[]'::jsonb),
      'podiumRateTop15', coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.rank) FROM podium_rate_top15 p), '[]'::jsonb)
    ),
    'namedPlayerWins', (SELECT data FROM named_player_json),
    'specialEvents', (SELECT data FROM special_event_json),
    'activeTop30', (SELECT data FROM active_top30),
    'dealers', (SELECT data FROM dealer_json),
    'dataQuality', (SELECT to_jsonb(quality) FROM quality),
    'identityConflicts', coalesce((SELECT jsonb_agg(display_name ORDER BY display_name) FROM players_with_duplicate_names), '[]'::jsonb)
  ) AS document
)
SELECT document::text FROM report;
ROLLBACK;
