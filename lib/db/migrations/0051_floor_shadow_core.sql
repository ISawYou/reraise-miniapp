CREATE TABLE "floor_shadow_events" (
	"session_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"event_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" uuid NOT NULL,
	"command" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "floor_shadow_events_pk" PRIMARY KEY("session_id","sequence"),
	CONSTRAINT "floor_shadow_events_sequence_check" CHECK ("floor_shadow_events"."sequence" > 0)
);
--> statement-breakpoint
CREATE TABLE "floor_shadow_idempotency_receipts" (
	"session_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"idempotency_key" text NOT NULL,
	"command" text NOT NULL,
	"payload_hash" text NOT NULL,
	"response" jsonb NOT NULL,
	"event_sequence" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "floor_shadow_idempotency_receipts_pk" PRIMARY KEY("session_id","actor_id","idempotency_key"),
	CONSTRAINT "floor_shadow_receipts_key_check" CHECK (char_length("floor_shadow_idempotency_receipts"."idempotency_key") between 1 and 128),
	CONSTRAINT "floor_shadow_receipts_hash_check" CHECK ("floor_shadow_idempotency_receipts"."payload_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "floor_shadow_participants" (
	"session_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"participant_number" integer NOT NULL,
	"display_name" text NOT NULL,
	"arrived_at" timestamp with time zone,
	"arrival_sequence" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "floor_shadow_participants_pk" PRIMARY KEY("session_id","id"),
	CONSTRAINT "floor_shadow_participants_number_check" CHECK ("floor_shadow_participants"."participant_number" > 0),
	CONSTRAINT "floor_shadow_participants_name_check" CHECK (char_length("floor_shadow_participants"."display_name") between 1 and 60),
	CONSTRAINT "floor_shadow_participants_arrival_check" CHECK (("floor_shadow_participants"."arrived_at" is null) = ("floor_shadow_participants"."arrival_sequence" is null)),
	CONSTRAINT "floor_shadow_participants_arrival_sequence_check" CHECK ("floor_shadow_participants"."arrival_sequence" is null or "floor_shadow_participants"."arrival_sequence" > 0)
);
--> statement-breakpoint
CREATE TABLE "floor_shadow_placements" (
	"session_id" uuid NOT NULL,
	"participant_id" uuid NOT NULL,
	"state" text DEFAULT 'unseated' NOT NULL,
	"table_id" uuid,
	"seat_number" integer,
	"queue_number" integer,
	"queue_joined_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "floor_shadow_placements_pk" PRIMARY KEY("session_id","participant_id"),
	CONSTRAINT "floor_shadow_placements_state_check" CHECK (
    ("floor_shadow_placements"."state" = 'unseated' and "floor_shadow_placements"."table_id" is null and "floor_shadow_placements"."seat_number" is null and "floor_shadow_placements"."queue_joined_at" is null)
    or ("floor_shadow_placements"."state" = 'queued' and "floor_shadow_placements"."table_id" is null and "floor_shadow_placements"."seat_number" is null and "floor_shadow_placements"."queue_number" is not null and "floor_shadow_placements"."queue_joined_at" is not null)
    or ("floor_shadow_placements"."state" = 'seated' and "floor_shadow_placements"."table_id" is not null and "floor_shadow_placements"."seat_number" is not null and "floor_shadow_placements"."queue_joined_at" is null)
  ),
	CONSTRAINT "floor_shadow_placements_queue_number_check" CHECK ("floor_shadow_placements"."queue_number" is null or "floor_shadow_placements"."queue_number" > 0)
);
--> statement-breakpoint
CREATE TABLE "floor_shadow_seats" (
	"session_id" uuid NOT NULL,
	"table_id" uuid NOT NULL,
	"seat_number" integer NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	CONSTRAINT "floor_shadow_seats_pk" PRIMARY KEY("session_id","table_id","seat_number"),
	CONSTRAINT "floor_shadow_seats_number_check" CHECK ("floor_shadow_seats"."seat_number" between 1 and 10)
);
--> statement-breakpoint
CREATE TABLE "floor_shadow_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"creation_key" text NOT NULL,
	"creation_payload_hash" text NOT NULL,
	"permanent_ten_table_number" integer DEFAULT 1 NOT NULL,
	"next_table_number" integer DEFAULT 6 NOT NULL,
	"next_participant_number" integer DEFAULT 1 NOT NULL,
	"next_arrival_sequence" integer DEFAULT 1 NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "floor_shadow_sessions_status_check" CHECK ("floor_shadow_sessions"."status" in ('active', 'archived')),
	CONSTRAINT "floor_shadow_sessions_revision_check" CHECK ("floor_shadow_sessions"."revision" >= 0),
	CONSTRAINT "floor_shadow_sessions_creation_hash_check" CHECK ("floor_shadow_sessions"."creation_payload_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "floor_shadow_sessions_counters_check" CHECK ("floor_shadow_sessions"."permanent_ten_table_number" > 0 and "floor_shadow_sessions"."next_table_number" > 0 and "floor_shadow_sessions"."next_participant_number" > 0 and "floor_shadow_sessions"."next_arrival_sequence" > 0)
);
--> statement-breakpoint
CREATE TABLE "floor_shadow_tables" (
	"session_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"table_number" integer NOT NULL,
	"seat_limit" integer DEFAULT 9 NOT NULL,
	"is_permanent_ten" boolean DEFAULT false NOT NULL,
	"state" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "floor_shadow_tables_pk" PRIMARY KEY("session_id","id"),
	CONSTRAINT "floor_shadow_tables_number_check" CHECK ("floor_shadow_tables"."table_number" > 0),
	CONSTRAINT "floor_shadow_tables_seat_limit_check" CHECK ("floor_shadow_tables"."seat_limit" in (9, 10)),
	CONSTRAINT "floor_shadow_tables_permanent_ten_check" CHECK (not "floor_shadow_tables"."is_permanent_ten" or "floor_shadow_tables"."seat_limit" = 10),
	CONSTRAINT "floor_shadow_tables_state_check" CHECK ("floor_shadow_tables"."state" in ('open', 'closed'))
);
--> statement-breakpoint
ALTER TABLE "floor_shadow_events" ADD CONSTRAINT "floor_shadow_events_session_id_floor_shadow_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."floor_shadow_sessions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "floor_shadow_idempotency_receipts" ADD CONSTRAINT "floor_shadow_idempotency_receipts_session_id_floor_shadow_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."floor_shadow_sessions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "floor_shadow_idempotency_receipts" ADD CONSTRAINT "floor_shadow_receipts_event_fk" FOREIGN KEY ("session_id","event_sequence") REFERENCES "public"."floor_shadow_events"("session_id","sequence") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "floor_shadow_participants" ADD CONSTRAINT "floor_shadow_participants_session_id_floor_shadow_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."floor_shadow_sessions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "floor_shadow_placements" ADD CONSTRAINT "floor_shadow_placements_participant_fk" FOREIGN KEY ("session_id","participant_id") REFERENCES "public"."floor_shadow_participants"("session_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "floor_shadow_placements" ADD CONSTRAINT "floor_shadow_placements_seat_fk" FOREIGN KEY ("session_id","table_id","seat_number") REFERENCES "public"."floor_shadow_seats"("session_id","table_id","seat_number") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "floor_shadow_seats" ADD CONSTRAINT "floor_shadow_seats_table_fk" FOREIGN KEY ("session_id","table_id") REFERENCES "public"."floor_shadow_tables"("session_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "floor_shadow_tables" ADD CONSTRAINT "floor_shadow_tables_session_id_floor_shadow_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."floor_shadow_sessions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "floor_shadow_events_event_id_uk" ON "floor_shadow_events" USING btree ("session_id","event_id");--> statement-breakpoint
CREATE UNIQUE INDEX "floor_shadow_participants_number_uk" ON "floor_shadow_participants" USING btree ("session_id","participant_number");--> statement-breakpoint
CREATE UNIQUE INDEX "floor_shadow_participants_arrival_uk" ON "floor_shadow_participants" USING btree ("session_id","arrival_sequence") WHERE "arrival_sequence" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "floor_shadow_placements_queue_number_uk" ON "floor_shadow_placements" USING btree ("session_id","queue_number");--> statement-breakpoint
CREATE UNIQUE INDEX "floor_shadow_placements_active_seat_uk" ON "floor_shadow_placements" USING btree ("session_id","table_id","seat_number") WHERE "floor_shadow_placements"."state" = 'seated';--> statement-breakpoint
CREATE INDEX "floor_shadow_placements_queue_idx" ON "floor_shadow_placements" USING btree ("session_id","queue_number") WHERE "floor_shadow_placements"."state" = 'queued';--> statement-breakpoint
CREATE UNIQUE INDEX "floor_shadow_sessions_creation_receipt_uk" ON "floor_shadow_sessions" USING btree ("created_by","creation_key");--> statement-breakpoint
CREATE UNIQUE INDEX "floor_shadow_tables_number_uk" ON "floor_shadow_tables" USING btree ("session_id","table_number");
--> statement-breakpoint
CREATE UNIQUE INDEX "floor_shadow_tables_permanent_ten_uk" ON "floor_shadow_tables" USING btree ("session_id") WHERE "is_permanent_ten";--> statement-breakpoint
CREATE OR REPLACE FUNCTION floor_shadow_validate_permanent_table() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE configured_ten_table integer;
BEGIN
  SELECT permanent_ten_table_number INTO configured_ten_table FROM floor_shadow_sessions WHERE id = NEW.session_id;
  IF configured_ten_table IS NULL OR NEW.is_permanent_ten IS DISTINCT FROM (NEW.table_number = configured_ten_table) THEN
    RAISE EXCEPTION 'shadow permanent ten-seat table must match session configuration' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER floor_shadow_permanent_table_config_trg
BEFORE INSERT OR UPDATE OF table_number, is_permanent_ten ON floor_shadow_tables
FOR EACH ROW EXECUTE FUNCTION floor_shadow_validate_permanent_table();--> statement-breakpoint
--> statement-breakpoint
CREATE OR REPLACE FUNCTION floor_shadow_validate_placement() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  session_status text;
  participant_arrived timestamptz;
  table_state text;
  seat_enabled boolean;
BEGIN
  SELECT status INTO session_status FROM floor_shadow_sessions WHERE id = NEW.session_id;
  IF session_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'shadow session is not active' USING ERRCODE = '23514';
  END IF;
  SELECT arrived_at INTO participant_arrived FROM floor_shadow_participants
   WHERE session_id = NEW.session_id AND id = NEW.participant_id;
  IF NEW.state IN ('queued', 'seated') AND participant_arrived IS NULL THEN
    RAISE EXCEPTION 'participant must arrive before queue or seat' USING ERRCODE = '23514';
  END IF;
  IF NEW.state = 'seated' THEN
    SELECT t.state, s.enabled INTO table_state, seat_enabled
      FROM floor_shadow_tables t JOIN floor_shadow_seats s
        ON s.session_id=t.session_id AND s.table_id=t.id
     WHERE t.session_id=NEW.session_id AND t.id=NEW.table_id AND s.seat_number=NEW.seat_number;
    IF table_state IS DISTINCT FROM 'open' OR seat_enabled IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'seat is not enabled on an open table' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER floor_shadow_placement_validate_trg
BEFORE INSERT OR UPDATE ON floor_shadow_placements
FOR EACH ROW EXECUTE FUNCTION floor_shadow_validate_placement();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION floor_shadow_guard_seat_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  permanent_ten boolean;
BEGIN
  IF OLD.enabled AND NOT NEW.enabled THEN
    IF EXISTS (SELECT 1 FROM floor_shadow_placements p WHERE p.session_id=OLD.session_id AND p.table_id=OLD.table_id AND p.seat_number=OLD.seat_number AND p.state='seated') THEN
      RAISE EXCEPTION 'cannot disable an occupied seat' USING ERRCODE = '23514';
    END IF;
    SELECT is_permanent_ten INTO permanent_ten FROM floor_shadow_tables WHERE session_id=OLD.session_id AND id=OLD.table_id;
    IF OLD.seat_number=10 AND permanent_ten THEN
      RAISE EXCEPTION 'permanent tenth seat cannot be disabled' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER floor_shadow_seat_guard_trg
BEFORE UPDATE OF enabled ON floor_shadow_seats
FOR EACH ROW EXECUTE FUNCTION floor_shadow_guard_seat_update();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION floor_shadow_guard_table_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.state='open' AND NEW.state='closed' AND EXISTS (
    SELECT 1 FROM floor_shadow_placements p WHERE p.session_id=OLD.session_id AND p.table_id=OLD.id AND p.state='seated'
  ) THEN
    RAISE EXCEPTION 'cannot close an occupied table' USING ERRCODE = '23514';
  END IF;
  IF OLD.seat_limit=10 AND NEW.seat_limit=9 AND EXISTS (
    SELECT 1 FROM floor_shadow_placements p WHERE p.session_id=OLD.session_id AND p.table_id=OLD.id AND p.seat_number=10 AND p.state='seated'
  ) THEN
    RAISE EXCEPTION 'cannot shrink a table with an occupied tenth seat' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER floor_shadow_table_guard_trg
BEFORE UPDATE OF state, seat_limit ON floor_shadow_tables
FOR EACH ROW EXECUTE FUNCTION floor_shadow_guard_table_update();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION floor_shadow_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'shadow audit and receipts are append-only' USING ERRCODE = '23514';
END $$;
--> statement-breakpoint
CREATE TRIGGER floor_shadow_events_append_only_trg
BEFORE UPDATE OR DELETE ON floor_shadow_events
FOR EACH ROW EXECUTE FUNCTION floor_shadow_append_only();
--> statement-breakpoint
CREATE TRIGGER floor_shadow_receipts_append_only_trg
BEFORE UPDATE OR DELETE ON floor_shadow_idempotency_receipts
FOR EACH ROW EXECUTE FUNCTION floor_shadow_append_only();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION floor_shadow_session_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'shadow sessions are retained; archive instead of deleting' USING ERRCODE = '23514';
END $$;
--> statement-breakpoint
CREATE TRIGGER floor_shadow_session_no_delete_trg
BEFORE DELETE ON floor_shadow_sessions
FOR EACH ROW EXECUTE FUNCTION floor_shadow_session_no_delete();
