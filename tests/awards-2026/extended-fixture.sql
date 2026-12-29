INSERT INTO public.players (id, display_name, role, merged_into_player_id, created_at) VALUES
 ('00000000-0000-4000-8000-000000000006','Gafar0112','player',NULL,'2024-01-01 00:00+00'),
 ('00000000-0000-4000-8000-000000000007','LLlAU6A','player',NULL,'2024-01-01 00:00+00'),
 ('00000000-0000-4000-8000-000000000008','The Black Pearl','player',NULL,'2024-01-01 00:00+00'),
 ('00000000-0000-4000-8000-000000000009','Awards Filler 1','player',NULL,'2024-01-01 00:00+00'),
 ('00000000-0000-4000-8000-000000000010','Awards Filler 2','player',NULL,'2024-01-01 00:00+00'),
 ('00000000-0000-4000-8000-000000000011','Awards Filler 3','player',NULL,'2024-01-01 00:00+00');

INSERT INTO public.tournaments (id, title, start_at, status, tournament_type)
SELECT ('30000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
  'Awards sample ' || i, ('2026-02-01 19:00+03'::timestamptz + (i || ' days')::interval),
  'completed', CASE WHEN i % 2 = 0 THEN 'bounty' ELSE 'classic' END
FROM generate_series(1, 20) AS rounds(i);

INSERT INTO public.results (tournament_id, player_id, place, reentries, addons, knockouts, boss_knockouts, rating_points, arrived)
SELECT t.id, p.player_id, p.place, 1, 0, 0, 0, CASE WHEN p.place = 1 THEN 10 ELSE 1 END, true
FROM public.tournaments t
JOIN LATERAL (VALUES
 ('00000000-0000-4000-8000-000000000006'::uuid, CASE WHEN substring(t.title from '[0-9]+')::int <= 10 THEN 1 WHEN substring(t.title from '[0-9]+')::int <= 17 THEN 2 ELSE 4 END),
 ('00000000-0000-4000-8000-000000000007'::uuid, CASE WHEN substring(t.title from '[0-9]+')::int BETWEEN 11 AND 15 THEN 1 WHEN substring(t.title from '[0-9]+')::int <= 10 THEN 2 WHEN substring(t.title from '[0-9]+')::int <= 17 THEN 4 ELSE 5 END),
 ('00000000-0000-4000-8000-000000000008'::uuid, CASE WHEN substring(t.title from '[0-9]+')::int BETWEEN 16 AND 17 THEN 1 WHEN substring(t.title from '[0-9]+')::int <= 15 THEN 3 ELSE 6 END),
 ('00000000-0000-4000-8000-000000000009'::uuid, 4),
 ('00000000-0000-4000-8000-000000000010'::uuid, 5),
 ('00000000-0000-4000-8000-000000000011'::uuid, 6)
) AS p(player_id, place) ON true
WHERE t.title LIKE 'Awards sample %';

INSERT INTO public.tournaments (id, title, start_at, status, tournament_type) VALUES
 ('30000000-0000-4000-8000-000000000021','Qualification Final — Awards fixture','2026-11-20 19:00+03','completed','qualification_final'),
 ('30000000-0000-4000-8000-000000000022','RERAISE Main Event','2026-12-20 19:00+03','completed','classic');
INSERT INTO public.results (tournament_id, player_id, place, reentries, addons, knockouts, boss_knockouts, rating_points, arrived)
SELECT t.id, p.player_id, p.place, 1, 0, 0, 0, CASE WHEN p.place = 1 THEN 10 ELSE 1 END, true
FROM (VALUES
 ('30000000-0000-4000-8000-000000000021'::uuid,'00000000-0000-4000-8000-000000000006'::uuid,1),
 ('30000000-0000-4000-8000-000000000021'::uuid,'00000000-0000-4000-8000-000000000007'::uuid,2),
 ('30000000-0000-4000-8000-000000000021'::uuid,'00000000-0000-4000-8000-000000000008'::uuid,3),
 ('30000000-0000-4000-8000-000000000021'::uuid,'00000000-0000-4000-8000-000000000009'::uuid,4),
 ('30000000-0000-4000-8000-000000000021'::uuid,'00000000-0000-4000-8000-000000000010'::uuid,5),
 ('30000000-0000-4000-8000-000000000021'::uuid,'00000000-0000-4000-8000-000000000011'::uuid,6),
 ('30000000-0000-4000-8000-000000000022'::uuid,'00000000-0000-4000-8000-000000000006'::uuid,2),
 ('30000000-0000-4000-8000-000000000022'::uuid,'00000000-0000-4000-8000-000000000007'::uuid,1),
 ('30000000-0000-4000-8000-000000000022'::uuid,'00000000-0000-4000-8000-000000000008'::uuid,3),
 ('30000000-0000-4000-8000-000000000022'::uuid,'00000000-0000-4000-8000-000000000009'::uuid,4),
 ('30000000-0000-4000-8000-000000000022'::uuid,'00000000-0000-4000-8000-000000000010'::uuid,5),
 ('30000000-0000-4000-8000-000000000022'::uuid,'00000000-0000-4000-8000-000000000011'::uuid,6)
) AS p(tournament_id, player_id, place)
JOIN public.tournaments t ON t.id = p.tournament_id;
