ALTER TABLE "tournament_pko_events" DROP CONSTRAINT "tournament_pko_events_payload_check";--> statement-breakpoint
ALTER TABLE "tournament_pko_events" ADD CONSTRAINT "tournament_pko_events_payload_check" CHECK (jsonb_typeof("tournament_pko_events"."event_data") = 'object'
    AND "tournament_pko_events"."event_data"->>'eventId' = "tournament_pko_events"."event_id"
    AND "tournament_pko_events"."event_data"->>'kind' IN ('entry', 'knockout', 'void_knockout', 'finish', 'void_finish', 'correct_knockouts'));