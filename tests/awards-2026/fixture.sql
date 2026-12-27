DROP TABLE IF EXISTS public.tournament_pko_events;
DROP TABLE IF EXISTS public.dealer_shifts;
DROP TABLE IF EXISTS public.dealer_profiles;
DROP TABLE IF EXISTS public.results;
DROP TABLE IF EXISTS public.tournaments;
DROP TABLE IF EXISTS public.players;
CREATE TABLE public.players (
  id uuid PRIMARY KEY,
  display_name text NOT NULL,
  role text NOT NULL,
  merged_into_player_id uuid,
  created_at timestamptz NOT NULL
);
CREATE TABLE public.tournaments (
  id uuid PRIMARY KEY,
  title text NOT NULL,
  start_at timestamptz NOT NULL,
  status text NOT NULL,
  tournament_type text NOT NULL
);
CREATE TABLE public.results (
  tournament_id uuid NOT NULL,
  player_id uuid NOT NULL,
  place integer NOT NULL,
  reentries integer NOT NULL,
  addons integer NOT NULL,
  knockouts integer NOT NULL,
  boss_knockouts integer NOT NULL,
  rating_points integer NOT NULL,
  arrived boolean
);
CREATE TABLE public.tournament_pko_events (
  tournament_id uuid NOT NULL,
  sequence integer NOT NULL,
  event_data jsonb NOT NULL
);
CREATE TABLE public.dealer_profiles (player_id uuid PRIMARY KEY, is_active boolean NOT NULL);
CREATE TABLE public.dealer_shifts (
  id uuid PRIMARY KEY,
  dealer_player_id uuid NOT NULL,
  tournament_id uuid,
  started_at timestamptz NOT NULL,
  ended_at timestamptz,
  worked_minutes integer
);
INSERT INTO public.players VALUES
 ('00000000-0000-4000-8000-000000000001','Alice','player',NULL,'2024-01-01 00:00+00'),
 ('00000000-0000-4000-8000-000000000002','Bob','player',NULL,'2024-01-01 00:00+00'),
 ('00000000-0000-4000-8000-000000000003','Alice legacy','player','00000000-0000-4000-8000-000000000001','2023-01-01 00:00+00'),
 ('00000000-0000-4000-8000-000000000004','Club Admin','admin',NULL,'2026-12-20 12:00+03'),
 ('00000000-0000-4000-8000-000000000005','No Show','player',NULL,'2026-02-01 00:00+03');
INSERT INTO public.tournaments VALUES
 ('10000000-0000-4000-8000-000000000001','New Year Bounty','2026-01-01 00:00:00+03','completed','bounty'),
 ('10000000-0000-4000-8000-000000000002','Summer Boss','2026-06-15 19:00:00+03','completed','boss_bounty'),
 ('10000000-0000-4000-8000-000000000003','Winter PKO','2026-12-29 19:00:00+03','completed','progressive_knockout'),
 ('10000000-0000-4000-8000-000000000004','Next Year','2027-01-01 00:00:00+03','completed','classic');
INSERT INTO public.results (tournament_id,player_id,place,reentries,addons,knockouts,boss_knockouts,rating_points,arrived) VALUES
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001',1,2,1,1,0,20,true),
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002',2,1,0,2,0,10,NULL),
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004',3,1,0,0,0,5,true),
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000005',4,1,0,0,0,0,false),
 ('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001',2,1,0,0,1,8,true),
 ('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003',1,1,0,1,0,12,true),
 ('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002',1,1,0,1,1,12,true),
 ('10000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001',1,1,0,1,0,30,true),
 ('10000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000002',2,1,0,0,0,20,true),
 ('10000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000004',3,1,0,0,0,10,true),
 ('10000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000002',1,1,0,0,0,10,true);
INSERT INTO public.tournament_pko_events VALUES
 ('10000000-0000-4000-8000-000000000003',1,'{"kind":"entry","eventId":"entry-a","entryId":"e-a","playerId":"00000000-0000-4000-8000-000000000001","startingBounty":6}'),
 ('10000000-0000-4000-8000-000000000003',2,'{"kind":"entry","eventId":"entry-b","entryId":"e-b","playerId":"00000000-0000-4000-8000-000000000002","startingBounty":6}'),
 ('10000000-0000-4000-8000-000000000003',3,'{"kind":"entry","eventId":"entry-c","entryId":"e-c","playerId":"00000000-0000-4000-8000-000000000004","startingBounty":6}'),
 ('10000000-0000-4000-8000-000000000003',4,'{"kind":"knockout","eventId":"ko-split","eliminatedEntryId":"e-b","shares":[{"recipientEntryId":"e-a","points":3},{"recipientEntryId":"e-c","points":3}]}'),
 ('10000000-0000-4000-8000-000000000003',5,'{"kind":"knockout","eventId":"ko-solo","eliminatedEntryId":"e-c","shares":[{"recipientEntryId":"e-a","points":9}]}'),
 ('10000000-0000-4000-8000-000000000003',6,'{"kind":"finish","eventId":"finish-1","winnerEntryId":"e-a"}');
INSERT INTO public.dealer_profiles VALUES ('00000000-0000-4000-8000-000000000004',true);
INSERT INTO public.dealer_profiles VALUES ('00000000-0000-4000-8000-000000000003',false);
INSERT INTO public.dealer_shifts VALUES ('20000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000001','2026-03-01 18:00+03','2026-03-01 23:00+03',300);
INSERT INTO public.dealer_shifts VALUES ('20000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002','2026-07-01 18:00+03','2026-07-01 22:00+03',240);
