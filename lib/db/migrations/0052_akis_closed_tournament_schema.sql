CREATE TABLE "tournament_invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tournament_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"invited_by" uuid NOT NULL,
	"response_deadline" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"invited_at" timestamp with time zone DEFAULT now() NOT NULL,
	"responded_at" timestamp with time zone,
	CONSTRAINT "tournament_invitation_status_check" CHECK ("tournament_invitations"."status" IN ('pending', 'confirmed', 'declined', 'expired', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "tournaments" ADD COLUMN "registration_mode" text DEFAULT 'public' NOT NULL;--> statement-breakpoint
ALTER TABLE "tournaments" ADD COLUMN "rating_enabled" boolean;--> statement-breakpoint
ALTER TABLE "tournaments" ADD COLUMN "max_reentries" integer;--> statement-breakpoint
ALTER TABLE "tournaments" ADD COLUMN "reentry_fee_rub" integer;--> statement-breakpoint
ALTER TABLE "tournament_invitations" ADD CONSTRAINT "tournament_invitations_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament_invitations" ADD CONSTRAINT "tournament_invitations_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament_invitations" ADD CONSTRAINT "tournament_invitations_invited_by_players_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tournament_invitation_tournament_status_idx" ON "tournament_invitations" USING btree ("tournament_id","status");--> statement-breakpoint
CREATE INDEX "tournament_invitation_player_status_idx" ON "tournament_invitations" USING btree ("player_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "tournament_invitation_active_player_key" ON "tournament_invitations" USING btree ("tournament_id","player_id") WHERE "tournament_invitations"."status" IN ('pending', 'confirmed');--> statement-breakpoint
ALTER TABLE "tournaments" ADD CONSTRAINT "tournaments_registration_mode_check" CHECK ("tournaments"."registration_mode" IN ('public', 'invite_only'));--> statement-breakpoint
ALTER TABLE "tournaments" ADD CONSTRAINT "tournaments_max_reentries_check" CHECK ("tournaments"."max_reentries" IS NULL OR "tournaments"."max_reentries" >= 0);--> statement-breakpoint
ALTER TABLE "tournaments" ADD CONSTRAINT "tournaments_reentry_fee_check" CHECK ("tournaments"."reentry_fee_rub" IS NULL OR "tournaments"."reentry_fee_rub" >= 0);