import { NextResponse } from "next/server";
import { readShadowSession, ShadowFloorError } from "@/features/floor-shadow";

export const runtime = "nodejs";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(_request: Request, context: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await context.params;
    if (!uuid.test(sessionId)) return NextResponse.json({ error: "Некорректная shadow-сессия" }, { status: 400 });
    return NextResponse.json(await readShadowSession(sessionId));
  } catch (error) {
    if (error instanceof ShadowFloorError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: "Не удалось загрузить тестовую сессию" }, { status: 500 });
  }
}
