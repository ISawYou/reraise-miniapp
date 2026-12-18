import { NextResponse } from "next/server";
import { createShadowSession, isShadowFloorEnabled, listShadowSessions, ShadowFloorError } from "@/features/floor-shadow";

export const runtime = "nodejs";

function failure(error: unknown) {
  if (error instanceof ShadowFloorError) return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json({ error: "Не удалось выполнить действие Shadow Floor" }, { status: 500 });
}

export async function GET() {
  try {
    if (!isShadowFloorEnabled()) return NextResponse.json({ error: "Shadow Floor Control выключен" }, { status: 404 });
    return NextResponse.json({ sessions: await listShadowSessions(), mode: "SHADOW" });
  } catch (error) { return failure(error); }
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null) as { permanentTenTableNumber?: unknown; preparedTableCount?: unknown; tournamentName?: unknown; tournamentStartsAt?: unknown; startingStack?: unknown } | null;
    if (!body || typeof body.tournamentName !== "string" || !body.tournamentName.trim() || body.tournamentName.trim().length > 120) return NextResponse.json({ error: "Укажите название синтетического турнира (до 120 символов)" }, { status: 400 });
    if (!Number.isInteger(body.preparedTableCount) || Number(body.preparedTableCount) < 1 || Number(body.preparedTableCount) > 5) return NextResponse.json({ error: "Подготовьте от 1 до 5 начальных столов" }, { status: 400 });
    if (body.tournamentStartsAt !== null && (typeof body.tournamentStartsAt !== "string" || !Number.isFinite(Date.parse(body.tournamentStartsAt)) || new Date(body.tournamentStartsAt).toISOString() !== body.tournamentStartsAt)) return NextResponse.json({ error: "Укажите корректные дату и время турнира" }, { status: 400 });
    if (body.startingStack !== undefined && (typeof body.startingStack !== "number" || !Number.isSafeInteger(body.startingStack) || body.startingStack < 0 || body.startingStack > 1_000_000_000)) return NextResponse.json({ error: "Некорректный стартовый стек" }, { status: 400 });
    if (body?.permanentTenTableNumber !== undefined && (!Number.isInteger(body.permanentTenTableNumber) || Number(body.permanentTenTableNumber) < 1 || Number(body.permanentTenTableNumber) > 5)) {
      return NextResponse.json({ error: "Номер постоянного стола должен быть от 1 до 5" }, { status: 400 });
    }
    const idempotencyKey = request.headers.get("idempotency-key") ?? "";
    return NextResponse.json(await createShadowSession({
      idempotencyKey,
      permanentTenTableNumber: body.permanentTenTableNumber as number | undefined,
      preparedTableCount: Number(body.preparedTableCount),
      tournamentName: body.tournamentName,
      tournamentStartsAt: body.tournamentStartsAt as string | null,
      startingStack: body.startingStack as number | undefined,
    }), { status: 201 });
  } catch (error) { return failure(error); }
}
