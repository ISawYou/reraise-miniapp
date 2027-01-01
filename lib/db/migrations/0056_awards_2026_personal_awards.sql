CREATE TABLE "player_award_preparations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"award_year" integer DEFAULT 2026 NOT NULL,
	"recipient_key" text NOT NULL,
	"recipient_name" text NOT NULL,
	"award_key" text NOT NULL,
	"title" text NOT NULL,
	"nomination" text NOT NULL,
	"description" text NOT NULL,
	"location" text,
	"matched_player_id" uuid,
	"manual_match" boolean DEFAULT false NOT NULL,
	"matched_at" timestamp with time zone,
	"matched_by_player_id" uuid,
	"prepared_at" timestamp with time zone DEFAULT now() NOT NULL,
	"prepared_by_player_id" uuid NOT NULL,
	CONSTRAINT "player_award_preparations_year_check" CHECK ("player_award_preparations"."award_year" = 2026),
	CONSTRAINT "player_award_preparations_award_key_check" CHECK ("player_award_preparations"."award_key" IN ('awards_2026_champion', 'awards_2026_laureate', 'awards_2026_ambassador', 'awards_2026_team')),
	CONSTRAINT "player_award_preparations_recipient_key_length" CHECK (char_length("player_award_preparations"."recipient_key") BETWEEN 1 AND 160),
	CONSTRAINT "player_award_preparations_recipient_name_length" CHECK (char_length("player_award_preparations"."recipient_name") BETWEEN 1 AND 160),
	CONSTRAINT "player_award_preparations_title_length" CHECK (char_length("player_award_preparations"."title") BETWEEN 1 AND 160),
	CONSTRAINT "player_award_preparations_nomination_length" CHECK (char_length("player_award_preparations"."nomination") BETWEEN 1 AND 160),
	CONSTRAINT "player_award_preparations_description_length" CHECK (char_length("player_award_preparations"."description") BETWEEN 1 AND 1000)
);
--> statement-breakpoint
CREATE TABLE "player_awards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"player_id" uuid NOT NULL,
	"award_key" text NOT NULL,
	"recipient_key" text NOT NULL,
	"title" text NOT NULL,
	"nomination" text NOT NULL,
	"description" text NOT NULL,
	"location" text,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"granted_by_player_id" uuid NOT NULL,
	"acknowledged_at" timestamp with time zone,
	CONSTRAINT "player_awards_award_key_length" CHECK (char_length("player_awards"."award_key") BETWEEN 1 AND 100),
	CONSTRAINT "player_awards_recipient_key_length" CHECK (char_length("player_awards"."recipient_key") BETWEEN 1 AND 160),
	CONSTRAINT "player_awards_title_length" CHECK (char_length("player_awards"."title") BETWEEN 1 AND 160),
	CONSTRAINT "player_awards_nomination_length" CHECK (char_length("player_awards"."nomination") BETWEEN 1 AND 160),
	CONSTRAINT "player_awards_description_length" CHECK (char_length("player_awards"."description") BETWEEN 1 AND 1000)
);
--> statement-breakpoint
ALTER TABLE "player_award_preparations" ADD CONSTRAINT "player_award_preparations_matched_player_id_players_id_fk" FOREIGN KEY ("matched_player_id") REFERENCES "public"."players"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_award_preparations" ADD CONSTRAINT "player_award_preparations_matched_by_player_id_players_id_fk" FOREIGN KEY ("matched_by_player_id") REFERENCES "public"."players"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_award_preparations" ADD CONSTRAINT "player_award_preparations_prepared_by_player_id_players_id_fk" FOREIGN KEY ("prepared_by_player_id") REFERENCES "public"."players"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_awards" ADD CONSTRAINT "player_awards_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_awards" ADD CONSTRAINT "player_awards_granted_by_player_id_players_id_fk" FOREIGN KEY ("granted_by_player_id") REFERENCES "public"."players"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "player_award_preparations_recipient_key_unique" ON "player_award_preparations" USING btree ("recipient_key");--> statement-breakpoint
CREATE INDEX "player_award_preparations_matched_player_id_idx" ON "player_award_preparations" USING btree ("matched_player_id");--> statement-breakpoint
CREATE UNIQUE INDEX "player_awards_recipient_key_unique" ON "player_awards" USING btree ("recipient_key");--> statement-breakpoint
CREATE UNIQUE INDEX "player_awards_player_id_award_key_unique" ON "player_awards" USING btree ("player_id","award_key");--> statement-breakpoint
CREATE INDEX "player_awards_player_id_idx" ON "player_awards" USING btree ("player_id");
