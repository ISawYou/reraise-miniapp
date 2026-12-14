import { NextResponse } from "next/server";
import { getOwnTournamentInvitationStatuses, TournamentInvitationError } from "@/features/tournament-invitations";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ invitations: await getOwnTournamentInvitationStatuses() });
  } catch (error) {
    if (error instanceof TournamentInvitationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("[tournament-invitations] list failed");
    return NextResponse.json({ error: "Не удалось загрузить приглашения" }, { status: 500 });
  }
}
