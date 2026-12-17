import "server-only";

import { assertServerActorRole } from "@/lib/admin-auth";
import { ShadowFloorError, postgresShadowFloorRepository } from "@/lib/repositories/floor-shadow/PostgresShadowFloorRepository";
import { getDefaultNewTournamentScoringRulesVersion } from "@/lib/rating-scoring-rules";

export { ShadowFloorError };

// LIVE intentionally is not a representable mode in this phase.
export function isShadowFloorEnabled(): boolean {
  return process.env.RERAISE_SHADOW_FLOOR_ENABLED === "true";
}

function requireShadowEnabled() {
  if (!isShadowFloorEnabled()) throw new ShadowFloorError("Shadow Floor Control выключен серверной настройкой", 404);
}

async function requireSuperAdmin() {
  const actor = await assertServerActorRole(["admin"]);
  if (!actor.id) throw new ShadowFloorError("Не удалось подтвердить администратора", 401);
  return actor;
}

export async function listShadowSessions() {
  await requireSuperAdmin();
  requireShadowEnabled();
  return postgresShadowFloorRepository.listSessions();
}

export async function createShadowSession(input: { idempotencyKey: string; permanentTenTableNumber?: number; preparedTableCount?: number; tournamentName?: string; tournamentStartsAt?: string | null; startingStack?: number }) {
  const actor = await requireSuperAdmin();
  requireShadowEnabled();
  return postgresShadowFloorRepository.createSession({
    ...input,
    actorId: actor.id,
    scoringRulesVersion: getDefaultNewTournamentScoringRulesVersion("progressive_knockout"),
  });
}

export async function readShadowSession(sessionId: string) {
  await requireSuperAdmin();
  requireShadowEnabled();
  return postgresShadowFloorRepository.readSession(sessionId);
}

export type ShadowCommand =
  | { command: "add_participant"; expectedRevision: number }
  | { command: "simulate_arrival"; expectedRevision: number; participantId: string }
  | { command: "admit_player"; expectedRevision: number; participantId: string }
  | { command: "admit_running_player"; expectedRevision: number; participantId: string; tableId: string; seatNumber: number; blindPositionConfirmed: boolean }
  | { command: "start_play"; expectedRevision: number }
  | { command: "queue_participant"; expectedRevision: number; participantId: string }
  | { command: "seat_participant"; expectedRevision: number; participantId: string; tableId: string; seatNumber: number }
  | { command: "seat_next"; expectedRevision: number; tableId: string; seatNumber: number }
  | { command: "move_participant"; expectedRevision: number; participantId: string; tableId: string; seatNumber: number }
  | { command: "swap_participants"; expectedRevision: number; participantA: string; participantB: string }
  | { command: "release_seat"; expectedRevision: number; participantId: string }
  | { command: "add_table"; expectedRevision: number }
  | { command: "set_table_state"; expectedRevision: number; tableId: string; state: "open" | "closed" }
  | { command: "set_tenth_seat"; expectedRevision: number; tableId: string; enabled: boolean }
  | { command: "archive_session"; expectedRevision: number };

export async function executeShadowCommand(sessionId: string, idempotencyKey: string, input: ShadowCommand) {
  const actor = await requireSuperAdmin();
  const actorId = actor.id;
  if (!actorId) throw new ShadowFloorError("Не удалось подтвердить администратора", 401);
  requireShadowEnabled();
  const common = { sessionId, actorId, key: idempotencyKey, expectedRevision: input.expectedRevision };
  switch (input.command) {
    case "add_participant": return postgresShadowFloorRepository.addParticipant(common);
    case "simulate_arrival": return postgresShadowFloorRepository.simulateArrival({ ...common, participantId: input.participantId });
    case "admit_player": return postgresShadowFloorRepository.admitPlayer({ ...common, participantId: input.participantId });
    case "admit_running_player": return postgresShadowFloorRepository.admitRunningPlayer({ ...common, participantId: input.participantId, tableId: input.tableId, seatNumber: input.seatNumber, blindPositionConfirmed: input.blindPositionConfirmed });
    case "start_play": return postgresShadowFloorRepository.startPlay(common);
    case "queue_participant": return postgresShadowFloorRepository.queueParticipant({ ...common, participantId: input.participantId });
    case "seat_participant": return postgresShadowFloorRepository.seatParticipant({ ...common, participantId: input.participantId, tableId: input.tableId, seatNumber: input.seatNumber });
    case "seat_next": return postgresShadowFloorRepository.seatNext({ ...common, tableId: input.tableId, seatNumber: input.seatNumber });
    case "move_participant": return postgresShadowFloorRepository.moveParticipant({ ...common, participantId: input.participantId, tableId: input.tableId, seatNumber: input.seatNumber });
    case "swap_participants": return postgresShadowFloorRepository.swapParticipants({ ...common, participantA: input.participantA, participantB: input.participantB });
    case "release_seat": return postgresShadowFloorRepository.releaseSeat({ ...common, participantId: input.participantId });
    case "add_table": return postgresShadowFloorRepository.addTable(common);
    case "set_table_state": return postgresShadowFloorRepository.setTableState({ ...common, tableId: input.tableId, state: input.state });
    case "set_tenth_seat": return postgresShadowFloorRepository.setTenthSeat({ ...common, tableId: input.tableId, enabled: input.enabled });
    case "archive_session": return postgresShadowFloorRepository.archiveSession(common);
  }
}
