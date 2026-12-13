import { NextResponse } from "next/server";
import { listDealerShadowSessions, ShadowFloorError } from "@/features/floor-shadow-staff";
export const runtime = "nodejs";
export async function GET() { try { return NextResponse.json({ sessions: await listDealerShadowSessions() }); } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Нет доступа к столу" }, { status: error instanceof ShadowFloorError ? error.status : 500 }); } }
