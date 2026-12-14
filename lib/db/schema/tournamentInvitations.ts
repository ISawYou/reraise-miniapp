import { pgTable, uuid, text, timestamp, uniqueIndex, index, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { players } from "./players";
import { tournaments } from "./tournaments";

/** General closed-tournament invitations; qualification invitations remain separate. */
export const tournamentInvitations = pgTable("tournament_invitations", {
  id: uuid().primaryKey().defaultRandom(),
  tournamentId: uuid("tournament_id").notNull().references(() => tournaments.id, { onDelete: "cascade" }),
  playerId: uuid("player_id").notNull().references(() => players.id, { onDelete: "cascade" }),
  invitedBy: uuid("invited_by").notNull().references(() => players.id),
  responseDeadline: timestamp("response_deadline", { withTimezone: true }).notNull(),
  status: text().notNull().default("pending"),
  invitedAt: timestamp("invited_at", { withTimezone: true }).notNull().defaultNow(),
  respondedAt: timestamp("responded_at", { withTimezone: true }),
}, (table) => [
  check("tournament_invitation_status_check", sql`${table.status} IN ('pending', 'confirmed', 'declined', 'expired', 'cancelled')`),
  index("tournament_invitation_tournament_status_idx").on(table.tournamentId, table.status),
  index("tournament_invitation_player_status_idx").on(table.playerId, table.status),
  uniqueIndex("tournament_invitation_active_player_key")
    .on(table.tournamentId, table.playerId)
    .where(sql`${table.status} IN ('pending', 'confirmed')`),
]);
