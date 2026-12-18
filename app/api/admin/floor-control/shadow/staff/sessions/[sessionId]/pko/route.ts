import { NextResponse } from "next/server";
import { executeStaffShadowPkoEvent, readStaffShadowPkoLedger, ShadowFloorError } from "@/features/floor-shadow-staff";

export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ sessionId: string }> }) {
  try {
    return NextResponse.json(await readStaffShadowPkoLedger((await context.params).sessionId));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Не удалось загрузить синтетический PKO-журнал", code: error instanceof ShadowFloorError ? error.code : "SHADOW_ERROR" }, { status: error instanceof ShadowFloorError ? error.status : 500 });
  }
}

export async function POST(request: Request, context: { params: Promise<{ sessionId: string }> }) {
  try {
    const body = await request.json();
    return NextResponse.json(await executeStaffShadowPkoEvent((await context.params).sessionId, request.headers.get("idempotency-key") ?? "", body));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "PKO-событие не сохранено", code: error instanceof ShadowFloorError ? error.code : "SHADOW_ERROR" }, { status: error instanceof ShadowFloorError ? error.status : 500 });
  }
}
