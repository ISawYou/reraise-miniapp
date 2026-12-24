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
  memorialAwardGranted: boolean("memorial_award_granted").notNull().default(false),
  redemptionCode: text("redemption_code"),
  status: text().notNull().default("available"),
  estimatedCost: integer("estimated_cost").notNull().default(0),
  usedAt: timestamp("used_at", { withTimezone: true }),
  usedBy: uuid("used_by").references(() => players.id, { onDelete: "restrict" }),
  expiredAt: timestamp("expired_at", { withTimezone: true }),
  openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
  // Physical redemption and Poker Clock accounting are separate durable
  // steps. A stack claim is marked pending in the same transaction that
  // consumes its code; a failed network call can then be retried without
  // issuing chips again. Ordinary gifts keep the not_required defaults.
  clockSyncStatus: text("clock_sync_status").notNull().default("not_required"),
  clockSyncMode: text("clock_sync_mode"),
  clockSyncError: text("clock_sync_error"),
  clockSyncedAt: timestamp("clock_synced_at", { withTimezone: true }),
}, (table) => [
  check("advent_2026_claims_day_check", sql`${table.day} BETWEEN 22 AND 30`),
  check("advent_2026_claims_status_check", sql`${table.status} IN ('available', 'used', 'expired')`),
  check("advent_2026_claims_estimated_cost_check", sql`${table.estimatedCost} >= 0`),
  check("advent_2026_claims_clock_sync_status_check", sql`${table.clockSyncStatus} IN ('not_required', 'pending', 'failed', 'synced')`),
  check("advent_2026_claims_clock_sync_mode_check", sql`${table.clockSyncMode} IS NULL OR ${table.clockSyncMode} IN ('apply', 'already_accounted')`),
  check("advent_2026_claims_clock_sync_shape_check", sql`(${table.clockSyncStatus} = 'not_required' AND ${table.clockSyncMode} IS NULL AND ${table.clockSyncedAt} IS NULL) OR (${table.clockSyncStatus} IN ('pending', 'failed') AND ${table.clockSyncMode} IS NOT NULL AND ${table.clockSyncedAt} IS NULL) OR (${table.clockSyncStatus} = 'synced' AND ${table.clockSyncMode} IS NOT NULL AND ${table.clockSyncedAt} IS NOT NULL)`),
  uniqueIndex("advent_2026_claims_player_day_key").on(table.playerId, table.day),
  uniqueIndex("advent_2026_claims_redemption_code_key").on(table.redemptionCode),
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
