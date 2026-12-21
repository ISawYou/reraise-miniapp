import { pgTable, uuid, integer, text, jsonb, boolean, timestamp, uniqueIndex, index, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { players } from "./players";

// One immutable receipt per player and door. The gift snapshot is the issued
// object itself, so later content edits cannot rewrite a player's award.
export const advent2026Claims = pgTable("advent_2026_claims", {
  id: uuid().primaryKey().defaultRandom(),
  playerId: uuid("player_id").notNull().references(() => players.id, { onDelete: "cascade" }),
  day: integer().notNull(),
  rewardSnapshot: jsonb("reward_snapshot").notNull(),
  rewardGranted: boolean("reward_granted").notNull().default(true),
  openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("advent_2026_claims_day_check", sql`${table.day} BETWEEN 23 AND 30`),
  uniqueIndex("advent_2026_claims_player_day_key").on(table.playerId, table.day),
  index("advent_2026_claims_player_opened_idx").on(table.playerId, table.openedAt),
]);

// Small, explicit administrative change history, separate from player claims.
export const advent2026AdminAudit = pgTable("advent_2026_admin_audit", {
  id: uuid().primaryKey().defaultRandom(),
  actorId: uuid("actor_id").notNull().references(() => players.id, { onDelete: "restrict" }),
  action: text().notNull(),
  beforeState: jsonb("before_state"),
  afterState: jsonb("after_state").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("advent_2026_admin_audit_created_idx").on(table.createdAt)]);
