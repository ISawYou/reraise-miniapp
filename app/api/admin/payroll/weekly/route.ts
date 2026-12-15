import { NextResponse } from "next/server";
import { getWeeklyStaffPayout, getPreviousCompletedMoscowWeek, isValidPayoutRange } from "@/features/weekly-staff-payout";
import { resolveCurrentServerActor } from "@/lib/admin-auth";
import { isSuperAdmin } from "@/lib/roles";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const actor = await resolveCurrentServerActor();
  if (!actor) return NextResponse.json({ error: "Необходимо войти в систему" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  if (!isSuperAdmin(actor.role)) return NextResponse.json({ error: "Недостаточно прав" }, { status: 403, headers: { "Cache-Control": "no-store" } });

  const params = new URL(request.url).searchParams;
  const from = params.get("from");
  const to = params.get("to");
  const range = from == null && to == null ? getPreviousCompletedMoscowWeek() : { from: from ?? "", to: to ?? "" };
  if (!isValidPayoutRange(range.from, range.to)) {
    return NextResponse.json({ error: "Укажите корректный диапазон дат" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }

  try {
    return NextResponse.json(await getWeeklyStaffPayout(range), { headers: { "Cache-Control": "private, no-store, max-age=0" } });
  } catch {
    return NextResponse.json({ error: "Не удалось загрузить сводку смен" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
