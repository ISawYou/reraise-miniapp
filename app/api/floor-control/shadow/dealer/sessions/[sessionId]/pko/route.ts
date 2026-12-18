import { NextResponse } from "next/server";
import { executeDealerShadowKnockout, readDealerShadowPkoContext, ShadowFloorError } from "@/features/floor-shadow-staff";

export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ sessionId: string }> }) {
  try {
    return NextResponse.json(await readDealerShadowPkoContext((await context.params).sessionId));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Не удалось загрузить KO-контекст", code: error instanceof ShadowFloorError ? error.code : "SHADOW_ERROR" }, { status: error instanceof ShadowFloorError ? error.status : 500 });
  }
}

export async function POST(request: Request, context: { params: Promise<{ sessionId: string }> }) {
  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || !Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 0 || !body.event || body.event.kind !== "knockout") {
      return NextResponse.json({ error: "Дилер может отправить только KO с актуальной версией стола" }, { status: 400 });
    }
    return NextResponse.json(await executeDealerShadowKnockout((await context.params).sessionId, request.headers.get("idempotency-key") ?? "", body));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "KO не записан", code: error instanceof ShadowFloorError ? error.code : "SHADOW_ERROR" }, { status: error instanceof ShadowFloorError ? error.status : 500 });
  }
}
