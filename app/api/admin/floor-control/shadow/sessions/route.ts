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
    const body = await request.json().catch(() => null) as { permanentTenTableNumber?: unknown } | null;
    if (body?.permanentTenTableNumber !== undefined && (!Number.isInteger(body.permanentTenTableNumber) || Number(body.permanentTenTableNumber) < 1 || Number(body.permanentTenTableNumber) > 5)) {
      return NextResponse.json({ error: "Номер постоянного стола должен быть от 1 до 5" }, { status: 400 });
    }
    const idempotencyKey = request.headers.get("idempotency-key") ?? "";
    return NextResponse.json(await createShadowSession({ idempotencyKey, permanentTenTableNumber: body?.permanentTenTableNumber as number | undefined }), { status: 201 });
  } catch (error) { return failure(error); }
}
