import { NextResponse, type NextRequest } from "next/server";
import { assertServerActorRole, ForbiddenActionError, UnauthorizedActionError } from "@/lib/admin-auth";
import { advent2026Repository, Advent2026UnavailableError } from "@/lib/repositories/advent-2026/PostgresAdvent2026Repository";
import { parseAdvent2026Config } from "@/features/advent-2026";

export async function GET() {
  try {
    await assertServerActorRole(["admin"]);
    const [config, overview, annualCollectibleReplacement] = await Promise.all([
      advent2026Repository.getConfig(),
      advent2026Repository.getAdminOverview(),
      advent2026Repository.previewDecember28AnnualCollectibleReplacement(),
    ]);
    return NextResponse.json({ config, ...overview, annualCollectibleReplacement }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof UnauthorizedActionError) return NextResponse.json({ error: "Необходимо войти в систему" }, { status: 401 });
    if (error instanceof ForbiddenActionError) return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
    return NextResponse.json({ error: "Не удалось загрузить адвент" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const actor = await assertServerActorRole(["admin"]);
    const body = await request.json() as { config?: unknown; action?: unknown; expectedCount?: unknown };
    if (body.action === "apply_preset") {
      const config = await advent2026Repository.applyPreset(actor.id);
      return NextResponse.json({ config }, { headers: { "Cache-Control": "no-store" } });
    }
    if (body.action === "refresh_tournament_bindings") {
      const config = await advent2026Repository.refreshTournamentBindings(actor.id);
      return NextResponse.json({ config }, { headers: { "Cache-Control": "no-store" } });
    }
    if (body.action === "replace_december_28_collectible_claims") {
      if (!Number.isInteger(body.expectedCount) || (body.expectedCount as number) < 0) {
        return NextResponse.json({ error: "Обновите сводку неиспользованных подарков и повторите" }, { status: 400 });
      }
      const replacement = await advent2026Repository.replaceDecember28ClaimsWithAnnualCollectible(actor.id, body.expectedCount as number);
      const annualCollectibleReplacement = await advent2026Repository.previewDecember28AnnualCollectibleReplacement();
      return NextResponse.json({ replacement, annualCollectibleReplacement }, { headers: { "Cache-Control": "no-store" } });
    }
    const action = body.action === "enable" || body.action === "disable" || body.action === "publish_ready_days" ? body.action : "save_campaign";
    const submittedConfig = parseAdvent2026Config(body.config);
    if (!submittedConfig) return NextResponse.json({ error: "Проверьте заполнение дней календаря" }, { status: 400 });
    // The enable/disable buttons are explicit admin actions. Apply them at the
    // server boundary so a stale client flag cannot silently save the old
    // enabled value while reporting success to the operator.
    const config = action === "enable"
      ? { ...submittedConfig, enabled: true }
      : action === "disable"
        ? { ...submittedConfig, enabled: false }
        : action === "publish_ready_days"
          ? { ...submittedConfig, days: submittedConfig.days.map((day) => day.title.trim() && (day.day === 22 || day.gifts.some((gift) => gift.active && gift.weight > 0)) ? { ...day, published: true } : day) }
        : submittedConfig;
    await advent2026Repository.saveConfig(actor.id, config, action);
    return NextResponse.json({ config: await advent2026Repository.getConfig() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof UnauthorizedActionError) return NextResponse.json({ error: "Необходимо войти в систему" }, { status: 401 });
    if (error instanceof ForbiddenActionError) return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
    if (error instanceof Advent2026UnavailableError) return NextResponse.json({ error: error.message }, { status: 409 });
    console.error("[advent-2026] admin write failed", error);
    return NextResponse.json({ error: "Не удалось сохранить кампанию" }, { status: 500 });
  }
}
