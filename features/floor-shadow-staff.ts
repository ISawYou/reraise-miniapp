import "server-only";

import { and, eq } from "drizzle-orm";
import { assertServerActorRole, resolveCurrentServerActor } from "@/lib/admin-auth";
import { db } from "@/lib/db";
import { dealerProfiles, players } from "@/lib/db/schema";
import { ShadowFloorError, postgresShadowFloorRepository } from "@/lib/repositories/floor-shadow/PostgresShadowFloorRepository";
import { isShadowFloorEnabled } from "@/features/floor-shadow";

export { ShadowFloorError };

type Capability = "front_desk" | "pit_boss" | "dealer_view";
const enabled = () => { if (!isShadowFloorEnabled()) throw new ShadowFloorError("Shadow Floor Control выключен серверной настройкой", 404); };

export async function listStaffShadowSessions() {
  const actor = await assertServerActorRole(["operator"]);
  enabled();
  return postgresShadowFloorRepository.listStaffSessions(actor.id);
}

export async function readStaffShadowSession(sessionId: string) {
  const actor = await assertServerActorRole(["operator"]);
  enabled();
  return postgresShadowFloorRepository.readStaffSession(sessionId, actor.id);
}

export async function executeStaffShadowCommand(sessionId: string, key: string, input: { command: string; expectedRevision: number; participantId?: string; participantA?: string; participantB?: string; tableId?: string; seatNumber?: number; blindPositionConfirmed?: boolean; state?: "open" | "closed"; enabled?: boolean; moves?: Array<{ participantId: string; tableId: string; seatNumber: number }> }) {
  const actor = await assertServerActorRole(["operator"]);
  enabled();
  const frontDesk = new Set(["admit_player", "simulate_arrival", "queue_participant", "seat_participant"]);
  const pitBoss = new Set(["admit_running_player", "start_play", "seat_next", "move_participant", "swap_participants", "batch_move_plan", "release_seat", "add_table", "set_table_state", "set_tenth_seat"]);
  const capability = frontDesk.has(input.command) ? "front_desk" : pitBoss.has(input.command) ? "pit_boss" : null;
  if (!capability) throw new ShadowFloorError("Эта команда недоступна Front Desk/Pit Boss", 403);
  return postgresShadowFloorRepository.executeStaffMutation({ ...input, sessionId, actorId: actor.id, key, requiredStaffCapability: capability });
}

export async function readStaffShadowPkoLedger(sessionId: string) {
  const actor = await assertServerActorRole(["operator"]);
  enabled();
  return postgresShadowFloorRepository.readPkoLedger(sessionId, actor.id);
}

export async function executeStaffShadowPkoEvent(sessionId: string, key: string, input: { expectedRevision: number; event: unknown }) {
  const actor = await assertServerActorRole(["operator"]);
  enabled();
  return postgresShadowFloorRepository.recordPkoEvent({ sessionId, actorId: actor.id, key, expectedRevision: input.expectedRevision, requiredStaffCapability: "pit_boss", event: input.event });
}

export async function listAdminShadowStaffGrants(sessionId: string) {
  await assertServerActorRole(["admin"]);
  enabled();
  return postgresShadowFloorRepository.listStaffGrants(sessionId);
}

export async function grantAdminShadowStaffAccess(input: { sessionId: string; idempotencyKey: string; expectedRevision: number; targetActorId: string; capability: Capability; tableId?: string | null; expiresAt: string; grantId: string }) {
  const actor = await assertServerActorRole(["admin"]);
  enabled();
  if (!["front_desk", "pit_boss", "dealer_view"].includes(input.capability)) throw new ShadowFloorError("Неизвестный тип временного доступа", 400);
  const targetId = input.targetActorId;
  const [target] = await db.select({ role: players.role, isBlocked: players.isBlocked }).from(players).where(eq(players.id, targetId)).limit(1);
  if (!target || target.isBlocked) throw new ShadowFloorError("Учетная запись не найдена или заблокирована", 404);
  if (["front_desk", "pit_boss"].includes(input.capability) && target.role !== "operator") throw new ShadowFloorError("Front Desk и Pit Boss назначаются только существующим операторам", 400);
  if (input.capability === "dealer_view") {
    const [dealer] = await db.select({ isActive: dealerProfiles.isActive }).from(dealerProfiles).where(eq(dealerProfiles.playerId, targetId)).limit(1);
    if (!dealer?.isActive) throw new ShadowFloorError("Доступ Dealer выдаётся только активному дилеру", 400);
    if (!input.tableId) throw new ShadowFloorError("Для Dealer нужно выбрать конкретный стол", 400);
  } else if (input.tableId) throw new ShadowFloorError("Front Desk/Pit Boss получают доступ ко всей синтетической сессии, без table scope", 400);
  const expiresAt = new Date(input.expiresAt);
  const duration = expiresAt.getTime() - Date.now();
  if (!Number.isFinite(expiresAt.getTime()) || duration <= 0 || duration > 12 * 60 * 60 * 1000) throw new ShadowFloorError("Срок доступа должен быть не более 12 часов", 400);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.grantId)) throw new ShadowFloorError("Нужен корректный ID назначения", 400);
  return postgresShadowFloorRepository.grantStaffAccess({
    sessionId: input.sessionId, actorId: actor.id, key: input.idempotencyKey, expectedRevision: input.expectedRevision,
    targetActorId: targetId, capability: input.capability, tableId: input.tableId ?? null,
    expiresAt: expiresAt.toISOString(), grantId: input.grantId,
  });
}

export async function revokeAdminShadowStaffAccess(input: { sessionId: string; grantId: string; idempotencyKey: string; expectedRevision: number }) {
  const actor = await assertServerActorRole(["admin"]);
  enabled();
  return postgresShadowFloorRepository.revokeStaffAccess({ sessionId: input.sessionId, grantId: input.grantId, actorId: actor.id, key: input.idempotencyKey, expectedRevision: input.expectedRevision });
}

export async function listDealerShadowSessions() {
  const actor = await resolveCurrentServerActor();
  if (!actor || actor.is_blocked) throw new ShadowFloorError("Нужна авторизация дилера", 401);
  enabled();
  const [dealer] = await db.select({ isActive: dealerProfiles.isActive }).from(dealerProfiles).where(and(eq(dealerProfiles.playerId, actor.id), eq(dealerProfiles.isActive, true))).limit(1);
  if (!dealer) throw new ShadowFloorError("Нет активного профиля дилера", 403);
  return postgresShadowFloorRepository.listDealerSessions(actor.id);
}

export async function readDealerShadowTable(sessionId: string) {
  const actor = await resolveCurrentServerActor();
  if (!actor || actor.is_blocked) throw new ShadowFloorError("Нужна авторизация дилера", 401);
  enabled();
  const [dealer] = await db.select({ isActive: dealerProfiles.isActive }).from(dealerProfiles).where(and(eq(dealerProfiles.playerId, actor.id), eq(dealerProfiles.isActive, true))).limit(1);
  if (!dealer) throw new ShadowFloorError("Нет активного профиля дилера", 403);
  return postgresShadowFloorRepository.readDealerTable(sessionId, actor.id);
}

export async function readDealerShadowPkoContext(sessionId: string) {
  const actor = await resolveCurrentServerActor();
  if (!actor || actor.is_blocked) throw new ShadowFloorError("Нужна авторизация дилера", 401);
  enabled();
  const [dealer] = await db.select({ isActive: dealerProfiles.isActive }).from(dealerProfiles)
    .where(and(eq(dealerProfiles.playerId, actor.id), eq(dealerProfiles.isActive, true))).limit(1);
  if (!dealer) throw new ShadowFloorError("Нет активного профиля дилера", 403);
  return postgresShadowFloorRepository.readDealerPkoContext(sessionId, actor.id);
}

export async function executeDealerShadowKnockout(sessionId: string, key: string, input: { expectedRevision: number; event: unknown }) {
  const actor = await resolveCurrentServerActor();
  if (!actor || actor.is_blocked) throw new ShadowFloorError("Нужна авторизация дилера", 401);
  enabled();
  const [dealer] = await db.select({ isActive: dealerProfiles.isActive }).from(dealerProfiles)
    .where(and(eq(dealerProfiles.playerId, actor.id), eq(dealerProfiles.isActive, true))).limit(1);
  if (!dealer) throw new ShadowFloorError("Нет активного профиля дилера", 403);
  return postgresShadowFloorRepository.recordDealerPkoKnockout({ sessionId, actorId: actor.id, key, expectedRevision: input.expectedRevision, event: input.event });
}
