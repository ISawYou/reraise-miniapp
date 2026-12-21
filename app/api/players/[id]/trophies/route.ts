import { NextResponse } from "next/server";
import { buildTournamentTrophyCollection, buildTournamentTrophyFormatStats, buildTournamentTrophySummary, TOURNAMENT_TROPHY_FORMATS } from "@/features/tournament-trophies";
import { resolveCanonicalPlayer } from "@/lib/canonical-player";
import { playerRepository, resultRepository } from "@/lib/repositories";
import { advent2026Repository } from "@/lib/repositories/advent-2026/PostgresAdvent2026Repository";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const player = await resolveCanonicalPlayer(await playerRepository.findById(id));
    if (!player) return NextResponse.json({ error: "Игрок не найден" }, { status: 404 });

    const formatSlug = new URL(request.url).searchParams.get("format");
    if (formatSlug) {
      const format = TOURNAMENT_TROPHY_FORMATS.find((item) => item.slug === formatSlug);
      if (!format) return NextResponse.json({ error: "Формат турнира не найден" }, { status: 400 });
      const [rows, playerCounts] = await Promise.all([
        resultRepository.findCompletedTournamentVictoriesByPlayerId(player.id, format.type),
        resultRepository.listCanonicalTournamentTrophyCounts(format.type),
      ]);
      return NextResponse.json({
        player: { id: player.id, display_name: player.display_name },
        ...buildTournamentTrophyCollection(rows),
        stats: buildTournamentTrophyFormatStats(playerCounts, player.id),
      });
    }

    const [counts, memorialAwards] = await Promise.all([
      resultRepository.countCompletedTournamentVictoriesByPlayerId(player.id),
      advent2026Repository.getGrantedMemorialAwards(player.id),
    ]);
    return NextResponse.json({ player: { id: player.id, display_name: player.display_name }, ...buildTournamentTrophySummary(counts), memorialAwards });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Не удалось загрузить трофеи" },
      { status: 500 },
    );
  }
}
