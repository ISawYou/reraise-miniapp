CREATE TABLE "tournament_scoring_rule_transitions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tournament_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"from_version" text NOT NULL,
	"to_version" text NOT NULL,
	"expected_start_at" timestamp with time zone NOT NULL,
	"transaction_id" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tournament_scoring_rule_transitions_versions_check" CHECK ("tournament_scoring_rule_transitions"."from_version" = 'current' and "tournament_scoring_rule_transitions"."to_version" = 'bounty_rebalance_v1')
);
--> statement-breakpoint
ALTER TABLE "tournament_scoring_rule_transitions" ADD CONSTRAINT "tournament_scoring_rule_transitions_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament_scoring_rule_transitions" ADD CONSTRAINT "tournament_scoring_rule_transitions_actor_id_players_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."players"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tournament_scoring_rule_transitions_tournament_id_uk" ON "tournament_scoring_rule_transitions" USING btree ("tournament_id");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.prevent_scoring_rule_transition_audit_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Scoring rule transition audit is immutable' USING ERRCODE = '23514';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER tournament_scoring_rule_transition_audit_immutable
BEFORE UPDATE OR DELETE ON public.tournament_scoring_rule_transitions
FOR EACH ROW EXECUTE FUNCTION public.prevent_scoring_rule_transition_audit_mutation();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.guard_tournament_scoring_rules_version() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.scoring_rules_version IS DISTINCT FROM OLD.scoring_rules_version THEN
    IF OLD.scoring_rules_version <> 'current'
       OR NEW.scoring_rules_version <> 'bounty_rebalance_v1'
       OR OLD.tournament_type NOT IN ('bounty', 'boss_bounty', 'progressive_knockout')
       OR OLD.rating_formula_version <> 'v2'
       OR OLD.source_mode <> 'POSTGRESQL'
       OR OLD.status <> 'open'
       OR OLD.start_at <= clock_timestamp()
       OR (to_jsonb(NEW) - 'scoring_rules_version') IS DISTINCT FROM (to_jsonb(OLD) - 'scoring_rules_version')
       OR NOT EXISTS (
         SELECT 1
         FROM public.tournament_scoring_rule_transitions a
         JOIN public.players p ON p.id = a.actor_id
         WHERE a.tournament_id = OLD.id
           AND a.from_version = OLD.scoring_rules_version
           AND a.to_version = NEW.scoring_rules_version
           AND a.expected_start_at = OLD.start_at
           AND a.transaction_id = txid_current()
           AND p.role = 'admin'
           AND p.is_blocked = false
       )
       OR EXISTS (SELECT 1 FROM public.tournament_late_registration s WHERE s.tournament_id = OLD.id)
       OR EXISTS (SELECT 1 FROM public.results r WHERE r.tournament_id = OLD.id)
       OR EXISTS (SELECT 1 FROM public.tournament_attendance a WHERE a.tournament_id = OLD.id)
       OR EXISTS (SELECT 1 FROM public.tournament_live_entries e WHERE e.tournament_id = OLD.id)
       OR EXISTS (SELECT 1 FROM public.tournament_player_eliminations e WHERE e.tournament_id = OLD.id)
       OR EXISTS (SELECT 1 FROM public.tournament_rebuy_state r WHERE r.tournament_id = OLD.id)
       OR EXISTS (SELECT 1 FROM public.tournament_pko_events e WHERE e.tournament_id = OLD.id)
       OR EXISTS (SELECT 1 FROM public.staff_tournament_live_edits e WHERE e.tournament_id = OLD.id)
       OR EXISTS (
         SELECT 1 FROM public.tournament_operations o
         WHERE o.tournament_id = OLD.id
           AND (o.free_reentries IS NOT NULL OR o.knockouts IS NOT NULL OR o.boss_knockouts IS NOT NULL
             OR o.mystery_points IS NOT NULL OR o.mystery_envelopes_won IS NOT NULL OR o.place IS NOT NULL)
       )
       OR EXISTS (
         SELECT 1 FROM public.tournament_operation_audit a
         WHERE a.tournament_id = OLD.id
           AND a.after ?| ARRAY['free_reentries','knockouts','boss_knockouts','mystery_points','mystery_envelopes_won','place']
       ) THEN
      RAISE EXCEPTION 'Scoring rules can only transition through an audited pre-game admin operation'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
