import { NextResponse } from "next/server";
import {
  createTournamentInvitations,
  getAdminTournamentInvitations,
  TournamentInvitationError,
} from "@/features/tournament-invitations";
import { ForbiddenActionError, UnauthorizedActionError } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };

function failure(error: unknown) {
  if (error instanceof UnauthorizedActionError) return NextResponse.json({ error: error.message }, { status: 401 });
  if (error instanceof ForbiddenActionError) return NextResponse.json({ error: error.message }, { status: 403 });
  if (error instanceof TournamentInvitationError) return NextResponse.json({ error: error.message }, { status: error.status });
  if (error instanceof SyntaxError) return NextResponse.json({ error: "Некорректный JSON" }, { status: 400 });
  const code = (error as { code?: string })?.code;
  if (["23505", "23503", "23514", "40001", "40P01"].includes(code ?? "")) {
    return NextResponse.json({ error: "Конфликт приглашений; обновите список и повторите действие" }, { status: 409 });
  }
  console.error("[tournament-invitations] operation failed");
  return NextResponse.json({ error: "Не удалось обработать приглашения" }, { status: 500 });
}

export async function GET(request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const query = new URL(request.url).searchParams.get("q") ?? "";
    return NextResponse.json(await getAdminTournamentInvitations(id, query));
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const body = await request.json() as { invites?: Array<{ player_id?: string; response_deadline?: string }> };
    const invites = Array.isArray(body?.invites) ? body.invites.map((row) => ({
      playerId: row.player_id ?? "",
      responseDeadline: row.response_deadline ?? "",
    })) : [];
    return NextResponse.json(await createTournamentInvitations({ tournamentId: id, invites }));
  } catch (error) {
    return failure(error);
  }
}
