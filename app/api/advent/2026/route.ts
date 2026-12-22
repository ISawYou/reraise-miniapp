import { NextResponse, type NextRequest } from "next/server";
import { resolveCurrentServerActor } from "@/lib/admin-auth";
import { getAdvent2026Calendar } from "@/features/advent-2026";

export async function GET(request: NextRequest) {
  const actor = await resolveCurrentServerActor();
  if (!actor) return NextResponse.json({ error: "Необходимо войти в приложение" }, { status: 401 });
  let now = new Date();
  const previewAt = request.nextUrl.searchParams.get("previewAt");
  // Time travel exists only in local development and is restricted to admins.
  if (process.env.NODE_ENV === "development" && actor.role === "admin" && previewAt) {
    const parsed = new Date(previewAt);
    if (!Number.isNaN(parsed.getTime())) now = parsed;
  }
  try {
    return NextResponse.json(await getAdvent2026Calendar(actor.id, now), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[advent-2026] calendar read failed", error);
    return NextResponse.json({ error: "Не удалось загрузить календарь" }, { status: 500 });
  }
}
