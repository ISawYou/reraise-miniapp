import { NextResponse } from "next/server";
import { readDealerShadowTable, ShadowFloorError } from "@/features/floor-shadow-staff";
export const runtime = "nodejs";
export async function GET(_request: Request, context: { params: Promise<{ sessionId: string }> }) { try { return NextResponse.json(await readDealerShadowTable((await context.params).sessionId)); } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Нет доступа к столу" }, { status: error instanceof ShadowFloorError ? error.status : 500 }); } }
