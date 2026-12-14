import { pgTable, uuid, text, integer, boolean, numeric, timestamp, index, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { seasons } from "./seasons";

export const tournaments = pgTable("tournaments", {
  id: uuid().primaryKey().defaultRandom(),
  title: text().notNull(),
  description: text(),
  location: text(),
  googleSheetTabName: text("google_sheet_tab_name"),
  sourceMode: text("source_mode").notNull().default("POSTGRESQL"),

  startAt: timestamp("start_at", { withTimezone: true }).notNull(),
  maxPlayers: integer("max_players").notNull(),
  startingStack: integer("starting_stack"),
  lateRegistrationEndsAt: timestamp("late_registration_ends_at", { withTimezone: true }),

  status: text().notNull().default("draft"),
  kind: text().notNull().default("free"),
  tournamentType: text("tournament_type").notNull().default("classic"),

  // Rating Engine v2: which formula this tournament's results were/will be
  // computed with, frozen at completion time exactly like results.rating_points
  // itself. Defaults to "v2" for every tournament created from here on;
  // migration 0005 backfills every pre-existing row to "legacy" explicitly so
  // that re-opening/re-completing an old tournament keeps calling the
  // untouched legacy formula (features/rating.ts) instead of silently
  // picking up v2 math because the code changed underneath it.
  ratingFormulaVersion: text("rating_formula_version").notNull().default("v2"),
  // Separate from the engine implementation version. New rules remain
  // opt-in; all existing and newly created tournaments default to current.
  scoringRulesVersion: text("scoring_rules_version").notNull().default("current"),

  // Phoenix Rating Guarantee (spec §15) -- admin-set minimum floor for the tournament's
  // TOTAL rating pool (participation + placement). null = no guarantee, the
  // natural pool applies unchanged. Only meaningful for tournament_type =
  // "phoenix", but not DB-constrained to it -- enforced at the application layer
  // like every other type-conditional field in this schema.
  ratingGuarantee: integer("rating_guarantee"),

  // Boost Rating: multiplies ONLY placement (itm) points, never
  // participation. numeric(5,2) so 1.5/2.0 are stored exactly; mode
  // "number" so the app reads a JS number, not a string. 1 = no boost
  // (every pre-existing and every non-boost_rating tournament). Applied by
  // the engine for tournament_type = "boost_rating" only
  // (features/rating-v2.ts).
  placementPointsMultiplier: numeric("placement_points_multiplier", {
    precision: 5,
    scale: 2,
    mode: "number",
  })
    .notNull()
    .default(1),

  seasonId: uuid("season_id").references(() => seasons.id, { onDelete: "set null" }),

  // "Финал месяца" is a CREATE/EDIT UI preset, not a persisted
  // TournamentType -- it always writes tournament_type="classic" here,
  // with this flag as the one true signal for invite-only registration
  // (features/tournaments.ts) and the special Home/detail presentation.
  // Added by migration 0021_nifty_ironclad -- this column already exists
  // in production; this just brings the Drizzle schema in sync with it.
  isFinal: boolean("is_final").notNull().default(false),

  // Independent tournament axes. NULL on legacy rows preserves their
  // established behavior; new tournament creation writes explicit values.
  registrationMode: text("registration_mode").notNull().default("public"),
  ratingEnabled: boolean("rating_enabled"),
  maxReEntries: integer("max_reentries"),
  reentryFeeRub: integer("reentry_fee_rub"),

  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("tournaments_title_length", sql`char_length(${table.title}) BETWEEN 1 AND 200`),
  check("tournaments_source_mode",sql`${table.sourceMode} in ('LEGACY_GOOGLE_SHEETS','POSTGRESQL')`),
  check("tournaments_max_players_check", sql`${table.maxPlayers} > 0`),
  check("tournaments_registration_mode_check", sql`${table.registrationMode} IN ('public', 'invite_only')`),
  check("tournaments_max_reentries_check", sql`${table.maxReEntries} IS NULL OR ${table.maxReEntries} >= 0`),
  check("tournaments_reentry_fee_check", sql`${table.reentryFeeRub} IS NULL OR ${table.reentryFeeRub} >= 0`),
  check("tournaments_status_check", sql`${table.status} IN ('draft', 'open', 'closed', 'completed')`),
  check("tournaments_kind_check", sql`${table.kind} IN ('free', 'paid', 'cash')`),
  check(
    "tournaments_tournament_type_check",
    sql`${table.tournamentType} IN ('qualification_final', 'classic', 'phoenix', 'deep_stack', 'bounty', 'boss_bounty', 'win_the_button', 'mystery_bounty', 'crazy_pineapple', 'bomb_pot', 'boost_rating', 'free_roll', 'omaha_holdem_mix', 'progressive_knockout')`,
  ),
  check(
    "tournaments_rating_formula_version_check",
    sql`${table.ratingFormulaVersion} IN ('legacy', 'v2')`,
  ),
  check("tournaments_scoring_rules_version_check", sql`${table.scoringRulesVersion} IN ('current', 'bounty_rebalance_v1')`),
  check("tournaments_bounty_rebalance_type_check", sql`${table.scoringRulesVersion} = 'current' OR ${table.tournamentType} IN ('bounty', 'boss_bounty', 'progressive_knockout')`),
  check("tournaments_bounty_rebalance_v2_check", sql`${table.scoringRulesVersion} = 'current' OR ${table.ratingFormulaVersion} = 'v2'`),
  check(
    "tournaments_rating_guarantee_check",
    sql`${table.ratingGuarantee} IS NULL OR ${table.ratingGuarantee} >= 0`,
  ),
  check(
    "tournaments_placement_points_multiplier_check",
    sql`${table.placementPointsMultiplier} > 0`,
  ),

  // One duplicate pair collapsed (idx_tournaments_status / tournaments_status_idx
  // were byte-identical in the old schema — see audit section 5). The other
  // three single-column indexes (start_at, season_id, kind, tournament_type)
  // carry over unchanged; each serves a distinct Repository query
  // (listOpen/listCompleted order by start_at, findSeasonIdById-adjacent
  // lookups by season_id, etc).
  index("tournaments_status_idx").on(table.status),
  index("tournaments_start_at_idx").on(table.startAt),
  index("tournaments_season_id_idx").on(table.seasonId),
  index("tournaments_kind_idx").on(table.kind),
  index("tournaments_tournament_type_idx").on(table.tournamentType),
]);
