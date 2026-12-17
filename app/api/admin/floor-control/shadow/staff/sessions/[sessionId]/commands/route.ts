import { NextResponse } from "next/server";
import { executeStaffShadowCommand, ShadowFloorError } from "@/features/floor-shadow-staff";
export const runtime = "nodejs";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export async function POST(request: Request, context: { params: Promise<{ sessionId: string }> }) {
  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || !Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 0) {
      return NextResponse.json({ error: "Некорректная команда или версия сессии" }, { status: 400 });
    }
    if (body.command === "batch_move_plan") {
      if (!Array.isArray(body.moves) || body.moves.length < 1 || body.moves.length > 50 || body.moves.some((move: unknown) =>
        !move || typeof move !== "object" || !uuid.test(String((move as Record<string, unknown>).participantId ?? "")) ||
        !uuid.test(String((move as Record<string, unknown>).tableId ?? "")) ||
        !Number.isSafeInteger((move as Record<string, unknown>).seatNumber) || Number((move as Record<string, unknown>).seatNumber) < 1 || Number((move as Record<string, unknown>).seatNumber) > 10,
      ) || body.blindPositionConfirmed !== undefined && typeof body.blindPositionConfirmed !== "boolean") {
        return NextResponse.json({ error: "План пересадок содержит некорректные места или игроков" }, { status: 400 });
      }
    }
    return NextResponse.json(await executeStaffShadowCommand((await context.params).sessionId, request.headers.get("idempotency-key") ?? "", body));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Команда не выполнена", code: error instanceof ShadowFloorError ? error.code : "SHADOW_ERROR" }, { status: error instanceof ShadowFloorError ? error.status : 500 });
  }
}
