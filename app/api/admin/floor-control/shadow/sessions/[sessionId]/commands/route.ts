import { NextResponse } from "next/server";
import { executeShadowCommand, type ShadowCommand, ShadowFloorError } from "@/features/floor-shadow";

export const runtime = "nodejs";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const names = new Set(["add_participant", "simulate_arrival", "queue_participant", "seat_participant", "seat_next", "move_participant", "swap_participants", "release_seat", "add_table", "set_table_state", "set_tenth_seat", "archive_session"]);
const validId = (value: unknown) => typeof value === "string" && uuid.test(value);
const validSeat = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 1 && Number(value) <= 10;

function validate(body: unknown): body is ShadowCommand {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  if (typeof b.command !== "string" || !names.has(b.command) || !Number.isSafeInteger(b.expectedRevision) || Number(b.expectedRevision) < 0) return false;
  switch (b.command) {
    case "add_participant": case "add_table": case "archive_session": return true;
    case "simulate_arrival": case "queue_participant": case "release_seat": return validId(b.participantId);
    case "seat_participant": case "move_participant": return validId(b.participantId) && validId(b.tableId) && validSeat(b.seatNumber);
    case "seat_next": return validId(b.tableId) && validSeat(b.seatNumber);
    case "swap_participants": return validId(b.participantA) && validId(b.participantB);
    case "set_table_state": return validId(b.tableId) && (b.state === "open" || b.state === "closed");
    case "set_tenth_seat": return validId(b.tableId) && typeof b.enabled === "boolean";
    default: return false;
  }
}

export async function POST(request: Request, context: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await context.params;
    if (!validId(sessionId)) return NextResponse.json({ error: "Некорректная shadow-сессия" }, { status: 400 });
    const body = await request.json().catch(() => null);
    if (!validate(body)) return NextResponse.json({ error: "Некорректная команда или параметры" }, { status: 400 });
    const idempotencyKey = request.headers.get("idempotency-key") ?? "";
    return NextResponse.json(await executeShadowCommand(sessionId, idempotencyKey, body));
  } catch (error) {
    if (error instanceof ShadowFloorError) return NextResponse.json({ code: error.code, error: error.message }, { status: error.status });
    return NextResponse.json({ error: "Не удалось выполнить команду shadow-сессии" }, { status: 500 });
  }
}
