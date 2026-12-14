import "server-only";

import { and, asc, desc, eq, gt, ilike, inArray, isNotNull, isNull, lte, notExists, or } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  players, registrations, results, tournamentAttendance, tournamentInvitations,
  tournamentLateRegistration, tournamentLiveEntries, tournamentOperations,
  tournamentPlayerEliminations, tournamentPkoEvents, tournamentRebuyState, tournaments,
} from "@/lib/db/schema";
import { assertPlayerActive } from "@/features/auth-server";
import { assertServerActorRole, resolveCurrentServerActor } from "@/lib/admin-auth";
import { sendTournamentInvitationTelegramNotification } from "@/lib/telegram-bot-notify";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ACTIVE_REGISTRATION = ["registered", "attended"] as const;

export class TournamentInvitationError extends Error {
  constructor(message: string, public readonly status = 409) {
    super(message);
    this.name = "TournamentInvitationError";
  }
}

function requireId(value: string) {
  if (!UUID.test(value)) throw new TournamentInvitationError("Некорректный ID", 400);
}

function effectiveStatus(row: { status: string; responseDeadline: Date }, now: Date) {
  return row.status === "pending" && row.responseDeadline <= now ? "expired" : row.status;
}

type TournamentExecutor = Pick<typeof db, "select" | "update" | "insert">;

async function lockInviteOnlyTournament(tx: TournamentExecutor, tournamentId: string) {
  const [tournament] = await tx.select({
    id: tournaments.id,
    title: tournaments.title,
    startAt: tournaments.startAt,
    status: tournaments.status,
    maxPlayers: tournaments.maxPlayers,
    registrationMode: tournaments.registrationMode,
  }).from(tournaments).where(eq(tournaments.id, tournamentId)).for("update");
  if (!tournament) throw new TournamentInvitationError("Турнир не найден", 404);
  if (tournament.registrationMode !== "invite_only") throw new TournamentInvitationError("Для турнира не включён закрытый допуск", 409);

  return tournament;
}

export async function getAdminTournamentInvitations(tournamentId: string, query = "") {
  await assertServerActorRole(["admin"]);
  requireId(tournamentId);
  const [tournament] = await db.select({
    id: tournaments.id, title: tournaments.title, startAt: tournaments.startAt,
    status: tournaments.status, maxPlayers: tournaments.maxPlayers,
    registrationMode: tournaments.registrationMode, ratingEnabled: tournaments.ratingEnabled,
    tournamentType: tournaments.tournamentType, startingStack: tournaments.startingStack,
    maxReEntries: tournaments.maxReEntries, reentryFeeRub: tournaments.reentryFeeRub,
  }).from(tournaments).where(eq(tournaments.id, tournamentId)).limit(1);
  if (!tournament) throw new TournamentInvitationError("Турнир не найден", 404);
  if (tournament.registrationMode !== "invite_only") throw new TournamentInvitationError("Для турнира не включён закрытый допуск", 409);

  const activeRegistrations = await db.select({ id: registrations.id, playerId: registrations.playerId }).from(registrations).where(and(
    eq(registrations.tournamentId, tournamentId), inArray(registrations.status, [...ACTIVE_REGISTRATION]),
  ));

  const rows = await db.select({
    id: tournamentInvitations.id, playerId: tournamentInvitations.playerId,
    displayName: players.displayName, username: players.username,
    adminDisplayName: players.adminDisplayName, status: tournamentInvitations.status,
    invitedAt: tournamentInvitations.invitedAt, responseDeadline: tournamentInvitations.responseDeadline,
    respondedAt: tournamentInvitations.respondedAt,
  }).from(tournamentInvitations).innerJoin(players, eq(players.id, tournamentInvitations.playerId))
    .where(eq(tournamentInvitations.tournamentId, tournamentId))
    .orderBy(desc(tournamentInvitations.invitedAt), asc(players.displayName));

  const trimmed = query.trim();
  const now = new Date();
  const candidates = trimmed.length < 2 ? [] : await db.select({
    playerId: players.id, displayName: players.displayName, username: players.username,
    adminDisplayName: players.adminDisplayName,
  }).from(players).where(and(
    eq(players.isBlocked, false), isNull(players.mergedIntoPlayerId),
    or(ilike(players.displayName, `%${trimmed}%`), ilike(players.adminDisplayName, `%${trimmed}%`), ilike(players.username, `%${trimmed}%`)),
    notExists(db.select({ id: registrations.id }).from(registrations).where(and(
      eq(registrations.tournamentId, tournamentId), eq(registrations.playerId, players.id), inArray(registrations.status, [...ACTIVE_REGISTRATION]),
    )).limit(1)),
    notExists(db.select({ id: tournamentInvitations.id }).from(tournamentInvitations).where(and(
      eq(tournamentInvitations.tournamentId, tournamentId), eq(tournamentInvitations.playerId, players.id),
      or(eq(tournamentInvitations.status, "confirmed"), and(eq(tournamentInvitations.status, "pending"), gt(tournamentInvitations.responseDeadline, now))),
    )).limit(1)),
  )).orderBy(asc(players.displayName)).limit(20);

  const activeRegistrationPlayerIds = new Set(activeRegistrations.map((row) => row.playerId));
  const reservedPendingInvitations = rows.filter((row) => effectiveStatus(row, now) === "pending").length;
  // A confirmed invitation already owns an active registration. Count a
  // confirmed invitation only if a legacy/manual edit broke that invariant.
  const confirmedWithoutRegistration = rows.filter((row) =>
    row.status === "confirmed" && !activeRegistrationPlayerIds.has(row.playerId),
  ).length;
  return {
    tournament: {
      ...tournament,
      activeSeats: activeRegistrations.length + reservedPendingInvitations + confirmedWithoutRegistration,
      startAt: tournament.startAt.toISOString(),
    },
    invitations: rows.map((row) => ({
      ...row,
      status: effectiveStatus(row, now),
      invitedAt: row.invitedAt.toISOString(), responseDeadline: row.responseDeadline.toISOString(),
      respondedAt: row.respondedAt?.toISOString() ?? null,
    })),
    candidates,
  };
}

export async function createTournamentInvitations(input: {
  tournamentId: string;
  invites: Array<{ playerId: string; responseDeadline: string }>;
}) {
  const actor = await assertServerActorRole(["admin"]);
  requireId(input.tournamentId);
  if (!Array.isArray(input.invites) || input.invites.length < 1 || input.invites.length > 18) {
    throw new TournamentInvitationError("Выберите от 1 до 18 игроков", 400);
  }
  const unique = new Map<string, Date>();
  for (const invite of input.invites) {
    requireId(invite.playerId);
    const deadline = new Date(invite.responseDeadline);
    if (!Number.isFinite(deadline.getTime())) throw new TournamentInvitationError("Укажите срок ответа для каждого приглашения", 400);
    if (unique.has(invite.playerId)) throw new TournamentInvitationError("Игрок выбран несколько раз", 400);
    unique.set(invite.playerId, deadline);
  }

  const created = await db.transaction(async (tx) => {
    const tournament = await lockInviteOnlyTournament(tx, input.tournamentId);
    if (tournament.status !== "open") throw new TournamentInvitationError("Приглашения можно отправлять только на открытый турнир");
    const now = new Date();
    for (const deadline of unique.values()) {
      if (deadline <= now || deadline >= tournament.startAt) throw new TournamentInvitationError("Срок ответа должен быть в будущем и раньше начала турнира", 400);
    }

    await tx.update(tournamentInvitations).set({ status: "expired", respondedAt: now }).where(and(
      eq(tournamentInvitations.tournamentId, input.tournamentId),
      eq(tournamentInvitations.status, "pending"),
      lte(tournamentInvitations.responseDeadline, now),
    ));

    const activeRegistrations = await tx.select({ id: registrations.id }).from(registrations).where(and(
      eq(registrations.tournamentId, input.tournamentId), inArray(registrations.status, [...ACTIVE_REGISTRATION]),
    ));
    const pending = await tx.select({ id: tournamentInvitations.id }).from(tournamentInvitations).where(and(
      eq(tournamentInvitations.tournamentId, input.tournamentId),
      eq(tournamentInvitations.status, "pending"), gt(tournamentInvitations.responseDeadline, now),
    ));
    if (activeRegistrations.length + pending.length + unique.size > tournament.maxPlayers) {
      throw new TournamentInvitationError(`Свободно мест: ${Math.max(0, tournament.maxPlayers - activeRegistrations.length - pending.length)}`);
    }

    const ids = [...unique.keys()];
    const selectedPlayers = await tx.select({ id: players.id, blocked: players.isBlocked, merged: players.mergedIntoPlayerId, telegramId: players.telegramId })
      .from(players).where(inArray(players.id, ids)).orderBy(asc(players.id)).for("update");
    if (selectedPlayers.length !== ids.length || selectedPlayers.some((p) => p.blocked || p.merged)) {
      throw new TournamentInvitationError("Один или несколько профилей недоступны; обновите поиск");
    }
    const existing = await tx.select({ playerId: registrations.playerId }).from(registrations).where(and(
      eq(registrations.tournamentId, input.tournamentId), inArray(registrations.playerId, ids), inArray(registrations.status, [...ACTIVE_REGISTRATION]),
    ));
    if (existing.length) throw new TournamentInvitationError("Среди выбранных игроков уже есть зарегистрированные участники");
    const activeInvites = await tx.select({ playerId: tournamentInvitations.playerId }).from(tournamentInvitations).where(and(
      eq(tournamentInvitations.tournamentId, input.tournamentId), inArray(tournamentInvitations.playerId, ids),
      inArray(tournamentInvitations.status, ["pending", "confirmed"]),
    ));
    if (activeInvites.length) throw new TournamentInvitationError("Среди выбранных игроков уже есть активные приглашения");

    const rows = await tx.insert(tournamentInvitations).values(ids.map((playerId) => ({
      tournamentId: input.tournamentId,
      playerId,
      invitedBy: actor.id,
      responseDeadline: unique.get(playerId)!,
    }))).returning({ id: tournamentInvitations.id, playerId: tournamentInvitations.playerId, responseDeadline: tournamentInvitations.responseDeadline });
    return { rows, players: selectedPlayers, title: tournament.title, startAt: tournament.startAt };
  });

  const notificationResults = await Promise.all(created.rows.map(async (invitation) => {
    const player = created.players.find((row) => row.id === invitation.playerId);
    if (!player?.telegramId) return false;
    return sendTournamentInvitationTelegramNotification({
      telegramId: player.telegramId,
      tournamentTitle: created.title,
      startAt: created.startAt,
      responseDeadline: invitation.responseDeadline,
      tournamentId: input.tournamentId,
    });
  }));
  return { created: created.rows.length, notified: notificationResults.filter(Boolean).length };
}

export async function cancelTournamentInvitation(tournamentId: string, invitationId: string) {
  await assertServerActorRole(["admin"]);
  requireId(tournamentId);
  requireId(invitationId);
  return db.transaction(async (tx) => {
    const tournament = await lockInviteOnlyTournament(tx, tournamentId);
    if (tournament.status !== "open" || tournament.startAt <= new Date()) {
      throw new TournamentInvitationError("Отменить приглашение можно только до начала турнира");
    }
    const [row] = await tx.select().from(tournamentInvitations).where(and(
      eq(tournamentInvitations.id, invitationId), eq(tournamentInvitations.tournamentId, tournamentId),
    )).for("update");
    if (!row || !["pending", "confirmed"].includes(row.status)) {
      throw new TournamentInvitationError("Можно отменить только ожидающее или подтверждённое приглашение");
    }
    if (row.status === "confirmed") {
      const [registration] = await tx.select({ id: registrations.id, status: registrations.status })
        .from(registrations).where(and(
          eq(registrations.tournamentId, tournamentId),
          eq(registrations.playerId, row.playerId),
          inArray(registrations.status, [...ACTIVE_REGISTRATION]),
        )).for("update");
      if (!registration || registration.status !== "registered") {
        throw new TournamentInvitationError("Не найдена активная регистрация для подтверждённого приглашения");
      }

      // Once any roster, attendance, rebuy, elimination, operation, result,
      // late-registration snapshot or PKO fact exists, removal needs the
      // established gameplay correction process instead of seat cancellation.
      const gameFacts = await Promise.all([
        tx.select({ playerId: tournamentAttendance.playerId }).from(tournamentAttendance).where(and(
          eq(tournamentAttendance.tournamentId, tournamentId), eq(tournamentAttendance.playerId, row.playerId),
          or(eq(tournamentAttendance.arrived, true), isNotNull(tournamentAttendance.arrivedAt)),
        )).limit(1),
        tx.select({ id: tournamentLiveEntries.id }).from(tournamentLiveEntries).where(and(eq(tournamentLiveEntries.tournamentId, tournamentId), eq(tournamentLiveEntries.playerId, row.playerId))).limit(1),
        tx.select({ playerId: tournamentRebuyState.playerId }).from(tournamentRebuyState).where(and(eq(tournamentRebuyState.tournamentId, tournamentId), eq(tournamentRebuyState.playerId, row.playerId))).limit(1),
        tx.select({ playerId: tournamentPlayerEliminations.playerId }).from(tournamentPlayerEliminations).where(and(eq(tournamentPlayerEliminations.tournamentId, tournamentId), eq(tournamentPlayerEliminations.playerId, row.playerId))).limit(1),
        tx.select({ playerId: tournamentOperations.playerId }).from(tournamentOperations).where(and(eq(tournamentOperations.tournamentId, tournamentId), eq(tournamentOperations.playerId, row.playerId))).limit(1),
        tx.select({ id: results.id }).from(results).where(and(eq(results.tournamentId, tournamentId), eq(results.playerId, row.playerId))).limit(1),
        tx.select({ tournamentId: tournamentLateRegistration.tournamentId }).from(tournamentLateRegistration).where(eq(tournamentLateRegistration.tournamentId, tournamentId)).limit(1),
        tx.select({ eventId: tournamentPkoEvents.eventId }).from(tournamentPkoEvents).where(eq(tournamentPkoEvents.tournamentId, tournamentId)).limit(1),
      ]);
      if (gameFacts.some((rows) => rows.length > 0)) {
        throw new TournamentInvitationError("Уже есть игровые данные. Отмена подтверждённого участия требует предусмотренной процедуры исправления турнира");
      }
      await tx.update(registrations).set({ status: "cancelled" }).where(eq(registrations.id, registration.id));
    }
    await tx.update(tournamentInvitations).set({ status: "cancelled", respondedAt: new Date() }).where(eq(tournamentInvitations.id, invitationId));
    return { ok: true, releasedRegistration: row.status === "confirmed" };
  });
}

export async function getOwnTournamentInvitation(tournamentId: string) {
  const actor = await resolveCurrentServerActor();
  if (!actor) throw new TournamentInvitationError("Необходимо войти в приложение", 401);
  requireId(tournamentId);
  const rows = await db.select({
    id: tournamentInvitations.id, status: tournamentInvitations.status,
    responseDeadline: tournamentInvitations.responseDeadline, title: tournaments.title,
    startAt: tournaments.startAt, maxPlayers: tournaments.maxPlayers,
  }).from(tournamentInvitations).innerJoin(tournaments, eq(tournaments.id, tournamentInvitations.tournamentId))
    .where(and(eq(tournamentInvitations.tournamentId, tournamentId), eq(tournamentInvitations.playerId, actor.id)))
    .orderBy(desc(tournamentInvitations.invitedAt)).limit(1);
  const [row] = rows;
  if (!row) return null;
  const status = row.status === "pending" && row.responseDeadline <= new Date() ? "expired" : row.status;
  return { id: row.id, status, title: row.title, startAt: row.startAt.toISOString(), responseDeadline: row.responseDeadline.toISOString() };
}

export async function getOwnTournamentInvitationStatuses() {
  const actor = await resolveCurrentServerActor();
  if (!actor) throw new TournamentInvitationError("Необходимо войти в приложение", 401);
  const now = new Date();
  const rows = await db.select({
    tournamentId: tournamentInvitations.tournamentId,
    status: tournamentInvitations.status,
    responseDeadline: tournamentInvitations.responseDeadline,
  }).from(tournamentInvitations).where(and(
    eq(tournamentInvitations.playerId, actor.id),
    inArray(tournamentInvitations.status, ["pending", "confirmed"]),
  ));
  return rows.flatMap((row) => {
    if (row.status === "pending" && row.responseDeadline <= now) return [];
    return [{ tournamentId: row.tournamentId, status: row.status }];
  });
}

export async function respondToTournamentInvitation(tournamentId: string, invitationId: string, action: "confirm" | "decline") {
  const actor = await resolveCurrentServerActor();
  if (!actor) throw new TournamentInvitationError("Необходимо войти в приложение", 401);
  if (actor.is_blocked) throw new TournamentInvitationError("Аккаунт недоступен", 403);
  requireId(tournamentId);
  requireId(invitationId);
  await assertPlayerActive(actor.id);

  const result = await db.transaction(async (tx) => {
    const tournament = await lockInviteOnlyTournament(tx, tournamentId);
    const [invitation] = await tx.select().from(tournamentInvitations).where(and(
      eq(tournamentInvitations.id, invitationId), eq(tournamentInvitations.tournamentId, tournamentId), eq(tournamentInvitations.playerId, actor.id),
    )).for("update");
    if (!invitation) throw new TournamentInvitationError("Приглашение не найдено", 404);
    if (invitation.status !== "pending") throw new TournamentInvitationError("На это приглашение уже дан ответ");
    const now = new Date();
    if (invitation.responseDeadline <= now) {
      await tx.update(tournamentInvitations).set({ status: "expired", respondedAt: now }).where(eq(tournamentInvitations.id, invitationId));
      return { error: "Срок подтверждения истёк" } as const;
    }
    if (action === "decline") {
      await tx.update(tournamentInvitations).set({ status: "declined", respondedAt: now }).where(eq(tournamentInvitations.id, invitationId));
      return { status: "declined" } as const;
    }
    if (tournament.status !== "open") return { error: "Турнир уже закрыт" } as const;

    const existing = await tx.select({ id: registrations.id, status: registrations.status }).from(registrations).where(and(
      eq(registrations.tournamentId, tournamentId), eq(registrations.playerId, actor.id), inArray(registrations.status, [...ACTIVE_REGISTRATION]),
    )).limit(1);
    if (existing.length) return { error: "Регистрация уже существует; обратитесь к администратору" } as const;
    const activeRegistrations = await tx.select({ id: registrations.id }).from(registrations).where(and(
      eq(registrations.tournamentId, tournamentId), inArray(registrations.status, [...ACTIVE_REGISTRATION]),
    ));
    if (activeRegistrations.length >= tournament.maxPlayers) return { error: "Свободных мест больше нет; обратитесь к администратору" } as const;

    await tx.insert(registrations).values({ tournamentId, playerId: actor.id, status: "registered" });
    await tx.update(tournamentInvitations).set({ status: "confirmed", respondedAt: now }).where(eq(tournamentInvitations.id, invitationId));
    return { status: "confirmed" } as const;
  });
  if ("error" in result && result.error) throw new TournamentInvitationError(result.error);
  return result;
}
