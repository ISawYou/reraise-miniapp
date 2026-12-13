import { NextResponse } from "next/server";
import { grantAdminShadowStaffAccess, ShadowFloorError } from "@/features/floor-shadow-staff";
export const runtime = "nodejs";
export async function POST(request: Request) { try { return NextResponse.json(await grantAdminShadowStaffAccess({ ...(await request.json()), idempotencyKey: request.headers.get("idempotency-key") ?? "" })); } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Не удалось выдать доступ", code: error instanceof ShadowFloorError ? error.code : "SHADOW_ERROR" }, { status: error instanceof ShadowFloorError ? error.status : 500 }); } }
