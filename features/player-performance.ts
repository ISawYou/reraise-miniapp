import "server-only";

import { resolveCanonicalPlayer } from "@/lib/canonical-player";
import { playerRepository, resultRepository } from "@/lib/repositories";

export const MAX_PLAYER_PERFORMANCE_RESULTS = 100;

export type PlayerPerformanceResponse = {
  player: { id: string; display_name: string };
  period: { type: "all-time" } | { type: "season"; season_id: string };
  summary: {
    tournament_count: number;
    wins: number;
    average_place: number | null;
    best_place: number | null;
    longest_top10_streak: number;
  };
  results: Array<{
    tournament_id: string;
    tournament_title: string;
    tournament_start_at: string;
    place: number;
    participant_count: number;
    rating_points: number;
  }>;
};

export class PlayerPerformancePlayerNotFoundError extends Error {}

export async function getPlayerPerformance(
  targetPlayerId: string,
  options: { limit: number; seasonId?: string }
): Promise<PlayerPerformanceResponse> {
  const rawPlayer = await playerRepository.findById(targetPlayerId);
  const player = await resolveCanonicalPlayer(rawPlayer);
  if (!player) throw new PlayerPerformancePlayerNotFoundError("Игрок не найден");

  const [summary, results] = await Promise.all([
    resultRepository.getPlayerPerformanceSummary(player.id, options.seasonId),
    resultRepository.findPlayerPerformanceResults(player.id, options.limit, options.seasonId),
  ]);

  return {
    player: { id: player.id, display_name: player.display_name },
    period: options.seasonId
      ? { type: "season", season_id: options.seasonId }
      : { type: "all-time" },
    summary,
    results,
  };
}
