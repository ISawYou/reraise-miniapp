import { NextResponse } from "next/server";
import {
  getOwnTournamentInvitation,
  respondToTournamentInvitation,
  TournamentInvitationError,
} from "@/features/tournament-invitations";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };

function failure(error: unknown) {
  if (error instanceof TournamentInvitationError) return NextResponse.json({ error: error.message }, { status: error.status });
  if (error instanceof SyntaxError) return NextResponse.json({ error: "Некорректный JSON" }, { status: 400 });
  console.error("[tournament-invitations] player response failed");
  return NextResponse.json({ error: "Не удалось обработать приглашение" }, { status: 500 });
}

export async function GET(_request: Request, context: Context) {
  try {
    return NextResponse.json({ invitation: await getOwnTournamentInvitation((await context.params).id) });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request, context: Context) {
  try {
    const { id } = await context.params;
    const body = await request.json() as { invitation_id?: string; action?: string };
    if (!body?.invitation_id || !["confirm", "decline"].includes(body.action ?? "")) {
      return NextResponse.json({ error: "Некорректный ответ на приглашение" }, { status: 400 });
    }
    return NextResponse.json(await respondToTournamentInvitation(id, body.invitation_id, body.action as "confirm" | "decline"));
  } catch (error) {
    return failure(error);
  }
}
