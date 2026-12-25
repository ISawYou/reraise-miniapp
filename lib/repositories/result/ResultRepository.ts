import type { TournamentResult, TournamentType } from "@/types/domain";
import type { TournamentRow } from "@/types/database";

// Data-access boundary for `results` — final, settled tournament outcomes.
// Deliberately a thin CRUD surface: rating-point calculation
// (features/rating.ts), leaderboard aggregation (summing/sorting by
// player), and achievement-threshold decisions all stay exactly where they
// are today (features/tournaments.ts, features/achievements.ts,
// app/api/leaderboard/route.ts).
//
// Several methods embed a Supabase join (`players (...)` / `tournament:
// tournaments (...)`) exactly as today's queries do — splitting those into
// two separate queries plus an app-level join would change the number of
// round-trips this table sees, which is exactly the kind of behavior
// change this migration avoids.
export type ResultInsert = {
  tournament_id: string;
  player_id: string;
  season_id: string | null;
  place: number;
  reentries: number;
  knockouts: number;
  boss_knockouts?: number;
  mystery_bounty_points?: number;
  addons?: number;
  // See lib/db/schema/results.ts's freeReentries doc comment. Optional here
  // for the same type-level-flexibility reason as addons/boss_knockouts;
  // every real write path (features/tournaments.ts) provides it explicitly.
  free_reentries?: number;
  rating_points: number;
  // Rating Breakdown (see lib/db/schema/results.ts) -- optional here for the
  // same reason boss_knockouts/mystery_bounty_points/addons are: every real
  // write path always provides all five explicitly (features/tournaments.ts),
  // this is just type-level flexibility matching the rest of this shape, not
  // a signal that omitting them is a normal case. Nullable columns, so a
  // caller that genuinely doesn't have a value yet can pass `null` rather
  // than a guessed number/boolean.
  arrived?: boolean | null;
  participation_points?: number | null;
  knockout_points?: number | null;
  boss_bounty_points?: number | null;
  itm_points?: number | null;
  // CLUB DISCOUNTS (2026-09-27) -- see lib/db/schema/results.ts's
  // clubDiscountPercent doc comment for the freeze rule. Optional here for
  // the same type-level-flexibility reason as addons/boss_knockouts; the
  // real write path (features/tournaments.ts) always provides it
  // explicitly, computed via the freeze rule, never a live re-read.
  club_discount_percent?: number;
};

export type RatingPointsRow = {
  player_id: string;
  rating_points: number | null;
};

// One row per result, mirroring RatingPointsRow's shape — the caller sums
// these itself (see features/achievements.ts's rating_points handling),
// not a SQL-side aggregate.
export type KnockoutsRow = {
  player_id: string;
  knockouts: number;
};

// Boss knockouts only (results.boss_knockouts) -- a separate, non-overlapping
// counter from ordinary knockouts (see supportsTournamentBossKnockouts /
// Rating Engine, which already treat these as two distinct input fields, not
// a subset relationship). Same per-row, caller-sums shape as KnockoutsRow.
export type BossKnockoutsRow = {
  player_id: string;
  boss_knockouts: number;
};

// Marco Reus ("bubble"): the player's own place plus the arrived field
// size of that SAME tournament, for every tournament they attended.
// Deliberately data-only — field_size is a plain count (arrived = true
// rows for that tournament_id), not the rating-zone size itself. Turning
// field_size into a rating-zone boundary is business logic
// (getExpectedPrizePlaces, lib/tournament-helpers.ts) and stays in
// features/achievements.ts, not here — this type only carries the raw
// inputs that formula needs.
export type ArrivedPlacementRow = {
  tournament_id: string;
  place: number;
  field_size: number;
};

export function isEffectiveArrivedResult(row: {
  arrived: boolean | null;
  rating_points: number;
}): boolean {
  return row.arrived === true || (row.arrived === null && row.rating_points > 0);
}

// Mirrors getMyTournamentHistory's exact embedded select — the raw
// TournamentRow embed, not yet mapped to the Tournament domain type (that
// mapping is Tournament's, done by the caller).
export type ResultHistoryRow = {
  player_id: string;
  tournament_id: string;
  place: number;
  knockouts: number;
  boss_knockouts?: number;
  mystery_bounty_points: number;
  itm_points: number | null;
  field_size: number;
  reentries: number;
  rating_points: number;
  tournament: TournamentRow | null;
};

// A bounded read of completed results, ordered by tournament date + id.
export type ResultHistoryPage = { limit: number; offset: number };

// Canonical wins for the public tournament trophy collection. This is a
// read-only projection of completed result rows joined to their tournament;
// `place = 1` is the same persisted winner marker used by tournament results.
export type CompletedTournamentVictoryRow = {
  tournament_id: string;
  tournament_title: string;
  tournament_start_at: string;
  tournament_type: string;
};

export type CompletedTournamentVictoryCountRow = {
  tournament_type: string;
  count: number;
};

// One grouped row per canonical player, used only on a selected trophy
// format's detail screen. No individual result history crosses this boundary.
export type TournamentTrophyPlayerCountRow = {
  player_id: string;
  display_name: string;
  count: number;
};

// RERAISE Finance export (features/finance-export.ts) -- the minimal, raw
// per-result fields Finance's attendance/reentry/addon aggregation needs
// for one tournament. `arrived` stays tri-state on purpose (see
// isEffectiveArrivedResult above for a DIFFERENT, more lenient convention
// used elsewhere) -- Finance's own summarizeTournamentAttendance never
// treats NULL as false, and never reuses isEffectiveArrivedResult's
// rating-points fallback.
export type ResultAttendanceRow = {
  // Automatic free-re-entry analytical classification (owner/operator/
  // dealer/promo, see features/finance-export.ts::classifyFreeReentries)
  // needs to know WHOSE free_reentries these are -- role and per-tournament
  // dealer-shift lookups are both keyed on this.
  player_id: string;
  arrived: boolean | null;
  reentries: number;
  addons: number;
  // Actually-used free payment units for this player in this tournament
  // (despite the historical column name) -- NOT players.free_reentries_balance,
  // NOT the referral/Yandex reward system. Postgres has this NOT NULL with
  // a DEFAULT 0 (lib/db/schema/results.ts), so it can never genuinely be
  // NULL there; typed nullable here only because the Supabase
  // implementation has no such column at all and reports 0 defensively
  // (see SupabaseResultRepository.ts) -- summarizeTournamentAttendance
  // normalizes either case to 0, same convention as every other
  // legacy-nullable numeric field this row type already carries.
  free_reentries: number | null;
  // CLUB DISCOUNTS -- the FROZEN percent actually applied to this player's
  // paid participation in this tournament (see lib/db/schema/results.ts's
  // clubDiscountPercent doc comment). Reused for TWO purposes: (1)
  // features/finance-export.ts's playerDiscounts breakdown, (2)
  // features/tournaments.ts's freeze-preservation lookup before a
  // completion/correction re-write (both need "every existing row's
  // player_id + its frozen discount", which this query already provides
  // unfiltered). Same nullable-for-Supabase-parity convention as
  // free_reentries above -- normalized to 0 wherever it's consumed.
  club_discount_percent: number | null;
};

// Teams v1 (lib/team-scoring.ts) -- every result row's frozen
// rating_points, its own season_id, and its tournament's start_at. This is
// the ONE bulk read the team-scoring temporal attribution needs: no rating
// recomputation, no per-tournament fan-out, just the already-persisted
// facts plus the one extra timestamp (tournament.start_at) results itself
// doesn't carry. Not season-filtered -- callers slice by season_id
// in-memory (current season / archive season / all-time all read from this
// exact same bulk set, never a second query shape).
export type TeamScoringResultRow = {
  tournament_id: string;
  player_id: string;
  rating_points: number;
  season_id: string | null;
  tournament_start_at: string;
};

export type SeasonRecapResultRow = {
  tournament_id: string;
  tournament_title: string;
  tournament_start_at: string;
  tournament_type: string;
  player_id: string;
  display_name: string;
  place: number;
  reentries: number;
  knockouts: number;
  boss_knockouts: number;
  mystery_bounty_points: number;
  rating_points: number;
};

export type PlayerPerformanceSummaryRow = {
  tournament_count: number;
  wins: number;
  average_place: number | null;
  best_place: number | null;
  longest_top10_streak: number;
};

export type PlayerPerformanceResultRow = {
  tournament_id: string;
  tournament_title: string;
  tournament_start_at: string;
  place: number;
  participant_count: number;
  rating_points: number;
};

export interface ResultRepository {
  countByPlayerId(playerId: string): Promise<number>;
  // ITM ("in the money") is defined exclusively as itm_points > 0 (see
  // docs/RATING_BREAKDOWN_ANALYSIS.md) -- a plain count, not row-fetching,
  // since callers (features/achievements.ts) only ever need the number.
  // itm_points = 0 and itm_points IS NULL (not yet backfilled) both
  // correctly fall outside "> 0" by ordinary SQL comparison semantics, no
  // extra NULL-handling needed at the call site.
  countItmFinishesByPlayerId(playerId: string): Promise<number>;
  // Mirrors getPlayerAchievementStats' "wins" query: select("id") where
  // place=1, returned as-is so the caller keeps doing `.length` exactly
  // like before (not converted to a count query — that would be a
  // different query, not just a thinner wrapper).
  findWinIdsByPlayerId(playerId: string): Promise<{ id: string }[]>;
  findRatingPointsByPlayerId(playerId: string): Promise<RatingPointsRow[]>;
  findRatingPointsByTournamentId(tournamentId: string): Promise<RatingPointsRow[]>;
  findAttendanceByTournamentId(tournamentId: string): Promise<ResultAttendanceRow[]>;
  findRatingPointsBySeasonId(seasonId: string): Promise<RatingPointsRow[]>;
  findKnockoutsByPlayerId(playerId: string): Promise<KnockoutsRow[]>;
  findBossKnockoutsByPlayerId(playerId: string): Promise<BossKnockoutsRow[]>;
  // Tournament Streak: which completed tournaments this player actually
  // arrived to (arrived = true, per Rating Breakdown -- see
  // docs/RATING_BREAKDOWN_ANALYSIS.md), as a flat id list. The caller
  // (features/achievements.ts) cross-references this against
  // tournamentRepository.listCompleted()'s chronological order -- this
  // method only answers "did this player attend tournament X", not
  // ordering, which is TournamentRepository's job.
  findArrivedTournamentIdsByPlayerId(playerId: string): Promise<{ tournament_id: string }[]>;
  // Marco Reus — see ArrivedPlacementRow above.
  findArrivedPlacementsByPlayerId(playerId: string): Promise<ArrivedPlacementRow[]>;

  findByTournamentIdWithPlayer(tournamentId: string): Promise<TournamentResult[]>;
  // `tournament_id` -- additive, needed by
  // features/leaderboard.ts::getOfficialSeasonLeaderboardWithMovement to
  // reconstruct the season's standing as it stood immediately before the
  // most recent completed tournament's rows existed (excluding exactly
  // those rows from the same aggregation, never a second rating
  // calculation). getSeasonLeaderboard/getOfficialSeasonLeaderboard
  // themselves never read it -- purely additive, zero behavior change to
  // either.
  findWithPlayerBySeasonId(seasonId: string): Promise<
    Array<{
      player_id: string;
      tournament_id: string;
      rating_points: number | null;
      username: string | null;
      display_name: string;
      telegram_avatar_url: string | null;
      custom_avatar_url: string | null;
    }>
  >;
  // All-time leaderboard (features/leaderboard.ts::getAllTimeLeaderboard) --
  // every result row regardless of season_id, i.e. the player's raw frozen
  // historical rating_points summed across every completed tournament ever
  // played. Deliberately NOT season-filtered and deliberately NOT aware of
  // season_rating_exclusions ("Вне зачёта" is season-specific qualification,
  // not a historical erasure -- a player excluded from one season's official
  // standings keeps every point they earned in all-time totals).
  findAllTimeWithPlayer(): Promise<
    Array<{
      player_id: string;
      rating_points: number | null;
      username: string | null;
      display_name: string;
      telegram_avatar_url: string | null;
      custom_avatar_url: string | null;
    }>
  >;
  // Season Recap (features/season-recap.ts) -- every result row for
  // COMPLETED tournaments whose PERSISTED results.season_id matches, joined
  // with just enough tournament/player identity to build the recap. Never
  // reinterprets a tournament's season by date; never includes a
  // draft/open/closed tournament. Deliberately omits addons/free_reentries
  // (see lib/db/schema/results.ts -- both are honest 0 placeholders on
  // pre-existing rows, not verified historical facts) and every
  // rating-breakdown/PII column -- this is exactly the allowed-field set
  // for season records.
  findSeasonRecapRows(seasonId: string): Promise<SeasonRecapResultRow[]>;
  findHistoryWithTournamentByPlayerId(playerId: string, page?: ResultHistoryPage): Promise<ResultHistoryRow[]>;
  getPlayerPerformanceSummary(playerId: string, seasonId?: string): Promise<PlayerPerformanceSummaryRow>;
  findPlayerPerformanceResults(playerId: string, limit: number, seasonId?: string): Promise<PlayerPerformanceResultRow[]>;
  countCompletedTournamentVictoriesByPlayerId(playerId: string): Promise<CompletedTournamentVictoryCountRow[]>;
  findCompletedTournamentVictoriesByPlayerId(playerId: string, tournamentType?: string): Promise<CompletedTournamentVictoryRow[]>;
  listCanonicalTournamentTrophyCounts(tournamentType: TournamentType): Promise<TournamentTrophyPlayerCountRow[]>;
  sumHistoryKnockoutsByPlayerId(playerId: string): Promise<number>;
  findAllForTeamScoring(): Promise<TeamScoringResultRow[]>;

  // CLUB DISCOUNTS — targeted historical backfill (2026-09-28). Every
  // completed tournament this player has a result row for, with the
  // tournament's own start date and this row's CURRENTLY FROZEN
  // club_discount_percent — the exact facts
  // features/club-discount-backfill.ts's preview needs, and nothing else
  // (never place/rating/knockouts — this tool must never touch those).
  // Postgres-only for now, same as club_discount_percent itself (see
  // lib/db/schema/results.ts) — the Supabase implementation throws a
  // clear error rather than silently returning an empty/misleading result
  // for what is, on that provider, simply an unsupported operation.
  findClubDiscountHistoryByPlayerId(playerId: string): Promise<PlayerClubDiscountHistoryRow[]>;
  // Narrowly updates ONLY club_discount_percent on one already-existing
  // result row, identified by its own id (never a second lookup by
  // player+tournament, so there is no ambiguity about which row is being
  // changed). Never touches any other column — place, reentries, addons,
  // free_reentries, rating_points, arrived, etc. are all byte-for-byte
  // untouched. Idempotent by construction (a plain SQL SET, not a
  // toggle/increment).
  updateClubDiscountPercent(resultId: string, discountPercent: number): Promise<void>;

  deleteByTournamentId(tournamentId: string): Promise<void>;
  deleteByPlayerId(playerId: string): Promise<void>;
  insertMany(rows: ResultInsert[]): Promise<void>;
}

export type PlayerClubDiscountHistoryRow = {
  resultId: string;
  tournamentId: string;
  tournamentTitle: string;
  tournamentStartAt: Date;
  clubDiscountPercent: number;
};
