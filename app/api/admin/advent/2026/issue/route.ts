import { NextResponse, type NextRequest } from "next/server";
import { assertServerActorRole, ForbiddenActionError, UnauthorizedActionError } from "@/lib/admin-auth";
import { advent2026Repository, Advent2026UnavailableError } from "@/lib/repositories/advent-2026/PostgresAdvent2026Repository";

export async function GET(request: NextRequest) {
  try {
    await assertServerActorRole(["admin", "operator"]);
    const query = request.nextUrl.searchParams.get("q") ?? "";
    return NextResponse.json({ claims: await advent2026Repository.searchGiftClaims(query) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof UnauthorizedActionError) return NextResponse.json({ error: "Необходимо войти в систему" }, { status: 401 });
    if (error instanceof ForbiddenActionError) return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
    return NextResponse.json({ error: "Не удалось найти подарок" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await assertServerActorRole(["admin", "operator"]);
    const body = await request.json() as { claimId?: unknown; tournamentId?: unknown; alreadyApplied?: unknown };
    if (typeof body.claimId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.claimId)) return NextResponse.json({ error: "Некорректный код подарка" }, { status: 400 });
    if (body.tournamentId !== undefined && body.tournamentId !== null && typeof body.tournamentId !== "string") return NextResponse.json({ error: "Некорректный ID турнира" }, { status: 400 });
    if (body.alreadyApplied !== undefined && typeof body.alreadyApplied !== "boolean") return NextResponse.json({ error: "Некорректный режим подтверждения" }, { status: 400 });
    const claim = body.alreadyApplied === true
      ? await advent2026Repository.redeemGiftClaim(body.claimId, actor.id, new Date(), typeof body.tournamentId === "string" ? body.tournamentId : undefined, true)
      : typeof body.tournamentId === "string"
        ? await advent2026Repository.redeemGiftClaim(body.claimId, actor.id, new Date(), body.tournamentId)
        : await advent2026Repository.redeemGiftClaim(body.claimId, actor.id);
    return NextResponse.json({ claim }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof UnauthorizedActionError) return NextResponse.json({ error: "Необходимо войти в систему" }, { status: 401 });
    if (error instanceof ForbiddenActionError) return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
    if (error instanceof Advent2026UnavailableError) return NextResponse.json({ error: error.message }, { status: 409 });
    console.error("[advent-2026] gift issue failed", error);
    return NextResponse.json({ error: "Не удалось подтвердить выдачу" }, { status: 500 });
  }
}
