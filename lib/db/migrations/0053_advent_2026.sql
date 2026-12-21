CREATE TABLE "advent_2026_admin_audit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" uuid NOT NULL,
	"action" text NOT NULL,
	"before_state" jsonb,
	"after_state" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "advent_2026_claims" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"player_id" uuid NOT NULL,
	"day" integer NOT NULL,
	"reward_snapshot" jsonb NOT NULL,
	"reward_granted" boolean DEFAULT true NOT NULL,
	"memorial_award_granted" boolean DEFAULT false NOT NULL,
	"redemption_code" text,
	"status" text DEFAULT 'available' NOT NULL,
	"estimated_cost" integer DEFAULT 0 NOT NULL,
	"used_at" timestamp with time zone,
	"used_by" uuid,
	"expired_at" timestamp with time zone,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "advent_2026_claims_day_check" CHECK ("advent_2026_claims"."day" BETWEEN 22 AND 30),
	CONSTRAINT "advent_2026_claims_status_check" CHECK ("advent_2026_claims"."status" IN ('available', 'used', 'expired')),
	CONSTRAINT "advent_2026_claims_estimated_cost_check" CHECK ("advent_2026_claims"."estimated_cost" >= 0)
);
--> statement-breakpoint
ALTER TABLE "advent_2026_admin_audit" ADD CONSTRAINT "advent_2026_admin_audit_actor_id_players_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."players"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advent_2026_claims" ADD CONSTRAINT "advent_2026_claims_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advent_2026_claims" ADD CONSTRAINT "advent_2026_claims_used_by_players_id_fk" FOREIGN KEY ("used_by") REFERENCES "public"."players"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "advent_2026_admin_audit_created_idx" ON "advent_2026_admin_audit" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "advent_2026_claims_player_day_key" ON "advent_2026_claims" USING btree ("player_id","day");--> statement-breakpoint
CREATE UNIQUE INDEX "advent_2026_claims_redemption_code_key" ON "advent_2026_claims" USING btree ("redemption_code");--> statement-breakpoint
CREATE INDEX "advent_2026_claims_player_opened_idx" ON "advent_2026_claims" USING btree ("player_id","opened_at");--> statement-breakpoint
