import { NextResponse, type NextRequest } from "next/server";
import { Advent2026DoorClosedError, Advent2026UnavailableError } from "@/lib/repositories/advent-2026/PostgresAdvent2026Repository";
import { claimAdvent2026Door } from "@/features/advent-2026";
import { resolveCurrentServerActor } from "@/lib/admin-auth";

export async function POST(_request: NextRequest, context: { params: Promise<{ day: string }> }) {
  const actor = await resolveCurrentServerActor();
  if (!actor) return NextResponse.json({ error: "Необходимо войти в приложение" }, { status: 401 });
  const day = Number((await context.params).day);
  try {
    const claim = await claimAdvent2026Door(actor.id, day);
    return NextResponse.json({ claim }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof RangeError) return NextResponse.json({ error: error.message }, { status: 400 });
    if (error instanceof Advent2026DoorClosedError) return NextResponse.json({ error: error.message }, { status: 409 });
    if (error instanceof Advent2026UnavailableError) return NextResponse.json({ error: error.message }, { status: 404 });
    console.error("[advent-2026] claim failed", error);
    return NextResponse.json({ error: "Не удалось открыть дверь" }, { status: 500 });
  }
}
