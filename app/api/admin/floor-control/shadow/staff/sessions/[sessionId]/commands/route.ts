import { NextResponse } from "next/server";
import { executeStaffShadowCommand, ShadowFloorError } from "@/features/floor-shadow-staff";
export const runtime = "nodejs";
export async function POST(request: Request, context: { params: Promise<{ sessionId: string }> }) { try { const body = await request.json(); return NextResponse.json(await executeStaffShadowCommand((await context.params).sessionId, request.headers.get("idempotency-key") ?? "", body)); } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Команда не выполнена", code: error instanceof ShadowFloorError ? error.code : "SHADOW_ERROR" }, { status: error instanceof ShadowFloorError ? error.status : 500 }); } }
