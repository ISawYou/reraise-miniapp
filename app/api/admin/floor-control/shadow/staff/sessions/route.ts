import { NextResponse } from "next/server";
import { listStaffShadowSessions, ShadowFloorError } from "@/features/floor-shadow-staff";
export const runtime = "nodejs";
export async function GET() { try { return NextResponse.json({ sessions: await listStaffShadowSessions(), mode: "SHADOW" }); } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Недоступны Shadow-сессии" }, { status: error instanceof ShadowFloorError ? error.status : 500 }); } }
