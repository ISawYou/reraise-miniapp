import "server-only";

import { getSupabaseServer } from "@/lib/database";
import type { TournamentResult, TournamentType } from "@/types/domain";
import type { TournamentRow } from "@/types/database";
import type {
  ResultRepository,
  ResultInsert,
  RatingPointsRow,
  KnockoutsRow,
  BossKnockoutsRow,
  ArrivedPlacementRow,
  ResultAttendanceRow,
  ResultHistoryRow,
  ResultHistoryPage,
  CompletedTournamentVictoryRow,
  CompletedTournamentVictoryCountRow,
  TournamentTrophyPlayerCountRow,
  SeasonRecapResultRow,
  TeamScoringResultRow,
  PlayerClubDiscountHistoryRow,
} from "./ResultRepository";

const CLUB_DISCOUNT_POSTGRES_ONLY_MESSAGE =
  "Скидка клуба (историческая заморозка) поддерживается только при DATABASE_PROVIDER=postgres — на Supabase колонки club_discount_percent не существует";

function flattenEmbedded<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) {
    return value[0] ?? null;
  }
  return value ?? null;
}

type PlayerNameJoin = { username: string | null; display_name: string };

type PlayerLeaderboardJoin = {
  username: string | null;
  display_name: string;
  telegram_avatar_url: string | null;
  custom_avatar_url: string | null;
};

// Current, active implementation — wraps the exact same Supabase queries
// that were previously spread across features/tournaments.ts,
// features/achievements.ts, features/admin.ts (cascading delete) and
// app/api/leaderboard/route.ts. No new behavior.
export class SupabaseResultRepository implements ResultRepository {
  async countCompletedTournamentVictoriesByPlayerId(playerId: string): Promise<CompletedTournamentVictoryCountRow[]> {
    const supabase = getSupabaseServer();
    const counts = new Map<string, number>();
    const pageSize = 1000;

    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await supabase
        .from("results")
        .select("tournament_id,tournament:tournaments!inner(tournament_type,status)")
        .eq("player_id", playerId)
        .eq("place", 1)
        .eq("tournament.status", "completed")
        .order("tournament_id", { ascending: true })
        .range(offset, offset + pageSize - 1);
      if (error) throw new Error(error.message);

      const rows = (data ?? []) as Array<{
        tournament: { tournament_type: string } | Array<{ tournament_type: string }> | null;
      }>;
      for (const row of rows) {
        const tournament = flattenEmbedded(row.tournament);
        if (tournament) counts.set(tournament.tournament_type, (counts.get(tournament.tournament_type) ?? 0) + 1);
      }
      if (rows.length < pageSize) {
        return Array.from(counts, ([tournament_type, count]) => ({ tournament_type, count }));
      }
    }
  }

  async findCompletedTournamentVictoriesByPlayerId(playerId: string, tournamentType?: string): Promise<CompletedTournamentVictoryRow[]> {
    const supabase = getSupabaseServer();
    const victories: CompletedTournamentVictoryRow[] = [];
    const pageSize = 1000;

    for (let offset = 0; ; offset += pageSize) {
      let query = supabase
        .from("results")
        .select("tournament_id,tournament:tournaments!inner(title,start_at,tournament_type,status)")
        .eq("player_id", playerId)
        .eq("place", 1)
        .eq("tournament.status", "completed");
      if (tournamentType) query = query.eq("tournament.tournament_type", tournamentType);
      const { data, error } = await query
        .order("tournament(start_at)", { ascending: false })
        .order("tournament_id", { ascending: false })
        .range(offset, offset + pageSize - 1);

      if (error) throw new Error(error.message);

      const rows = (data ?? []) as Array<{
        tournament_id: string;
        tournament: { title: string; start_at: string; tournament_type: string } | Array<{ title: string; start_at: string; tournament_type: string }> | null;
      }>;
      for (const row of rows) {
        const tournament = flattenEmbedded(row.tournament);
        if (!tournament) continue;
        victories.push({
          tournament_id: row.tournament_id,
          tournament_title: tournament.title,
          tournament_start_at: tournament.start_at,
          tournament_type: tournament.tournament_type,
        });
      }
      if (rows.length < pageSize) return victories;
    }
  }

  async listCanonicalTournamentTrophyCounts(tournamentType: TournamentType): Promise<TournamentTrophyPlayerCountRow[]> {
    void tournamentType;
    // The active product database is PostgreSQL. Supabase's PostgREST client
    // has no grouped aggregate here, and reading every historical win into
    // application memory would violate the bounded aggregate-query contract.
    throw new Error("Tournament trophy statistics require the PostgreSQL provider");
  }

  async countByPlayerId(playerId: string): Promise<number> {
    const supabase = getSupabaseServer();
    const { count, error } = await supabase
      .from("results")
      .select("*", { count: "exact", head: true })
      .eq("player_id", playerId);

    if (error) {
      throw new Error(error.message);
    }

    return count ?? 0;
  }

  async countItmFinishesByPlayerId(playerId: string): Promise<number> {
    const supabase = getSupabaseServer();
    const { count, error } = await supabase
      .from("results")
      .select("*", { count: "exact", head: true })
      .eq("player_id", playerId)
      .gt("itm_points", 0);

    if (error) {
      throw new Error(error.message);
    }

    return count ?? 0;
  }

  async findWinIdsByPlayerId(playerId: string): Promise<{ id: string }[]> {
    const supabase = getSupabaseServer();
    const { data, error } = await supabase
      .from("results")
      .select("id")
      .eq("player_id", playerId)
      .eq("place", 1);

    if (error) {
      throw new Error(error.message);
    }

    return (data ?? []) as { id: string }[];
  }

  async findRatingPointsByPlayerId(playerId: string): Promise<RatingPointsRow[]> {
    const supabase = getSupabaseServer();
    const { data, error } = await supabase
      .from("results")
      .select("rating_points")
      .eq("player_id", playerId);

    if (error) {
      throw new Error(error.message);
    }

    return (data ?? []).map((row: { rating_points: number | null }) => ({
      player_id: playerId,
      rating_points: row.rating_points,
    }));
  }

  async findKnockoutsByPlayerId(playerId: string): Promise<KnockoutsRow[]> {
    const supabase = getSupabaseServer();
    const { data, error } = await supabase
      .from("results")
      .select("knockouts")
      .eq("player_id", playerId);

    if (error) {
      throw new Error(error.message);
    }

    return (data ?? []).map((row: { knockouts: number }) => ({
      player_id: playerId,
      knockouts: row.knockouts,
    }));
  }

  async findBossKnockoutsByPlayerId(playerId: string): Promise<BossKnockoutsRow[]> {
    const supabase = getSupabaseServer();
    const { data, error } = await supabase
      .from("results")
      .select("boss_knockouts")
      .eq("player_id", playerId);

    if (error) {
      throw new Error(error.message);
    }

    return (data ?? []).map((row: { boss_knockouts: number | null }) => ({
      player_id: playerId,
      boss_knockouts: row.boss_knockouts ?? 0,
    }));
  }

  async findArrivedTournamentIdsByPlayerId(playerId: string): Promise<{ tournament_id: string }[]> {
    const supabase = getSupabaseServer();
    const { data, error } = await supabase
      .from("results")
      .select("tournament_id")
      .eq("player_id", playerId)
      .eq("arrived", true);

    if (error) {
      throw new Error(error.message);
    }

    return (data ?? []) as { tournament_id: string }[];
  }

  async findArrivedPlacementsByPlayerId(playerId: string): Promise<ArrivedPlacementRow[]> {
    const supabase = getSupabaseServer();

    // PostgREST has no correlated-subquery equivalent, so this is two
    // queries + a JS-side join instead of PostgresResultRepository's
    // single query: (1) the player's own arrived placements, (2) the
    // arrived field size of every tournament those placements touch,
    // counted client-side. field_size stays a plain count here too --
    // the rating-zone formula (getExpectedPrizePlaces) is applied by the
    // caller, not this repository (see ArrivedPlacementRow).
    const { data: ownRows, error: ownError } = await supabase
      .from("results")
      .select("tournament_id, place")
      .eq("player_id", playerId)
      .eq("arrived", true);

    if (ownError) {
      throw new Error(ownError.message);
    }

    const placements = (ownRows ?? []) as { tournament_id: string; place: number }[];
    if (placements.length === 0) {
      return [];
    }

    const tournamentIds = Array.from(new Set(placements.map((row) => row.tournament_id)));

    const { data: fieldRows, error: fieldError } = await supabase
      .from("results")
      .select("tournament_id")
      .eq("arrived", true)
      .in("tournament_id", tournamentIds);

    if (fieldError) {
      throw new Error(fieldError.message);
    }

    const fieldSizeByTournament = new Map<string, number>();
    for (const row of (fieldRows ?? []) as { tournament_id: string }[]) {
      fieldSizeByTournament.set(
        row.tournament_id,
        (fieldSizeByTournament.get(row.tournament_id) ?? 0) + 1
      );
    }

    return placements.map((row) => ({
      tournament_id: row.tournament_id,
      place: row.place,
      field_size: fieldSizeByTournament.get(row.tournament_id) ?? 0,
    }));
  }

  async findRatingPointsByTournamentId(tournamentId: string): Promise<RatingPointsRow[]> {
    const supabase = getSupabaseServer();
    const { data, error } = await supabase
      .from("results")
      .select("player_id, rating_points")
      .eq("tournament_id", tournamentId);

    if (error) {
      throw new Error(error.message);
    }

    return (data ?? []) as RatingPointsRow[];
  }

  async findAttendanceByTournamentId(tournamentId: string): Promise<ResultAttendanceRow[]> {
    const supabase = getSupabaseServer();
    const { data, error } = await supabase
      .from("results")
      .select("player_id, arrived, reentries, addons")
      .eq("tournament_id", tournamentId);

    if (error) {
      throw new Error(error.message);
    }

    // Free entry persistence is Postgres-only for now -- the Supabase
    // `results` table has no free_reentries column (see the identical note
    // on findHistoryWithTournamentByPlayerId below). Always 0 here, an
    // honest "not tracked on this provider" default, not a guess.
    //
    // club_discount_percent follows the EXACT same precedent: freezing a
    // per-tournament club discount is Postgres-only for now (see
    // insertMany below) -- always 0 here too, never a guess.
    return (data ?? []).map((row: Omit<ResultAttendanceRow, "free_reentries" | "club_discount_percent">) => ({
      ...row,
      free_reentries: 0,
      club_discount_percent: 0,
    }));
  }

  async findRatingPointsBySeasonId(seasonId: string): Promise<RatingPointsRow[]> {
    const supabase = getSupabaseServer();
    const { data, error } = await supabase
      .from("results")
      .select("player_id, rating_points")
      .eq("season_id", seasonId);

    if (error) {
      throw new Error(error.message);
    }

    return (data ?? []) as RatingPointsRow[];
  }

  async findByTournamentIdWithPlayer(tournamentId: string): Promise<TournamentResult[]> {
    const supabase = getSupabaseServer();
    const { data, error } = await supabase
      .from("results")
      .select(
        `
        player_id,
        place,
        knockouts,
        boss_knockouts,
        mystery_bounty_points,
        addons,
        reentries,
        rating_points,
        players (
          username,
          display_name
        )
      `
      )
      .eq("tournament_id", tournamentId)
      .order("place", { ascending: true });

    if (error) {
      throw new Error(error.message);
    }

    type ResultWithPlayerNameRow = {
      player_id: string;
      place: number;
      knockouts: number;
      boss_knockouts: number | null;
      mystery_bounty_points: number | null;
      addons: number | null;
      reentries: number;
      rating_points: number | null;
      players: PlayerNameJoin | PlayerNameJoin[] | null;
    };

    return (data ?? []).map((row: ResultWithPlayerNameRow) => {
      const player = flattenEmbedded(row.players);

      return {
        player_id: row.player_id,
        place: row.place,
        knockouts: row.knockouts,
        boss_knockouts: row.boss_knockouts ?? 0,
        mystery_bounty_points: row.mystery_bounty_points ?? 0,
        addons: row.addons ?? 0,
        // Free entry persistence is Postgres-only for now -- the Supabase
        // `results` table has no free_reentries column (this domain never
        // migrated it, unlike the Drizzle/Postgres schema -- see
        // lib/db/schema/results.ts). Always 0 here, an honest "not tracked
        // on this provider" default, not a guess.
        free_reentries: 0,
        reentries: row.reentries,
        rating_points: row.rating_points ?? 0,
        username: player?.username ?? null,
        display_name: player?.display_name ?? "Игрок",
      };
    });
  }

  async findWithPlayerBySeasonId(seasonId: string) {
    const supabase = getSupabaseServer();
    const { data, error } = await supabase
      .from("results")
      .select(
        `
        player_id,
        tournament_id,
        rating_points,
        players (
          username,
          display_name,
          telegram_avatar_url,
          custom_avatar_url
        )
      `
      )
      .eq("season_id", seasonId);

    if (error) {
      throw new Error(error.message);
    }

    type ResultWithPlayerLeaderboardRow = {
      player_id: string;
      tournament_id: string;
      rating_points: number | null;
      players: PlayerLeaderboardJoin | PlayerLeaderboardJoin[] | null;
    };

    return (data ?? []).map((row: ResultWithPlayerLeaderboardRow) => {
      const player = flattenEmbedded(row.players);

      return {
        player_id: row.player_id,
        tournament_id: row.tournament_id,
        rating_points: row.rating_points,
        username: player?.username ?? null,
        display_name: player?.display_name ?? "Игрок",
        telegram_avatar_url: player?.telegram_avatar_url ?? null,
        custom_avatar_url: player?.custom_avatar_url ?? null,
      };
    });
  }

  async findAllTimeWithPlayer() {
    const supabase = getSupabaseServer();
    const { data, error } = await supabase.from("results").select(
      `
        player_id,
        rating_points,
        players (
          username,
          display_name,
          telegram_avatar_url,
          custom_avatar_url
        )
      `
    );

    if (error) {
      throw new Error(error.message);
    }

    type ResultWithPlayerLeaderboardRow = {
      player_id: string;
      rating_points: number | null;
      players: PlayerLeaderboardJoin | PlayerLeaderboardJoin[] | null;
    };

    return (data ?? []).map((row: ResultWithPlayerLeaderboardRow) => {
      const player = flattenEmbedded(row.players);

      return {
        player_id: row.player_id,
        rating_points: row.rating_points,
        username: player?.username ?? null,
        display_name: player?.display_name ?? "Игрок",
        telegram_avatar_url: player?.telegram_avatar_url ?? null,
        custom_avatar_url: player?.custom_avatar_url ?? null,
      };
    });
  }

  // Teams v1 -- see TeamScoringResultRow's doc comment. Compile-completeness
  // implementation for the legacy Supabase path (CLAUDE.md: not a live
  // production target) -- same shape as PostgresResultRepository's, a
  // plain inner join via the embedded `tournament:` select already used
  // elsewhere in this file (see findByTournamentIdWithPlayer below).
  async findAllForTeamScoring(): Promise<TeamScoringResultRow[]> {
    const supabase = getSupabaseServer();
    const { data, error } = await supabase.from("results").select(
      `
        tournament_id,
        player_id,
        rating_points,
        season_id,
        tournament:tournaments!inner ( start_at )
      `
    );

    if (error) {
      throw new Error(error.message);
    }

    type TeamScoringJoinRow = {
      tournament_id: string;
      player_id: string;
      rating_points: number | null;
      season_id: string | null;
      tournament: { start_at: string } | { start_at: string }[] | null;
    };

    return (data ?? []).map((row: TeamScoringJoinRow) => {
      const tournament = flattenEmbedded(row.tournament);
      return {
        tournament_id: row.tournament_id,
        player_id: row.player_id,
        rating_points: row.rating_points ?? 0,
        season_id: row.season_id,
        tournament_start_at: tournament?.start_at ?? "",
      };
    });
  }

  async findSeasonRecapRows(seasonId: string): Promise<SeasonRecapResultRow[]> {
    const supabase = getSupabaseServer();
    // !inner forces the join to also act as a filter -- lets .eq() below
    // constrain on the joined tournament's own status column.
    const { data, error } = await supabase
      .from("results")
      .select(
        `
        place,
        reentries,
        knockouts,
        boss_knockouts,
        mystery_bounty_points,
        rating_points,
        player_id,
        players ( display_name ),
        tournaments!inner ( id, title, start_at, tournament_type, status )
      `
      )
      .eq("season_id", seasonId)
      .eq("tournaments.status", "completed");

    if (error) {
      throw new Error(error.message);
    }

    type RecapJoinRow = {
      place: number;
      reentries: number;
      knockouts: number;
      boss_knockouts: number;
      mystery_bounty_points: number;
      rating_points: number;
      player_id: string;
      players: { display_name: string } | { display_name: string }[] | null;
      tournaments:
        | { id: string; title: string; start_at: string; tournament_type: string }
        | { id: string; title: string; start_at: string; tournament_type: string }[]
        | null;
    };

    return ((data ?? []) as RecapJoinRow[]).map((row) => {
      const player = flattenEmbedded(row.players);
      const tournament = flattenEmbedded(row.tournaments);
      return {
        tournament_id: tournament?.id ?? "",
        tournament_title: tournament?.title ?? "",
        tournament_start_at: tournament?.start_at ?? "",
        tournament_type: tournament?.tournament_type ?? "",
        player_id: row.player_id,
        display_name: player?.display_name ?? "Игрок",
        place: row.place,
        reentries: row.reentries,
        knockouts: row.knockouts,
        boss_knockouts: row.boss_knockouts,
        mystery_bounty_points: row.mystery_bounty_points,
        rating_points: row.rating_points,
      };
    });
  }

  async sumHistoryKnockoutsByPlayerId(playerId: string): Promise<number> {
    const supabase = getSupabaseServer();
    let total = 0;
    // Legacy provider: avoid the default PostgREST 1000-row cap without
    // downloading full historical tournament payloads for the KPI.
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase.from("results")
        .select("knockouts,tournament:tournaments!inner(id)")
        .eq("player_id", playerId).order("id").range(offset, offset + 999);
      if (error) throw new Error(error.message);
      total += (data ?? []).reduce((sum, row) => sum + (row.knockouts ?? 0), 0);
      if ((data ?? []).length < 1000) return total;
    }
  }

  async findHistoryWithTournamentByPlayerId(playerId: string, page?: ResultHistoryPage): Promise<ResultHistoryRow[]> {
    const supabase = getSupabaseServer();
    let query = supabase
      .from("results")
      .select(
        `
        player_id,
        tournament_id,
        place,
        knockouts,
        boss_knockouts,
        mystery_bounty_points,
        itm_points,
        reentries,
        rating_points,
        tournament:tournaments${page ? "!inner" : ""} (*)
      `
      )
      .eq("player_id", playerId);

    query = page
      ? query.eq("tournament.status", "completed")
          .order("tournament(start_at)", { ascending: false })
          .order("tournament_id", { ascending: false })
          .range(page.offset, page.offset + page.limit - 1)
      : query.order("created_at", { ascending: false });
    const { data, error } = await query;

    if (error) {
      throw new Error(error.message);
    }

    type ResultWithTournamentRow = {
      player_id: string;
      tournament_id: string;
      place: number;
      knockouts: number;
      boss_knockouts: number | null;
      mystery_bounty_points: number | null;
      itm_points: number | null;
      reentries: number;
      rating_points: number | null;
      tournament: TournamentRow | TournamentRow[] | null;
    };

    const historyRows = (data ?? []).map((row: ResultWithTournamentRow) => ({
      player_id: row.player_id,
      tournament_id: row.tournament_id,
      place: row.place,
      knockouts: row.knockouts,
      boss_knockouts: row.boss_knockouts ?? 0,
      mystery_bounty_points: row.mystery_bounty_points ?? 0,
      itm_points: row.itm_points ?? null,
      field_size: 0,
      reentries: row.reentries,
      rating_points: row.rating_points ?? 0,
      tournament: flattenEmbedded(row.tournament),
    }));

    const tournamentIds = Array.from(new Set(historyRows.map((row) => row.tournament_id)));
    if (tournamentIds.length === 0) return historyRows;

    const fieldSizes = new Map<string, number>();
    for (let offset = 0; ; offset += 1000) {
      const { data: arrivedRows, error: arrivedError } = await supabase
        .from("results").select("tournament_id")
        .in("tournament_id", tournamentIds).eq("arrived", true)
        .order("id").range(offset, offset + 999);
      if (arrivedError) throw new Error(arrivedError.message);
      for (const row of arrivedRows ?? []) {
        fieldSizes.set(row.tournament_id, (fieldSizes.get(row.tournament_id) ?? 0) + 1);
      }
      if ((arrivedRows ?? []).length < 1000) break;
    }

    return historyRows.map((row) => ({
      ...row,
      field_size: fieldSizes.get(row.tournament_id) ?? 0,
    }));
  }

  // Postgres-only (see ResultRepository.ts's doc comment) — throws rather
  // than returning an empty/misleading result, since this is a WRITE-
  // adjacent admin tool where silence could be mistaken for "nothing to
  // backfill" instead of "unsupported on this provider".
  async findClubDiscountHistoryByPlayerId(_playerId: string): Promise<PlayerClubDiscountHistoryRow[]> {
    throw new Error(CLUB_DISCOUNT_POSTGRES_ONLY_MESSAGE);
  }

  async updateClubDiscountPercent(_resultId: string, _discountPercent: number): Promise<void> {
    throw new Error(CLUB_DISCOUNT_POSTGRES_ONLY_MESSAGE);
  }

  async deleteByTournamentId(tournamentId: string): Promise<void> {
    const supabase = getSupabaseServer();
    const { error } = await supabase
      .from("results")
      .delete()
      .eq("tournament_id", tournamentId);

    if (error) {
      throw new Error(error.message);
    }
  }

  async deleteByPlayerId(playerId: string): Promise<void> {
    const supabase = getSupabaseServer();
    const { error } = await supabase
      .from("results")
      .delete()
      .eq("player_id", playerId);

    if (error) {
      throw new Error(`Ошибка удаления results: ${error.message}`);
    }
  }

  async insertMany(rows: ResultInsert[]): Promise<void> {
    const supabase = getSupabaseServer();
    // free_reentries is stripped -- the Supabase `results` table has no
    // such column (see findByTournamentIdWithPlayer's doc comment above);
    // sending it would error on an unrecognized column. club_discount_percent
    // is stripped for the same reason -- freezing a per-tournament club
    // discount is Postgres-only for now (see findAttendanceByTournamentId
    // above for the matching read-side default).
    const supabaseRows = rows.map((row) => {
      const supabaseRow: Partial<ResultInsert> = { ...row };
      delete supabaseRow.free_reentries;
      delete supabaseRow.club_discount_percent;
      return supabaseRow;
    });
    const { error } = await supabase.from("results").insert(supabaseRows);

    if (error) {
      // { cause: error } preserves PostgrestError's `code`/`details` so
      // lib/db/postgres-error.ts can recognize a unique-violation
      // regardless of DATABASE_PROVIDER, instead of only working for the
      // Postgres/Drizzle path.
      throw new Error(error.message, { cause: error });
    }
  }
}
