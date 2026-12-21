import { NextResponse, type NextRequest } from "next/server";
import { assertServerActorRole, ForbiddenActionError, UnauthorizedActionError } from "@/lib/admin-auth";
import { advent2026Repository } from "@/lib/repositories/advent-2026/PostgresAdvent2026Repository";
import { parseAdvent2026Config } from "@/features/advent-2026";

export async function GET() {
  try {
    await assertServerActorRole(["admin"]);
    const [config, overview] = await Promise.all([advent2026Repository.getConfig(), advent2026Repository.getAdminOverview()]);
    return NextResponse.json({ config, ...overview }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof UnauthorizedActionError) return NextResponse.json({ error: "Необходимо войти в систему" }, { status: 401 });
    if (error instanceof ForbiddenActionError) return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
    return NextResponse.json({ error: "Не удалось загрузить адвент" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const actor = await assertServerActorRole(["admin"]);
    const body = await request.json() as { config?: unknown; action?: unknown };
    const config = parseAdvent2026Config(body.config);
    if (!config) return NextResponse.json({ error: "Проверьте заполнение дней календаря" }, { status: 400 });
    const action = body.action === "enable" || body.action === "disable" ? body.action : "save_campaign";
    await advent2026Repository.saveConfig(actor.id, config, action);
    return NextResponse.json({ config: await advent2026Repository.getConfig() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof UnauthorizedActionError) return NextResponse.json({ error: "Необходимо войти в систему" }, { status: 401 });
    if (error instanceof ForbiddenActionError) return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
    console.error("[advent-2026] admin write failed", error);
    return NextResponse.json({ error: "Не удалось сохранить кампанию" }, { status: 500 });
  }
}
