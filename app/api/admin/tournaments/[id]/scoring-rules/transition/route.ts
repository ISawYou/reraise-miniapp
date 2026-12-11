import { NextResponse } from "next/server";
import { assertServerActorRole, ForbiddenActionError, UnauthorizedActionError } from "@/lib/admin-auth";
import { ScoringRuleTransitionError, transitionUpcomingTournamentScoringRules } from "@/features/tournament-scoring-rule-transition";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const actor = await assertServerActorRole(["admin"]);
    const body = await request.json().catch(() => null) as {
      expectedVersion?: unknown;
      expectedStartAt?: unknown;
      confirmation?: unknown;
    } | null;
    if (!body || body.expectedVersion !== "current" || typeof body.expectedStartAt !== "string" || typeof body.confirmation !== "string") {
      return NextResponse.json({ error: "Требуются текущая версия, время турнира и явное подтверждение" }, { status: 400 });
    }
    const result = await transitionUpcomingTournamentScoringRules({
      tournamentId: (await params).id,
      actorId: actor.id,
      expectedVersion: "current",
      expectedStartAt: body.expectedStartAt,
      confirmation: body.confirmation,
    });
    return NextResponse.json({ tournament: result });
  } catch (error) {
    const status = error instanceof UnauthorizedActionError ? 401
      : error instanceof ForbiddenActionError ? 403
        : error instanceof ScoringRuleTransitionError ? error.status : 500;
    return NextResponse.json({ error: error instanceof Error ? error.message : "Не удалось изменить версию правил" }, { status });
  }
}
