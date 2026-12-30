import { boolean, check, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { players } from "./players";

// Exclusive, permanent award grants. Private preparations are stored separately
// in player_award_preparations and never appear in player profile queries.
export const playerAwards = pgTable("player_awards", {
  id: uuid().primaryKey().defaultRandom(),
  playerId: uuid("player_id").notNull().references(() => players.id, { onDelete: "restrict" }),
  awardKey: text("award_key").notNull(),
  recipientKey: text("recipient_key").notNull(),
  title: text().notNull(),
  nomination: text().notNull(),
  description: text().notNull(),
  location: text(),
  grantedAt: timestamp("granted_at", { withTimezone: true }).notNull().defaultNow(),
  grantedByPlayerId: uuid("granted_by_player_id").notNull().references(() => players.id, { onDelete: "restrict" }),
  acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
}, (table) => [
  uniqueIndex("player_awards_recipient_key_unique").on(table.recipientKey),
  uniqueIndex("player_awards_player_id_award_key_unique").on(table.playerId, table.awardKey),
  index("player_awards_player_id_idx").on(table.playerId),
  check("player_awards_award_key_length", sql`char_length(${table.awardKey}) BETWEEN 1 AND 100`),
  check("player_awards_recipient_key_length", sql`char_length(${table.recipientKey}) BETWEEN 1 AND 160`),
  check("player_awards_title_length", sql`char_length(${table.title}) BETWEEN 1 AND 160`),
  check("player_awards_nomination_length", sql`char_length(${table.nomination}) BETWEEN 1 AND 160`),
  check("player_awards_description_length", sql`char_length(${table.description}) BETWEEN 1 AND 1000`),
]);

// Imported award recipients are private preparation rows. They are never
// returned by player profile queries; only a Super Admin can read or change
// them through the guarded AWARDS API. A separate player_awards row is added
// only after an administrator confirms the actual ceremony grant.
export const playerAwardPreparations = pgTable("player_award_preparations", {
  id: uuid().primaryKey().defaultRandom(),
  awardYear: integer("award_year").notNull().default(2026),
  recipientKey: text("recipient_key").notNull(),
  recipientName: text("recipient_name").notNull(),
  awardKey: text("award_key").notNull(),
  title: text().notNull(),
  nomination: text().notNull(),
  description: text().notNull(),
  location: text(),
  matchedPlayerId: uuid("matched_player_id").references(() => players.id, { onDelete: "restrict" }),
  manualMatch: boolean("manual_match").notNull().default(false),
  matchedAt: timestamp("matched_at", { withTimezone: true }),
  matchedByPlayerId: uuid("matched_by_player_id").references(() => players.id, { onDelete: "restrict" }),
  preparedAt: timestamp("prepared_at", { withTimezone: true }).notNull().defaultNow(),
  preparedByPlayerId: uuid("prepared_by_player_id").notNull().references(() => players.id, { onDelete: "restrict" }),
}, (table) => [
  uniqueIndex("player_award_preparations_recipient_key_unique").on(table.recipientKey),
  index("player_award_preparations_matched_player_id_idx").on(table.matchedPlayerId),
  check("player_award_preparations_year_check", sql`${table.awardYear} = 2026`),
  check("player_award_preparations_award_key_check", sql`${table.awardKey} IN ('awards_2026_champion', 'awards_2026_laureate', 'awards_2026_ambassador', 'awards_2026_team')`),
  check("player_award_preparations_recipient_key_length", sql`char_length(${table.recipientKey}) BETWEEN 1 AND 160`),
  check("player_award_preparations_recipient_name_length", sql`char_length(${table.recipientName}) BETWEEN 1 AND 160`),
  check("player_award_preparations_title_length", sql`char_length(${table.title}) BETWEEN 1 AND 160`),
  check("player_award_preparations_nomination_length", sql`char_length(${table.nomination}) BETWEEN 1 AND 160`),
  check("player_award_preparations_description_length", sql`char_length(${table.description}) BETWEEN 1 AND 1000`),
]);
