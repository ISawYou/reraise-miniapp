import { NextResponse } from "next/server";
import { acknowledgePlayerAwards2026, getPlayerAwards2026 } from "@/features/awards-2026";
import { resolveCanonicalPlayer } from "@/lib/canonical-player";
import { resolveCurrentServerActor } from "@/lib/admin-auth";
import { playerRepository } from "@/lib/repositories";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const target = await playerRepository.findById(id);
  const canonicalTarget = await resolveCanonicalPlayer(target);
  if (!canonicalTarget) return NextResponse.json({ awards: [] }, { headers: { "Cache-Control": "no-store" } });

  const [rows, actor] = await Promise.all([
    getPlayerAwards2026(canonicalTarget.id),
    resolveCurrentServerActor().catch(() => null),
  ]);
  const canonicalActor = actor ? await resolveCanonicalPlayer(actor) : null;
  const isOwner = canonicalActor?.id === canonicalTarget.id;
  return NextResponse.json({
    awards: rows.map(({ acknowledgedAt, ...award }) => ({
      ...award,
      celebrationPending: isOwner && acknowledgedAt === null,
    })),
  }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const actor = await resolveCurrentServerActor();
  if (!actor) return NextResponse.json({ error: "Не авторизовано" }, { status: 401 });
  const [target, canonicalActor] = await Promise.all([
    playerRepository.findById(id),
    resolveCanonicalPlayer(actor),
  ]);
  const canonicalTarget = await resolveCanonicalPlayer(target);
  if (!canonicalActor || canonicalActor.id !== canonicalTarget?.id) {
    return NextResponse.json({ error: "Можно подтвердить просмотр только собственных наград" }, { status: 403 });
  }
  const acknowledged = await acknowledgePlayerAwards2026(canonicalActor.id);
  return NextResponse.json({ ok: true, acknowledged }, { headers: { "Cache-Control": "no-store" } });
}
