import { NextResponse } from "next/server";
import { listAdminShadowStaffGrants, ShadowFloorError } from "@/features/floor-shadow-staff";
export const runtime = "nodejs";
export async function GET(_request: Request, context: { params: Promise<{ sessionId: string }> }) { try { return NextResponse.json({ grants: await listAdminShadowStaffGrants((await context.params).sessionId) }); } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Не удалось прочитать доступы" }, { status: error instanceof ShadowFloorError ? error.status : 500 }); } }
