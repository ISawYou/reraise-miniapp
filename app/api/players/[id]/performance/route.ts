import { NextResponse } from "next/server";
import {
  getPlayerPerformance,
  MAX_PLAYER_PERFORMANCE_RESULTS,
  PlayerPerformancePlayerNotFoundError,
} from "@/features/player-performance";
import { isUuid } from "@/lib/uuid";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ error: "Некорректный игрок" }, { status: 400 });

  const params = new URL(request.url).searchParams;
  const rawLimit = params.get("limit") ?? String(MAX_PLAYER_PERFORMANCE_RESULTS);
  const limit = Number(rawLimit);
  if (!/^\d+$/.test(rawLimit) || !Number.isSafeInteger(limit) || limit < 1 || limit > MAX_PLAYER_PERFORMANCE_RESULTS) {
    return NextResponse.json({ error: "Некорректный лимит" }, { status: 400 });
  }

  const rawSeasonId = params.get("seasonId");
  if (rawSeasonId !== null && !isUuid(rawSeasonId)) {
    return NextResponse.json({ error: "Некорректный сезон" }, { status: 400 });
  }

  try {
    return NextResponse.json(await getPlayerPerformance(id, {
      limit,
      ...(rawSeasonId ? { seasonId: rawSeasonId } : {}),
    }));
  } catch (error) {
    if (error instanceof PlayerPerformancePlayerNotFoundError) {
      return NextResponse.json({ error: "Игрок не найден" }, { status: 404 });
    }
    return NextResponse.json({ error: "Не удалось загрузить результаты игрока" }, { status: 500 });
  }
}
