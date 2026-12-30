import { NextResponse } from "next/server";
import {
  Awards2026Error,
  getAwards2026AdminPreview,
  grantPreparedAwards2026,
  importAwards2026Recipients,
  previewAwards2026Import,
  searchAwards2026Players,
  setManualAwards2026Match,
} from "@/features/awards-2026";
import { assertServerActorRole, ForbiddenActionError, UnauthorizedActionError } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

function statusFor(error: unknown): number {
  if (error instanceof Awards2026Error) return error.status;
  if (error instanceof UnauthorizedActionError) return 401;
  if (error instanceof ForbiddenActionError) return 403;
  return 500;
}

export async function GET() {
  try {
    await assertServerActorRole(["admin"]);
    return NextResponse.json({ awards: await getAwards2026AdminPreview() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Не удалось загрузить список наград" }, { status: statusFor(error), headers: { "Cache-Control": "no-store" } });
  }
}

export async function POST(request: Request) {
  try {
    const actor = await assertServerActorRole(["admin"]);
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const action = body.action;
    if (action === "preview") {
      return NextResponse.json({ preview: await previewAwards2026Import(body.items) }, { headers: { "Cache-Control": "no-store" } });
    }
    if (action === "import") {
      const result = await importAwards2026Recipients(body.items, body.manualMappings, actor.id);
      return NextResponse.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
    }
    if (action === "search") {
      return NextResponse.json({ candidates: await searchAwards2026Players(body.query) }, { headers: { "Cache-Control": "no-store" } });
    }
    if (action === "map") {
      if (typeof body.recipientKey !== "string" || typeof body.playerId !== "string") {
        return NextResponse.json({ error: "Укажите ключ награды и выбранный аккаунт" }, { status: 400 });
      }
      await setManualAwards2026Match({ recipientKey: body.recipientKey, playerId: body.playerId, actorId: actor.id, searchTerm: typeof body.searchTerm === "string" ? body.searchTerm : undefined });
      return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
    }
    if (action !== "grant") return NextResponse.json({ error: "Неизвестное действие" }, { status: 400 });
    if (body.confirmation !== "RERAISE AWARDS 2026") {
      return NextResponse.json({ error: "Для подтверждения введите «RERAISE AWARDS 2026»" }, { status: 400 });
    }
    if (body.recipientKey !== undefined && typeof body.recipientKey !== "string") {
      return NextResponse.json({ error: "Некорректный ключ получателя" }, { status: 400 });
    }
    if (body.allResolved !== undefined && typeof body.allResolved !== "boolean") {
      return NextResponse.json({ error: "Некорректный режим вручения" }, { status: 400 });
    }
    const result = await grantPreparedAwards2026({
      actorId: actor.id,
      recipientKey: typeof body.recipientKey === "string" ? body.recipientKey : undefined,
      allResolved: body.allResolved === true,
    });
    return NextResponse.json({ ok: true, grantedCount: result.granted.length, unresolvedCount: result.unresolved, alreadyGrantedCount: result.alreadyGranted }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Не удалось обработать награду" }, { status: statusFor(error), headers: { "Cache-Control": "no-store" } });
  }
}
