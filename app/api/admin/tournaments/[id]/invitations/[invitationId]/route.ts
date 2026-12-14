import { NextResponse } from "next/server";
import { cancelTournamentInvitation, TournamentInvitationError } from "@/features/tournament-invitations";
import { ForbiddenActionError, UnauthorizedActionError } from "@/lib/admin-auth";

export async function DELETE(_request: Request, context: { params: Promise<{ id: string; invitationId: string }> }) {
  try {
    const { id, invitationId } = await context.params;
    return NextResponse.json(await cancelTournamentInvitation(id, invitationId));
  } catch (error) {
    if (error instanceof UnauthorizedActionError) return NextResponse.json({ error: error.message }, { status: 401 });
    if (error instanceof ForbiddenActionError) return NextResponse.json({ error: error.message }, { status: 403 });
    if (error instanceof TournamentInvitationError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[tournament-invitations] cancellation failed");
    return NextResponse.json({ error: "Не удалось отменить приглашение" }, { status: 500 });
  }
}
