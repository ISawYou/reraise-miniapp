import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/** Isolated synthetic floor simulator. No tournament/player/registration FKs. */
export const floorShadowSessions = pgTable("floor_shadow_sessions", {
  id: uuid().primaryKey().defaultRandom(),
  status: text().notNull().default("active"),
  revision: integer().notNull().default(0),
  creationKey: text("creation_key").notNull(),
  creationPayloadHash: text("creation_payload_hash").notNull(),
  permanentTenTableNumber: integer("permanent_ten_table_number").notNull().default(1),
  nextTableNumber: integer("next_table_number").notNull().default(6),
  nextParticipantNumber: integer("next_participant_number").notNull().default(1),
  nextArrivalSequence: integer("next_arrival_sequence").notNull().default(1),
  createdBy: uuid("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check("floor_shadow_sessions_status_check", sql`${t.status} in ('active', 'archived')`),
  check("floor_shadow_sessions_revision_check", sql`${t.revision} >= 0`),
  check("floor_shadow_sessions_creation_hash_check", sql`${t.creationPayloadHash} ~ '^[0-9a-f]{64}$'`),
  check("floor_shadow_sessions_counters_check", sql`${t.permanentTenTableNumber} > 0 and ${t.nextTableNumber} > 0 and ${t.nextParticipantNumber} > 0 and ${t.nextArrivalSequence} > 0`),
  uniqueIndex("floor_shadow_sessions_creation_receipt_uk").on(t.createdBy, t.creationKey),
]);

export const floorShadowTables = pgTable("floor_shadow_tables", {
  sessionId: uuid("session_id").notNull().references(() => floorShadowSessions.id, { onDelete: "restrict" }),
  id: uuid().notNull().defaultRandom(),
  tableNumber: integer("table_number").notNull(),
  seatLimit: integer("seat_limit").notNull().default(9),
  isPermanentTen: boolean("is_permanent_ten").notNull().default(false),
  state: text().notNull().default("open"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.sessionId, t.id], name: "floor_shadow_tables_pk" }),
  uniqueIndex("floor_shadow_tables_number_uk").on(t.sessionId, t.tableNumber),
  uniqueIndex("floor_shadow_tables_permanent_ten_uk").on(t.sessionId).where(sql`${t.isPermanentTen}`),
  check("floor_shadow_tables_number_check", sql`${t.tableNumber} > 0`),
  check("floor_shadow_tables_seat_limit_check", sql`${t.seatLimit} in (9, 10)`),
  check("floor_shadow_tables_permanent_ten_check", sql`not ${t.isPermanentTen} or ${t.seatLimit} = 10`),
  check("floor_shadow_tables_state_check", sql`${t.state} in ('open', 'closed')`),
]);

export const floorShadowSeats = pgTable("floor_shadow_seats", {
  sessionId: uuid("session_id").notNull(),
  tableId: uuid("table_id").notNull(),
  seatNumber: integer("seat_number").notNull(),
  enabled: boolean().notNull().default(true),
}, (t) => [
  primaryKey({ columns: [t.sessionId, t.tableId, t.seatNumber], name: "floor_shadow_seats_pk" }),
  foreignKey({ name: "floor_shadow_seats_table_fk", columns: [t.sessionId, t.tableId], foreignColumns: [floorShadowTables.sessionId, floorShadowTables.id] }).onDelete("restrict"),
  check("floor_shadow_seats_number_check", sql`${t.seatNumber} between 1 and 10`),
]);

export const floorShadowParticipants = pgTable("floor_shadow_participants", {
  sessionId: uuid("session_id").notNull().references(() => floorShadowSessions.id, { onDelete: "restrict" }),
  id: uuid().notNull().defaultRandom(),
  participantNumber: integer("participant_number").notNull(),
  displayName: text("display_name").notNull(),
  arrivedAt: timestamp("arrived_at", { withTimezone: true }),
  arrivalSequence: integer("arrival_sequence"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.sessionId, t.id], name: "floor_shadow_participants_pk" }),
  uniqueIndex("floor_shadow_participants_number_uk").on(t.sessionId, t.participantNumber),
  uniqueIndex("floor_shadow_participants_arrival_uk").on(t.sessionId, t.arrivalSequence).where(sql`${t.arrivalSequence} is not null`),
  check("floor_shadow_participants_number_check", sql`${t.participantNumber} > 0`),
  check("floor_shadow_participants_name_check", sql`char_length(${t.displayName}) between 1 and 60`),
  check("floor_shadow_participants_arrival_check", sql`(${t.arrivedAt} is null) = (${t.arrivalSequence} is null)`),
  check("floor_shadow_participants_arrival_sequence_check", sql`${t.arrivalSequence} is null or ${t.arrivalSequence} > 0`),
]);

/** One current row makes seated and queued mutually exclusive by construction. */
export const floorShadowPlacements = pgTable("floor_shadow_placements", {
  sessionId: uuid("session_id").notNull(),
  participantId: uuid("participant_id").notNull(),
  state: text().notNull().default("unseated"),
  tableId: uuid("table_id"),
  seatNumber: integer("seat_number"),
  queueNumber: integer("queue_number"),
  queueJoinedAt: timestamp("queue_joined_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.sessionId, t.participantId], name: "floor_shadow_placements_pk" }),
  foreignKey({ name: "floor_shadow_placements_participant_fk", columns: [t.sessionId, t.participantId], foreignColumns: [floorShadowParticipants.sessionId, floorShadowParticipants.id] }).onDelete("restrict"),
  foreignKey({ name: "floor_shadow_placements_seat_fk", columns: [t.sessionId, t.tableId, t.seatNumber], foreignColumns: [floorShadowSeats.sessionId, floorShadowSeats.tableId, floorShadowSeats.seatNumber] }).onDelete("restrict"),
  uniqueIndex("floor_shadow_placements_queue_number_uk").on(t.sessionId, t.queueNumber),
  uniqueIndex("floor_shadow_placements_active_seat_uk").on(t.sessionId, t.tableId, t.seatNumber).where(sql`${t.state} = 'seated'`),
  index("floor_shadow_placements_queue_idx").on(t.sessionId, t.queueNumber).where(sql`${t.state} = 'queued'`),
  check("floor_shadow_placements_state_check", sql`
    (${t.state} = 'unseated' and ${t.tableId} is null and ${t.seatNumber} is null and ${t.queueJoinedAt} is null)
    or (${t.state} = 'queued' and ${t.tableId} is null and ${t.seatNumber} is null and ${t.queueNumber} is not null and ${t.queueJoinedAt} is not null)
    or (${t.state} = 'seated' and ${t.tableId} is not null and ${t.seatNumber} is not null and ${t.queueJoinedAt} is null)
  `),
  check("floor_shadow_placements_queue_number_check", sql`${t.queueNumber} is null or ${t.queueNumber} > 0`),
]);

export const floorShadowEvents = pgTable("floor_shadow_events", {
  sessionId: uuid("session_id").notNull().references(() => floorShadowSessions.id, { onDelete: "restrict" }),
  sequence: integer().notNull(),
  eventId: uuid("event_id").notNull().defaultRandom(),
  actorId: uuid("actor_id").notNull(),
  command: text().notNull(),
  payload: jsonb().notNull().$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.sessionId, t.sequence], name: "floor_shadow_events_pk" }),
  uniqueIndex("floor_shadow_events_event_id_uk").on(t.sessionId, t.eventId),
  check("floor_shadow_events_sequence_check", sql`${t.sequence} > 0`),
]);

export const floorShadowIdempotencyReceipts = pgTable("floor_shadow_idempotency_receipts", {
  sessionId: uuid("session_id").notNull().references(() => floorShadowSessions.id, { onDelete: "restrict" }),
  actorId: uuid("actor_id").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  command: text().notNull(),
  payloadHash: text("payload_hash").notNull(),
  response: jsonb().notNull().$type<Record<string, unknown>>(),
  eventSequence: integer("event_sequence").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.sessionId, t.actorId, t.idempotencyKey], name: "floor_shadow_idempotency_receipts_pk" }),
  foreignKey({ name: "floor_shadow_receipts_event_fk", columns: [t.sessionId, t.eventSequence], foreignColumns: [floorShadowEvents.sessionId, floorShadowEvents.sequence] }).onDelete("restrict"),
  check("floor_shadow_receipts_key_check", sql`char_length(${t.idempotencyKey}) between 1 and 128`),
  check("floor_shadow_receipts_hash_check", sql`${t.payloadHash} ~ '^[0-9a-f]{64}$'`),
]);
