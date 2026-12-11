import { pgTable, uuid, text, timestamp, bigint, uniqueIndex, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { tournaments } from "./tournaments";
import { players } from "./players";

/** Immutable audit record authorizing one pre-game scoring-version transition. */
export const tournamentScoringRuleTransitions = pgTable("tournament_scoring_rule_transitions", {
  id: uuid().primaryKey().defaultRandom(),
  tournamentId: uuid("tournament_id").notNull().references(() => tournaments.id, { onDelete: "restrict" }),
  actorId: uuid("actor_id").notNull().references(() => players.id, { onDelete: "restrict" }),
  fromVersion: text("from_version").notNull(),
  toVersion: text("to_version").notNull(),
  expectedStartAt: timestamp("expected_start_at", { withTimezone: true }).notNull(),
  transactionId: bigint("transaction_id", { mode: "bigint" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("tournament_scoring_rule_transitions_tournament_id_uk").on(table.tournamentId),
  check("tournament_scoring_rule_transitions_versions_check", sql`${table.fromVersion} = 'current' and ${table.toVersion} = 'bounty_rebalance_v1'`),
]);
