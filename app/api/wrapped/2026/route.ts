import { NextRequest, NextResponse } from "next/server";
import { getAnnualStatistics } from "@/features/annual-statistics";
import { getPlayerFromSessionServer } from "@/features/auth-server";
import { COOKIE_NAME } from "@/lib/telegram-web-session";
import { isWrappedPubliclyAvailable } from "@/lib/wrapped-campaign";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!isWrappedPubliclyAvailable()) return NextResponse.json({ error: "История пока закрыта" }, { status: 404 });
  const session = request.cookies.get(COOKIE_NAME)?.value;
  if (!session) return NextResponse.json({ error: "Необходимо войти в систему" }, { status: 401 });
  try {
    const player = await getPlayerFromSessionServer(session);
    if (!player) return NextResponse.json({ error: "Профиль недоступен" }, { status: 403 });
    const stats = await getAnnualStatistics(player.id);
    return NextResponse.json(stats, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Не удалось загрузить итоги" }, { status: 500 });
  }
}
