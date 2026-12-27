CREATE OR REPLACE FUNCTION public.grant_reraise_2026_collectible()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.merged_into_player_id IS NULL
     AND NEW.created_at < TIMESTAMPTZ '2026-12-31 21:00:00+00' THEN
    INSERT INTO public.player_achievements (
      player_id,
      achievement_code,
      current_value,
      completed_at,
      updated_at
    ) VALUES (
      NEW.id,
      'reraise_2026',
      1,
      statement_timestamp(),
      statement_timestamp()
    )
    ON CONFLICT (player_id, achievement_code) DO UPDATE
      SET current_value = GREATEST(public.player_achievements.current_value, EXCLUDED.current_value),
          completed_at = COALESCE(public.player_achievements.completed_at, EXCLUDED.completed_at),
          updated_at = statement_timestamp();
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint

CREATE TRIGGER players_grant_reraise_2026_collectible
AFTER INSERT ON public.players
FOR EACH ROW
EXECUTE FUNCTION public.grant_reraise_2026_collectible();--> statement-breakpoint

INSERT INTO public.player_achievements (
  player_id,
  achievement_code,
  current_value,
  completed_at,
  updated_at
)
SELECT
  player.id,
  'reraise_2026',
  1,
  statement_timestamp(),
  statement_timestamp()
FROM public.players AS player
WHERE player.merged_into_player_id IS NULL
  AND player.created_at < TIMESTAMPTZ '2026-12-31 21:00:00+00'
ON CONFLICT (player_id, achievement_code) DO UPDATE
  SET current_value = GREATEST(public.player_achievements.current_value, EXCLUDED.current_value),
      completed_at = COALESCE(public.player_achievements.completed_at, EXCLUDED.completed_at),
      updated_at = statement_timestamp();
