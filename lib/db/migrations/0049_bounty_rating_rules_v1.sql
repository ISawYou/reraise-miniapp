ALTER TABLE "tournaments" ADD COLUMN "scoring_rules_version" text DEFAULT 'current' NOT NULL;--> statement-breakpoint
ALTER TABLE "tournament_late_registration" ADD COLUMN "scoring_rules_version" text DEFAULT 'current' NOT NULL;--> statement-breakpoint
ALTER TABLE "tournaments" ADD CONSTRAINT "tournaments_scoring_rules_version_check" CHECK ("tournaments"."scoring_rules_version" IN ('current', 'bounty_rebalance_v1'));--> statement-breakpoint
ALTER TABLE "tournaments" ADD CONSTRAINT "tournaments_bounty_rebalance_type_check" CHECK ("tournaments"."scoring_rules_version" = 'current' OR "tournaments"."tournament_type" IN ('bounty', 'boss_bounty', 'progressive_knockout'));--> statement-breakpoint
ALTER TABLE "tournaments" ADD CONSTRAINT "tournaments_bounty_rebalance_v2_check" CHECK ("tournaments"."scoring_rules_version" = 'current' OR "tournaments"."rating_formula_version" = 'v2');--> statement-breakpoint
ALTER TABLE "tournament_late_registration" ADD CONSTRAINT "tournament_late_registration_scoring_rules_check" CHECK ("tournament_late_registration"."scoring_rules_version" IN ('current', 'bounty_rebalance_v1'));
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.guard_tournament_scoring_rules_version() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.scoring_rules_version IS DISTINCT FROM OLD.scoring_rules_version
     AND (EXISTS (SELECT 1 FROM public.registrations r WHERE r.tournament_id = OLD.id)
       OR EXISTS (SELECT 1 FROM public.tournament_late_registration s WHERE s.tournament_id = OLD.id)
       OR EXISTS (SELECT 1 FROM public.tournament_pko_events e WHERE e.tournament_id = OLD.id)) THEN
    RAISE EXCEPTION 'Scoring rules version is immutable after registration or snapshot' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER tournaments_scoring_rules_version_guard
BEFORE UPDATE OF scoring_rules_version ON public.tournaments
FOR EACH ROW EXECUTE FUNCTION public.guard_tournament_scoring_rules_version();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.guard_late_registration_scoring_version() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.tournaments t
    WHERE t.id = NEW.tournament_id AND t.scoring_rules_version = NEW.scoring_rules_version
  ) THEN
    RAISE EXCEPTION 'Late Registration scoring version must match tournament rules' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER tournament_late_registration_scoring_version_guard
BEFORE INSERT OR UPDATE OF scoring_rules_version ON public.tournament_late_registration
FOR EACH ROW EXECUTE FUNCTION public.guard_late_registration_scoring_version();
