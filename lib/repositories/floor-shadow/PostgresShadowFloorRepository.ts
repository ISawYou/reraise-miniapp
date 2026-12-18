import "server-only";

import { createHash } from "node:crypto";
import { randomInt } from "node:crypto";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { parsePkoEvent, replayPkoEvents, PkoAccountingError, type PkoEvent, type PkoSnapshot } from "@/lib/progressive-knockout-core";
import { getPkoStartingBounty, SCORING_RULES_VERSIONS, type ScoringRulesVersion } from "@/lib/rating-scoring-rules";
import { chooseBalancedPreparedSeat } from "@/lib/floor-shadow-seating";
import {
  floorShadowEvents,
  floorShadowIdempotencyReceipts,
  floorShadowParticipants,
  floorShadowPlacements,
  floorShadowSeats,
  floorShadowSessions,
  floorShadowTables,
} from "@/lib/db/schema";

export class ShadowFloorError extends Error {
  constructor(message: string, public readonly status = 409, public readonly code = "SHADOW_CONFLICT") {
    super(message);
    this.name = "ShadowFloorError";
  }
}

type CommandContext = {
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0];
  session: typeof floorShadowSessions.$inferSelect;
};
type StaffCapability = "front_desk" | "pit_boss" | "dealer_view";
type MutationInput = { sessionId: string; actorId: string; key: string; expectedRevision: number; requiredStaffCapability?: "front_desk" | "pit_boss" };
type SessionSnapshot = {
  session: { id: string; status: string; phase: "pre_start" | "running"; revision: number; permanentTenTableNumber: number; createdAt: string; tournamentName: string | null; tournamentStartsAt: string | null; startingStack: number; preparedTableCount: number };
  tables: Array<{ id: string; tableNumber: number; state: string; isPermanentTen: boolean; seats: Array<{ number: number; enabled: boolean; participant: { id: string; number: number; name: string } | null }> }>;
  participants: Array<{ id: string; number: number; name: string; arrivedAt: string | null; state: string; tableId: string | null; seatNumber: number | null; queueNumber: number | null }>;
  queue: Array<{ participantId: string; participantNumber: number; displayName: string; queueNumber: number; position: number }>;
  events: Array<{ sequence: number; command: string; payload: Record<string, unknown>; createdAt: string }>;
};

function normalized(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(normalized).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${JSON.stringify(k)}:${normalized(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}
function hash(value: unknown): string { return createHash("sha256").update(normalized(value)).digest("hex"); }
function assertKey(key: string) {
  if (typeof key !== "string" || key.length < 1 || key.length > 128) throw new ShadowFloorError("Нужен корректный Idempotency-Key", 400);
}
function assertRevision(n: number) {
  if (!Number.isSafeInteger(n) || n < 0) throw new ShadowFloorError("Нужна корректная версия shadow-сессии", 400);
}
function assertSeat(n: number) {
  if (!Number.isSafeInteger(n) || n < 1 || n > 10) throw new ShadowFloorError("Место должно быть от 1 до 10", 400);
}
function postgresCode(error: unknown): string {
  if (!error || typeof error !== "object") return "";
  if ("code" in error && typeof (error as { code: unknown }).code === "string") return String((error as { code: unknown }).code);
  return "cause" in error ? postgresCode((error as { cause?: unknown }).cause) : "";
}

function shadowPkoRulesVersion(payload: Record<string, unknown> | undefined): ScoringRulesVersion {
  const version = payload?.pkoScoringRulesVersion;
  // Sessions created before version stamping retain the original six-point rule.
  return version === "bounty_rebalance_v1" || version === "current" ? version : "current";
}

export class PostgresShadowFloorRepository {
  private async ticketDefaults(tx: CommandContext["tx"], sessionId: string) {
    const [creation] = await tx.select({ payload: floorShadowEvents.payload }).from(floorShadowEvents)
      .where(and(eq(floorShadowEvents.sessionId, sessionId), eq(floorShadowEvents.command, "create_session"))).limit(1);
    const payload = creation?.payload as Record<string, unknown> | undefined;
    return {
      tournamentName: typeof payload?.tournamentName === "string" && payload.tournamentName.trim() ? payload.tournamentName.trim() : "Название турнира не задано",
      tournamentStartsAt: typeof payload?.tournamentStartsAt === "string" ? payload.tournamentStartsAt : null,
      startingStack: Number.isSafeInteger(payload?.startingStack) ? Number(payload?.startingStack) : 50000,
    };
  }

  private async activeStaffGrants(sessionId: string, executor: CommandContext["tx"] | typeof db = db) {
    const events = await executor.select({ command: floorShadowEvents.command, payload: floorShadowEvents.payload })
      .from(floorShadowEvents).where(eq(floorShadowEvents.sessionId, sessionId)).orderBy(asc(floorShadowEvents.sequence));
    const revoked = new Set(events.filter(event => event.command === "staff_access_revoked").map(event => String(event.payload.grantId ?? "")));
    return events.filter(event => event.command === "staff_access_granted" && !revoked.has(String(event.payload.grantId ?? "")))
      .map(event => event.payload).filter(payload => typeof payload.grantId === "string" && typeof payload.targetActorId === "string" && typeof payload.capability === "string" && typeof payload.expiresAt === "string" && Date.parse(String(payload.expiresAt)) > Date.now())
      .map(payload => ({ grantId: String(payload.grantId), actorId: String(payload.targetActorId), capability: String(payload.capability) as StaffCapability, tableId: typeof payload.tableId === "string" ? payload.tableId : null, expiresAt: String(payload.expiresAt) }));
  }

  private async requireStaffGrant(tx: CommandContext["tx"], sessionId: string, actorId: string, capability: "front_desk" | "pit_boss") {
    const grants = await this.activeStaffGrants(sessionId, tx);
    const allowed = grants.some(grant => grant.actorId === actorId && (grant.capability === capability || (capability === "front_desk" && grant.capability === "pit_boss")) && grant.tableId === null);
    if (!allowed) throw new ShadowFloorError("Для этой синтетической сессии нет действующего доступа персонала", 403, "SHADOW_STAFF_GRANT_REQUIRED");
  }

  async listStaffSessions(actorId: string) {
    const sessions = await this.listSessions();
    const visible = [];
    for (const session of sessions.filter(item => item.status === "active")) {
      const grants = await this.activeStaffGrants(session.id);
      const mine = grants.filter(grant => grant.actorId === actorId && ["front_desk", "pit_boss"].includes(grant.capability));
      if (mine.length) visible.push({ ...session, capabilities: [...new Set(mine.map(grant => grant.capability))] });
    }
    return visible;
  }

  async readStaffSession(sessionId: string, actorId: string) {
    const grants = await this.activeStaffGrants(sessionId);
    const mine = grants.filter(grant => grant.actorId === actorId && ["front_desk", "pit_boss"].includes(grant.capability));
    if (!mine.length) throw new ShadowFloorError("Нет доступа к этой Shadow-сессии", 403, "SHADOW_STAFF_GRANT_REQUIRED");
    return { ...(await this.readSession(sessionId)), capabilities: [...new Set(mine.map(grant => grant.capability))] };
  }

  async listDealerSessions(actorId: string) {
    const sessions = await this.listSessions();
    const visible = [];
    for (const session of sessions.filter(item => item.status === "active")) {
      const grants = await this.activeStaffGrants(session.id);
      for (const grant of grants.filter(item => item.actorId === actorId && item.capability === "dealer_view" && item.tableId)) {
        const snapshot = await this.readSession(session.id);
        const table = snapshot.tables.find(item => item.id === grant.tableId);
        if (table) visible.push({ id: session.id, createdAt: session.createdAt, revision: snapshot.session.revision, tableId: table.id, tableNumber: table.tableNumber });
      }
    }
    return visible;
  }

  async readDealerTable(sessionId: string, actorId: string) {
    const grants = await this.activeStaffGrants(sessionId);
    const grant = grants.find(item => item.actorId === actorId && item.capability === "dealer_view" && item.tableId);
    if (!grant?.tableId) throw new ShadowFloorError("Нет действующего назначения дилера на этот стол", 403, "SHADOW_DEALER_GRANT_REQUIRED");
    const snapshot = await this.readSession(sessionId);
    const table = snapshot.tables.find(item => item.id === grant.tableId);
    if (!table) throw new ShadowFloorError("Назначенный стол отсутствует в сессии", 404);
    return { session: snapshot.session, table, participants: snapshot.participants.filter(item => item.tableId === table.id), capability: "dealer_view" as const };
  }

  async readDealerPkoContext(sessionId: string, actorId: string) {
    return db.transaction(async tx => {
      const grants = await this.activeStaffGrants(sessionId, tx);
      const grant = grants.find(item => item.actorId === actorId && item.capability === "dealer_view" && item.tableId);
      if (!grant?.tableId) throw new ShadowFloorError("Нет действующего назначения Dealer на этот стол", 403, "SHADOW_DEALER_GRANT_REQUIRED");
      const [[session], [table], seated, rows, started] = await Promise.all([
        tx.select({ revision: floorShadowSessions.revision, status: floorShadowSessions.status }).from(floorShadowSessions).where(eq(floorShadowSessions.id, sessionId)).limit(1),
        tx.select({ tableNumber: floorShadowTables.tableNumber }).from(floorShadowTables).where(and(eq(floorShadowTables.sessionId, sessionId), eq(floorShadowTables.id, grant.tableId))).limit(1),
        tx.select({ id: floorShadowParticipants.id }).from(floorShadowPlacements).innerJoin(floorShadowParticipants, and(
          eq(floorShadowParticipants.sessionId, floorShadowPlacements.sessionId), eq(floorShadowParticipants.id, floorShadowPlacements.participantId),
        )).where(and(eq(floorShadowPlacements.sessionId, sessionId), eq(floorShadowPlacements.tableId, grant.tableId), eq(floorShadowPlacements.state, "seated"))),
        tx.select({ payload: floorShadowEvents.payload }).from(floorShadowEvents).where(and(eq(floorShadowEvents.sessionId, sessionId), eq(floorShadowEvents.command, "pko_event"))).orderBy(asc(floorShadowEvents.sequence)),
        tx.select({ sequence: floorShadowEvents.sequence }).from(floorShadowEvents).where(and(eq(floorShadowEvents.sessionId, sessionId), eq(floorShadowEvents.command, "play_started"))).limit(1),
      ]);
      if (!session || !table) throw new ShadowFloorError("Назначенная synthetic-сессия или стол не найдены", 404);
      const ledger = replayPkoEvents(rows.map(row => parsePkoEvent(row.payload.event)));
      const seatedPlayers = new Set(seated.map(item => item.id));
      return {
        sessionId,
        revision: session.revision,
        sessionStatus: session.status,
        sessionPhase: started.length ? "running" as const : "pre_start" as const,
        tableNumber: table.tableNumber,
        entries: ledger.entries.filter(entry => entry.status === "active" && seatedPlayers.has(entry.playerId)),
        outstandingBounty: ledger.outstandingBounty,
        distributedRatingPoints: ledger.distributedRatingPoints,
        finished: ledger.finished,
      };
    }, { isolationLevel: "repeatable read" });
  }

  async listStaffGrants(sessionId: string) { return this.activeStaffGrants(sessionId); }

  async readPkoLedger(sessionId: string, actorId: string) {
    return db.transaction(async tx => {
      const grants = await this.activeStaffGrants(sessionId, tx);
      if (!grants.some(grant => grant.actorId === actorId && grant.capability === "pit_boss" && grant.tableId === null)) {
        throw new ShadowFloorError("Для PKO-сценария нужен действующий доступ Pit Boss", 403, "SHADOW_PIT_BOSS_GRANT_REQUIRED");
      }
      const [session] = await tx.select({ revision: floorShadowSessions.revision, status: floorShadowSessions.status }).from(floorShadowSessions).where(eq(floorShadowSessions.id, sessionId)).limit(1);
      if (!session) throw new ShadowFloorError("Тестовая сессия не найдена", 404);
      const [creation] = await tx.select({ payload: floorShadowEvents.payload }).from(floorShadowEvents)
        .where(and(eq(floorShadowEvents.sessionId, sessionId), eq(floorShadowEvents.command, "create_session"))).limit(1);
      const events = await tx.select({ sequence: floorShadowEvents.sequence, actorId: floorShadowEvents.actorId, createdAt: floorShadowEvents.createdAt, payload: floorShadowEvents.payload })
        .from(floorShadowEvents).where(and(eq(floorShadowEvents.sessionId, sessionId), eq(floorShadowEvents.command, "pko_event"))).orderBy(asc(floorShadowEvents.sequence));
      const ledgerEvents = events.map(row => ({ ...row, event: parsePkoEvent(row.payload.event) }));
      const scoringRulesVersion = shadowPkoRulesVersion(creation?.payload);
      return { revision: session.revision, sessionStatus: session.status, scoringRulesVersion, startingBounty: getPkoStartingBounty(scoringRulesVersion), events: ledgerEvents.map(({ sequence, actorId: actor, createdAt, event }) => ({ sequence, actorId: actor, createdAt: createdAt.toISOString(), event })), snapshot: replayPkoEvents(ledgerEvents.map(row => row.event)) };
    }, { isolationLevel: "repeatable read" });
  }

  async recordPkoEvent(input: MutationInput & { event: unknown }) {
    let event: PkoEvent;
    try { event = parsePkoEvent(input.event); }
    catch (error) { if (error instanceof PkoAccountingError) throw new ShadowFloorError(error.message, 400, "PKO_VALIDATION"); throw error; }
    const commandPayload: { event: PkoEvent } = { event };
    return this.mutate(input, "pko_event", commandPayload, async ({ tx, session }) => {
      const grant = await this.activeStaffGrants(session.id, tx);
      if (!grant.some(item => item.actorId === input.actorId && item.capability === "pit_boss" && item.tableId === null)) {
        throw new ShadowFloorError("Для PKO-операций нужен действующий доступ Pit Boss", 403, "SHADOW_PIT_BOSS_GRANT_REQUIRED");
      }
      if (event.kind === "entry") {
        const [participant] = await tx.select({ id: floorShadowParticipants.id, arrivedAt: floorShadowParticipants.arrivedAt })
          .from(floorShadowParticipants).where(and(eq(floorShadowParticipants.sessionId, session.id), eq(floorShadowParticipants.id, event.playerId))).for("update");
        if (!participant) throw new ShadowFloorError("Участник не входит в эту синтетическую сессию", 404, "PKO_PARTICIPANT_NOT_IN_SESSION");
        if (!participant.arrivedAt) throw new ShadowFloorError("Первый или повторный вход доступен только после отметки прихода", 409, "PKO_PARTICIPANT_NOT_ARRIVED");
        const [creation] = await tx.select({ payload: floorShadowEvents.payload }).from(floorShadowEvents)
          .where(and(eq(floorShadowEvents.sessionId, session.id), eq(floorShadowEvents.command, "create_session"))).limit(1);
        const startingBounty = getPkoStartingBounty(shadowPkoRulesVersion(creation?.payload));
        if (event.startingBounty !== undefined && event.startingBounty !== startingBounty) {
          throw new ShadowFloorError(`Для этой сессии стартовый баунти равен ${startingBounty}`, 400, "PKO_SCORING_RULE_MISMATCH");
        }
        event = { ...event, startingBounty };
        // Persist and replay the server-selected amount, never an arbitrary client value.
        commandPayload.event = event;
      }
      const rows = await tx.select({ payload: floorShadowEvents.payload }).from(floorShadowEvents)
        .where(and(eq(floorShadowEvents.sessionId, session.id), eq(floorShadowEvents.command, "pko_event"))).orderBy(asc(floorShadowEvents.sequence));
      let snapshot: PkoSnapshot;
      try { snapshot = replayPkoEvents([...rows.map(row => parsePkoEvent(row.payload.event)), event]); }
      catch (error) { if (error instanceof PkoAccountingError) throw new ShadowFloorError(error.message, 400, "PKO_VALIDATION"); throw error; }
      return { event, snapshot };
    });
  }

  async recordDealerPkoKnockout(input: MutationInput & { event: unknown }) {
    let event: PkoEvent;
    try { event = parsePkoEvent(input.event); }
    catch (error) { if (error instanceof PkoAccountingError) throw new ShadowFloorError(error.message, 400, "PKO_VALIDATION"); throw error; }
    if (event.kind !== "knockout") throw new ShadowFloorError("Дилер может записать только KO со своего стола", 403, "DEALER_KO_ONLY");
    const commandPayload = { event };
    return this.mutate(input, "pko_event", commandPayload, async ({ tx, session }) => {
      const grants = await this.activeStaffGrants(session.id, tx);
      const grant = grants.find(item => item.actorId === input.actorId && item.capability === "dealer_view" && item.tableId);
      if (!grant?.tableId) throw new ShadowFloorError("Нет действующего назначения Dealer на стол", 403, "SHADOW_DEALER_GRANT_REQUIRED");
      const [started] = await tx.select({ sequence: floorShadowEvents.sequence }).from(floorShadowEvents)
        .where(and(eq(floorShadowEvents.sessionId, session.id), eq(floorShadowEvents.command, "play_started"))).limit(1);
      if (!started) throw new ShadowFloorError("Dealer KO доступен после подтверждения начала игры Pit Boss", 409, "SHADOW_SESSION_NOT_RUNNING");
      const rows = await tx.select({ participantId: floorShadowPlacements.participantId })
        .from(floorShadowPlacements).innerJoin(floorShadowParticipants, and(
          eq(floorShadowParticipants.sessionId, floorShadowPlacements.sessionId),
          eq(floorShadowParticipants.id, floorShadowPlacements.participantId),
        )).where(and(
          eq(floorShadowPlacements.sessionId, session.id),
          eq(floorShadowPlacements.tableId, grant.tableId),
          eq(floorShadowPlacements.state, "seated"),
        )).for("update");
      const tablePlayers = new Set(rows.map(row => row.participantId));
      const stored = await tx.select({ payload: floorShadowEvents.payload }).from(floorShadowEvents)
        .where(and(eq(floorShadowEvents.sessionId, session.id), eq(floorShadowEvents.command, "pko_event")))
        .orderBy(asc(floorShadowEvents.sequence));
      let before: PkoSnapshot;
      try { before = replayPkoEvents(stored.map(row => parsePkoEvent(row.payload.event))); }
      catch (error) { if (error instanceof PkoAccountingError) throw new ShadowFloorError(error.message, 409, "PKO_LEDGER_INVALID"); throw error; }
      if (before.finished) throw new ShadowFloorError("PKO уже завершён; дилерский KO недоступен", 409, "PKO_FINISHED");
      const activeByEntry = new Map(before.entries.filter(entry => entry.status === "active").map(entry => [entry.entryId, entry]));
      const victim = activeByEntry.get(event.eliminatedEntryId);
      if (!victim || !tablePlayers.has(victim.playerId)) throw new ShadowFloorError("Выбывающий вход не относится к активному игроку за назначенным столом", 409, "DEALER_KO_OUT_OF_SCOPE");
      for (const share of event.shares) {
        const recipient = activeByEntry.get(share.recipientEntryId);
        if (!recipient || !tablePlayers.has(recipient.playerId) || recipient.playerId === victim.playerId) {
          throw new ShadowFloorError("Каждый получатель KO должен быть другим активным игроком за назначенным столом", 409, "DEALER_KO_OUT_OF_SCOPE");
        }
      }
      let after: PkoSnapshot;
      try { after = replayPkoEvents([...stored.map(row => parsePkoEvent(row.payload.event)), event]); }
      catch (error) { if (error instanceof PkoAccountingError) throw new ShadowFloorError(error.message, 400, "PKO_VALIDATION"); throw error; }
      const [table] = await tx.select({ tableNumber: floorShadowTables.tableNumber }).from(floorShadowTables)
        .where(and(eq(floorShadowTables.sessionId, session.id), eq(floorShadowTables.id, grant.tableId))).limit(1);
      return { event, snapshot: after, tableNumber: table?.tableNumber ?? null };
    });
  }

  async grantStaffAccess(input: MutationInput & { targetActorId: string; capability: StaffCapability; tableId: string | null; expiresAt: string; grantId: string }) {
    return this.mutate(input, "staff_access_granted", { grantId: input.grantId, targetActorId: input.targetActorId, capability: input.capability, tableId: input.tableId, expiresAt: input.expiresAt }, async ({ tx, session }) => {
      if (input.tableId && !await tx.select({ id: floorShadowTables.id }).from(floorShadowTables).where(and(eq(floorShadowTables.sessionId, session.id), eq(floorShadowTables.id, input.tableId))).then(rows => rows.length)) throw new ShadowFloorError("Таблица не принадлежит этой сессии", 400);
      return { grantId: input.grantId, targetActorId: input.targetActorId, capability: input.capability, tableId: input.tableId, expiresAt: input.expiresAt };
    });
  }

  async revokeStaffAccess(input: MutationInput & { grantId: string }) {
    return this.mutate(input, "staff_access_revoked", { grantId: input.grantId }, async ({ tx, session }) => {
      const grants = await this.activeStaffGrants(session.id, tx);
      if (!grants.some(grant => grant.grantId === input.grantId)) throw new ShadowFloorError("Действующее назначение не найдено", 404);
      return { grantId: input.grantId, revoked: true };
    });
  }

  async executeStaffMutation(input: MutationInput & { command: string; participantId?: string; participantA?: string; participantB?: string; tableId?: string; seatNumber?: number; blindPositionConfirmed?: boolean; state?: "open" | "closed"; enabled?: boolean; moves?: Array<{ participantId: string; tableId: string; seatNumber: number }> }) {
    const common = { sessionId: input.sessionId, actorId: input.actorId, key: input.key, expectedRevision: input.expectedRevision, requiredStaffCapability: input.requiredStaffCapability };
    switch (input.command) {
      case "simulate_arrival": return this.simulateArrival({ ...common, participantId: input.participantId! });
      case "admit_player": return this.admitPlayer({ ...common, participantId: input.participantId! });
      case "admit_running_player": return this.admitRunningPlayer({ ...common, participantId: input.participantId!, tableId: input.tableId, seatNumber: input.seatNumber, blindPositionConfirmed: Boolean(input.blindPositionConfirmed) });
      case "start_play": return this.startPlay(common);
      case "queue_participant": return this.queueParticipant({ ...common, participantId: input.participantId! });
      case "seat_participant": return this.seatParticipant({ ...common, participantId: input.participantId!, tableId: input.tableId!, seatNumber: input.seatNumber! });
      case "seat_next": return this.seatNext({ ...common, tableId: input.tableId!, seatNumber: input.seatNumber!, blindPositionConfirmed: Boolean(input.blindPositionConfirmed) });
      case "move_participant": return this.moveParticipant({ ...common, participantId: input.participantId!, tableId: input.tableId!, seatNumber: input.seatNumber! });
      case "swap_participants": return this.swapParticipants({ ...common, participantA: input.participantA!, participantB: input.participantB! });
      case "batch_move_plan": return this.batchMoveParticipants({ ...common, moves: input.moves ?? [], blindPositionConfirmed: Boolean(input.blindPositionConfirmed) });
      case "release_seat": return this.releaseSeat({ ...common, participantId: input.participantId! });
      case "add_table": return this.addTable(common);
      case "set_table_state": return this.setTableState({ ...common, tableId: input.tableId!, state: input.state! });
      case "set_tenth_seat": return this.setTenthSeat({ ...common, tableId: input.tableId!, enabled: Boolean(input.enabled) });
      default: throw new ShadowFloorError("Команда недоступна персоналу Shadow-сессии", 403);
    }
  }

  async listSessions(): Promise<Array<{ id: string; status: string; revision: number; createdAt: string }>> {
    const rows = await db.select({ id: floorShadowSessions.id, status: floorShadowSessions.status, revision: floorShadowSessions.revision, createdAt: floorShadowSessions.createdAt })
      .from(floorShadowSessions).orderBy(sql`${floorShadowSessions.createdAt} desc`).limit(30);
    return rows.map(r => ({ ...r, createdAt: r.createdAt.toISOString() }));
  }

  async createSession(input: { actorId: string; idempotencyKey: string; permanentTenTableNumber?: number; preparedTableCount?: number; tournamentName?: string; tournamentStartsAt?: string | null; startingStack?: number; scoringRulesVersion?: ScoringRulesVersion }, retry = 0): Promise<{ sessionId: string; revision: number; replayed: boolean }> {
    assertKey(input.idempotencyKey);
    const permanentTenTableNumber = input.permanentTenTableNumber ?? 1;
    if (!Number.isSafeInteger(permanentTenTableNumber) || permanentTenTableNumber < 1 || permanentTenTableNumber > 5) {
      throw new ShadowFloorError("Постоянный стол на 10 мест выберите из первоначальных столов 1–5", 400);
    }
    const scoringRulesVersion = input.scoringRulesVersion ?? "current";
    if (!SCORING_RULES_VERSIONS.includes(scoringRulesVersion)) throw new ShadowFloorError("Неизвестная версия правил synthetic PKO", 400, "PKO_SCORING_RULE_VERSION_INVALID");
    const preparedTableCount = input.preparedTableCount ?? 5;
    if (!Number.isSafeInteger(preparedTableCount) || preparedTableCount < 1 || preparedTableCount > 5) throw new ShadowFloorError("Подготовьте от 1 до 5 начальных столов", 400, "SHADOW_PREPARED_TABLE_COUNT_INVALID");
    const tournamentName = input.tournamentName?.trim() || "Синтетическая сессия (название не задано)";
    if (tournamentName.length > 120) throw new ShadowFloorError("Название синтетического турнира не должно превышать 120 символов", 400, "SHADOW_TOURNAMENT_NAME_INVALID");
    const tournamentStartsAt = input.tournamentStartsAt ?? null;
    if (tournamentStartsAt !== null && (!Number.isFinite(Date.parse(tournamentStartsAt)) || new Date(tournamentStartsAt).toISOString() !== tournamentStartsAt)) throw new ShadowFloorError("Дата и время синтетического турнира должны быть ISO-датой", 400, "SHADOW_TOURNAMENT_TIME_INVALID");
    const startingStack = input.startingStack ?? 50000;
    if (!Number.isSafeInteger(startingStack) || startingStack < 0 || startingStack > 1_000_000_000) throw new ShadowFloorError("Некорректный стартовый стек", 400, "SHADOW_STARTING_STACK_INVALID");
    const creationSettings = { initialTables: 5, permanentTenTableNumber, preparedTableCount, tournamentName, tournamentStartsAt, startingStack, otherTableSeats: 9, maximumCurrentCapacity: 50 };
    const commandPayload = { ...creationSettings, pkoScoringRulesVersion: scoringRulesVersion };
    // Keep creation idempotency stable if the server default changes while a request is retried.
    const payloadHash = hash(creationSettings);
    try { return await db.transaction(async tx => {
      const [session] = await tx.insert(floorShadowSessions).values({
        createdBy: input.actorId,
        creationKey: input.idempotencyKey,
        creationPayloadHash: payloadHash,
        permanentTenTableNumber,
        nextTableNumber: 6,
      }).onConflictDoNothing({ target: [floorShadowSessions.createdBy, floorShadowSessions.creationKey] }).returning();
      if (!session) {
        const [existing] = await tx.select().from(floorShadowSessions)
          .where(and(eq(floorShadowSessions.createdBy, input.actorId), eq(floorShadowSessions.creationKey, input.idempotencyKey))).limit(1);
        if (!existing) throw new ShadowFloorError("Не удалось проверить повтор создания сессии", 503);
        if (existing.creationPayloadHash !== payloadHash) throw new ShadowFloorError("Ключ создания уже использован с другими настройками", 409);
        return { sessionId: existing.id, revision: 1, replayed: true };
      }
      for (let tableNumber = 1; tableNumber <= 5; tableNumber += 1) {
        const permanent = tableNumber === permanentTenTableNumber;
        const [table] = await tx.insert(floorShadowTables).values({
          sessionId: session.id, tableNumber, seatLimit: permanent ? 10 : 9, isPermanentTen: permanent,
          state: tableNumber <= preparedTableCount ? "open" : "closed",
        }).returning({ id: floorShadowTables.id });
        await tx.insert(floorShadowSeats).values(Array.from({ length: 10 }, (_, i) => ({
          sessionId: session.id,
          tableId: table.id,
          seatNumber: i + 1,
          enabled: permanent || i < 9,
        })));
      }
      await tx.insert(floorShadowEvents).values({
        sessionId: session.id, sequence: 1, actorId: input.actorId,
        command: "create_session", payload: commandPayload,
      });
      await tx.update(floorShadowSessions).set({ revision: 1, updatedAt: new Date() }).where(eq(floorShadowSessions.id, session.id));
      return { sessionId: session.id, revision: 1, replayed: false };
    }); } catch (error) {
      if (postgresCode(error) === "40001" && retry < 2) return this.createSession(input, retry + 1);
      throw error;
    }
  }

  async readSession(sessionId: string): Promise<SessionSnapshot> {
    return db.transaction(async tx => {
      const [session] = await tx.select().from(floorShadowSessions).where(eq(floorShadowSessions.id, sessionId));
      if (!session) throw new ShadowFloorError("Тестовая сессия не найдена", 404);
      const [tables, seats, participants, placements, events, started, creation] = await Promise.all([
        tx.select().from(floorShadowTables).where(eq(floorShadowTables.sessionId, sessionId)).orderBy(asc(floorShadowTables.tableNumber)),
        tx.select().from(floorShadowSeats).where(eq(floorShadowSeats.sessionId, sessionId)).orderBy(asc(floorShadowSeats.tableId), asc(floorShadowSeats.seatNumber)),
        tx.select().from(floorShadowParticipants).where(eq(floorShadowParticipants.sessionId, sessionId)).orderBy(asc(floorShadowParticipants.participantNumber)),
        tx.select().from(floorShadowPlacements).where(eq(floorShadowPlacements.sessionId, sessionId)),
        tx.select().from(floorShadowEvents).where(eq(floorShadowEvents.sessionId, sessionId)).orderBy(sql`${floorShadowEvents.sequence} desc`).limit(100),
        tx.select({ sequence: floorShadowEvents.sequence }).from(floorShadowEvents).where(and(eq(floorShadowEvents.sessionId, sessionId), eq(floorShadowEvents.command, "play_started"))).limit(1),
        tx.select({ payload: floorShadowEvents.payload }).from(floorShadowEvents).where(and(eq(floorShadowEvents.sessionId, sessionId), eq(floorShadowEvents.command, "create_session"))).limit(1),
      ]);
      const pById = new Map(participants.map(p => [p.id, p]));
      const creationPayload = (creation[0]?.payload ?? {}) as Record<string, unknown>;
      const placementByParticipant = new Map(placements.map(p => [p.participantId, p]));
      const seatedByKey = new Map(placements.filter(p => p.state === "seated").map(p => [`${p.tableId}:${p.seatNumber}`, p.participantId]));
      const queueRows = placements.filter(p => p.state === "queued").sort((a, b) => a.queueNumber! - b.queueNumber!);
      return {
        session: {
          id: session.id, status: session.status, phase: started.length ? "running" : "pre_start", revision: session.revision, permanentTenTableNumber: session.permanentTenTableNumber, createdAt: session.createdAt.toISOString(),
          tournamentName: typeof creationPayload.tournamentName === "string" ? creationPayload.tournamentName : null,
          tournamentStartsAt: typeof creationPayload.tournamentStartsAt === "string" ? creationPayload.tournamentStartsAt : null,
          startingStack: Number.isSafeInteger(creationPayload.startingStack) ? Number(creationPayload.startingStack) : 50000,
          preparedTableCount: Number.isSafeInteger(creationPayload.preparedTableCount) ? Number(creationPayload.preparedTableCount) : 5,
        },
        tables: tables.map(t => ({
          id: t.id, tableNumber: t.tableNumber, state: t.state, isPermanentTen: t.isPermanentTen,
          seats: seats.filter(s => s.tableId === t.id).map(s => {
            const participantId = seatedByKey.get(`${t.id}:${s.seatNumber}`);
            const p = participantId ? pById.get(participantId) : undefined;
            return { number: s.seatNumber, enabled: s.enabled, participant: p ? { id: p.id, number: p.participantNumber, name: p.displayName } : null };
          }),
        })),
        participants: participants.map(p => {
          const place = placementByParticipant.get(p.id);
          return { id: p.id, number: p.participantNumber, name: p.displayName, arrivedAt: p.arrivedAt?.toISOString() ?? null, state: place?.state ?? "unseated", tableId: place?.tableId ?? null, seatNumber: place?.seatNumber ?? null, queueNumber: place?.queueNumber ?? null };
        }),
        queue: queueRows.map((place, i) => {
          const p = pById.get(place.participantId)!;
          return { participantId: p.id, participantNumber: p.participantNumber, displayName: p.displayName, queueNumber: place.queueNumber!, position: i + 1 };
        }),
        events: events.reverse().map(e => ({ sequence: e.sequence, command: e.command, payload: e.payload, createdAt: e.createdAt.toISOString() })),
      };
    }, { isolationLevel: "repeatable read" });
  }

  private async mutate<T extends Record<string, unknown>>(
    input: MutationInput, command: string, payload: Record<string, unknown>,
    action: (context: CommandContext) => Promise<T>,
    retry = 0,
  ): Promise<T & { revision: number }> {
    assertKey(input.key); assertRevision(input.expectedRevision);
    // expectedRevision is part of the command envelope. Reusing an idempotency
    // key with a different revision must not replay a different request.
    const payloadHash = hash({ expectedRevision: input.expectedRevision, payload });
    try { return await db.transaction(async tx => {
      const [session] = await tx.select().from(floorShadowSessions).where(eq(floorShadowSessions.id, input.sessionId)).for("update");
      if (!session) throw new ShadowFloorError("Тестовая сессия не найдена", 404);
      if (input.requiredStaffCapability) await this.requireStaffGrant(tx, session.id, input.actorId, input.requiredStaffCapability);
      const [receipt] = await tx.select().from(floorShadowIdempotencyReceipts).where(and(
        eq(floorShadowIdempotencyReceipts.sessionId, input.sessionId),
        eq(floorShadowIdempotencyReceipts.actorId, input.actorId),
        eq(floorShadowIdempotencyReceipts.idempotencyKey, input.key),
      )).limit(1);
      if (receipt) {
        if (receipt.command !== command || receipt.payloadHash !== payloadHash) throw new ShadowFloorError("Idempotency-Key уже использован с другой командой или данными", 409);
        return receipt.response as T & { revision: number };
      }
      if (session.status !== "active") throw new ShadowFloorError("Тестовая сессия закрыта", 409);
      if (session.revision !== input.expectedRevision) throw new ShadowFloorError("Состояние изменилось. Обновите shadow-сессию и повторите действие", 409, "REVISION_CONFLICT");
      const result = await action({ tx, session });
      const revision = session.revision + 1;
      await tx.update(floorShadowSessions).set({ revision, updatedAt: new Date() }).where(eq(floorShadowSessions.id, session.id));
      await tx.insert(floorShadowEvents).values({ sessionId: session.id, sequence: revision, actorId: input.actorId, command, payload: { ...payload, result } });
      const response = { ...result, revision } as T & { revision: number };
      await tx.insert(floorShadowIdempotencyReceipts).values({
        sessionId: session.id, actorId: input.actorId, idempotencyKey: input.key, command,
        payloadHash, response, eventSequence: revision,
      });
      return response;
    }, { isolationLevel: "serializable" }); } catch (error) {
      const code = postgresCode(error);
      if (code === "40001" && retry < 2) return this.mutate(input, command, payload, action, retry + 1);
      if (["23503", "23505", "23514"].includes(code)) {
        throw new ShadowFloorError("Действие конфликтует с текущей рассадкой или ограничениями сессии. Обновите экран.", 409);
      }
      throw error;
    }
  }

  async addParticipant(input: MutationInput) {
    return this.mutate(input, "participant_created", {}, async ({ tx, session }) => {
      const participantNumber = session.nextParticipantNumber;
      const name = `TEST Player ${String(participantNumber).padStart(3, "0")}`;
      const [p] = await tx.insert(floorShadowParticipants).values({ sessionId: session.id, participantNumber, displayName: name }).returning({ id: floorShadowParticipants.id });
      await tx.insert(floorShadowPlacements).values({ sessionId: session.id, participantId: p.id, state: "unseated" });
      await tx.update(floorShadowSessions).set({ nextParticipantNumber: participantNumber + 1 }).where(eq(floorShadowSessions.id, session.id));
      return { participantId: p.id, participantNumber, displayName: name };
    });
  }

  async simulateArrival(input: MutationInput & { participantId: string }) {
    return this.mutate(input, "arrival_simulated", { participantId: input.participantId }, async ({ tx, session }) => {
      const [p] = await tx.select().from(floorShadowParticipants).where(and(eq(floorShadowParticipants.sessionId, session.id), eq(floorShadowParticipants.id, input.participantId))).for("update");
      if (!p) throw new ShadowFloorError("Тестовый игрок не найден в этой сессии", 404);
      if (p.arrivedAt) throw new ShadowFloorError("Приход уже отмечен", 409);
      const sequence = session.nextArrivalSequence;
      const arrivedAt = new Date();
      await tx.update(floorShadowParticipants).set({ arrivedAt, arrivalSequence: sequence }).where(and(eq(floorShadowParticipants.sessionId, session.id), eq(floorShadowParticipants.id, p.id)));
      await tx.update(floorShadowSessions).set({ nextArrivalSequence: sequence + 1 }).where(eq(floorShadowSessions.id, session.id));
      return { participantId: p.id, arrivedAt: arrivedAt.toISOString(), arrivalSequence: sequence };
    });
  }

  /** One atomic Front Desk action: arrival plus a balanced random seat, or FIFO if no seat is available. */
  async admitPlayer(input: MutationInput & { participantId: string }) {
    return this.mutate(input, "player_admitted", { participantId: input.participantId }, async ({ tx, session }) => {
      const [started] = await tx.select({ sequence: floorShadowEvents.sequence }).from(floorShadowEvents)
        .where(and(eq(floorShadowEvents.sessionId, session.id), eq(floorShadowEvents.command, "play_started"))).limit(1);
      if (started) throw new ShadowFloorError("Игра уже началась. Для позднего допуска требуется выбор и подтверждение места Pit Boss", 409, "RUNNING_REQUIRES_PIT_BOSS_CONFIRMATION");
      const [participant] = await tx.select().from(floorShadowParticipants)
        .where(and(eq(floorShadowParticipants.sessionId, session.id), eq(floorShadowParticipants.id, input.participantId))).for("update");
      if (!participant) throw new ShadowFloorError("Игрок не найден в этой синтетической сессии", 404);
      if (participant.arrivedAt) throw new ShadowFloorError("Приход уже отмечен", 409, "PLAYER_ALREADY_ARRIVED");
      const [placement] = await tx.select().from(floorShadowPlacements)
        .where(and(eq(floorShadowPlacements.sessionId, session.id), eq(floorShadowPlacements.participantId, participant.id))).for("update");
      if (!placement || placement.state !== "unseated") throw new ShadowFloorError("Игрок уже размещён или находится в очереди", 409);

      const sequence = session.nextArrivalSequence;
      const arrivedAt = new Date();
      const ticketDefaults = await this.ticketDefaults(tx, session.id);
      await tx.update(floorShadowParticipants).set({ arrivedAt, arrivalSequence: sequence })
        .where(and(eq(floorShadowParticipants.sessionId, session.id), eq(floorShadowParticipants.id, participant.id)));
      await tx.update(floorShadowSessions).set({ nextArrivalSequence: sequence + 1 }).where(eq(floorShadowSessions.id, session.id));

      const [existingQueue] = await tx.select({ participantId: floorShadowPlacements.participantId }).from(floorShadowPlacements)
        .where(and(eq(floorShadowPlacements.sessionId, session.id), eq(floorShadowPlacements.state, "queued"))).limit(1);
      const [tables, seats, occupied] = await Promise.all([
        tx.select().from(floorShadowTables).where(and(eq(floorShadowTables.sessionId, session.id), eq(floorShadowTables.state, "open"))),
        tx.select().from(floorShadowSeats).where(and(eq(floorShadowSeats.sessionId, session.id), eq(floorShadowSeats.enabled, true))),
        tx.select({ tableId: floorShadowPlacements.tableId, seatNumber: floorShadowPlacements.seatNumber })
          .from(floorShadowPlacements).where(and(eq(floorShadowPlacements.sessionId, session.id), eq(floorShadowPlacements.state, "seated"))),
      ]);
      const tableCounts = new Map(tables.map(table => [table.id, 0]));
      for (const row of occupied) if (row.tableId) tableCounts.set(row.tableId, (tableCounts.get(row.tableId) ?? 0) + 1);
      const available = seats.filter(seat => tables.some(table => table.id === seat.tableId) &&
        !occupied.some(row => row.tableId === seat.tableId && row.seatNumber === seat.seatNumber));
      const ticketBase = { participantId: participant.id, participantNumber: participant.participantNumber, displayName: participant.displayName, ...ticketDefaults, issuedAt: arrivedAt.toISOString(), arrivalSequence: sequence };

      if (!available.length || existingQueue) {
        const joinedAt = new Date();
        await tx.update(floorShadowPlacements).set({ state: "queued", tableId: null, seatNumber: null, queueNumber: sequence, queueJoinedAt: joinedAt, updatedAt: joinedAt })
          .where(and(eq(floorShadowPlacements.sessionId, session.id), eq(floorShadowPlacements.participantId, participant.id)));
        return { ...ticketBase, placement: "queued", ticketKind: "waitlist", ticketNumber: `Q-${String(participant.participantNumber).padStart(4, "0")}`, queueNumber: sequence, queueJoinedAt: joinedAt.toISOString() };
      }

      // Prepared pool only; the policy helper keeps random tie and seat choice testable.
      const selected = chooseBalancedPreparedSeat(tables, available, tableCounts, randomInt);
      if (!selected) throw new ShadowFloorError("В подготовленном пуле не найдено свободное место", 409, "SHADOW_NO_PREPARED_SEAT");
      const { table, seat } = selected;
      await this.assertAvailableSeat(tx, session.id, table.id, seat.seatNumber);
      await tx.update(floorShadowPlacements).set({ state: "seated", tableId: table.id, seatNumber: seat.seatNumber, queueNumber: null, queueJoinedAt: null, updatedAt: new Date() })
        .where(and(eq(floorShadowPlacements.sessionId, session.id), eq(floorShadowPlacements.participantId, participant.id)));
      return { ...ticketBase, placement: "seated", ticketKind: "seat", ticketNumber: `S-${String(participant.participantNumber).padStart(4, "0")}`, tableId: table.id, tableNumber: table.tableNumber, seatNumber: seat.seatNumber };
    });
  }

  async startPlay(input: MutationInput) {
    return this.mutate(input, "play_started", {}, async ({ tx, session }) => {
      const [started] = await tx.select({ sequence: floorShadowEvents.sequence }).from(floorShadowEvents)
        .where(and(eq(floorShadowEvents.sessionId, session.id), eq(floorShadowEvents.command, "play_started"))).limit(1);
      if (started) throw new ShadowFloorError("Игра уже отмечена как начатая", 409, "SHADOW_PLAY_ALREADY_STARTED");
      return { sessionId: session.id, phase: "running", startedAt: new Date().toISOString() };
    });
  }

  /** Running-game admission requires Pit Boss confirmation of a legal blind position. */
  async admitRunningPlayer(input: MutationInput & { participantId: string; tableId?: string; seatNumber?: number; blindPositionConfirmed: boolean }) {
    if (input.seatNumber !== undefined) assertSeat(input.seatNumber);
    return this.mutate(input, "running_player_admitted", {
      participantId: input.participantId, tableId: input.tableId, seatNumber: input.seatNumber, blindPositionConfirmed: input.blindPositionConfirmed,
    }, async ({ tx, session }) => {
      const [started] = await tx.select({ sequence: floorShadowEvents.sequence }).from(floorShadowEvents)
        .where(and(eq(floorShadowEvents.sessionId, session.id), eq(floorShadowEvents.command, "play_started"))).limit(1);
      if (!started) throw new ShadowFloorError("Сначала используйте обычный предстартовый приём", 409, "SHADOW_PLAY_NOT_STARTED");
      const [participant] = await tx.select().from(floorShadowParticipants)
        .where(and(eq(floorShadowParticipants.sessionId, session.id), eq(floorShadowParticipants.id, input.participantId))).for("update");
      if (!participant) throw new ShadowFloorError("Игрок не найден в этой синтетической сессии", 404);
      if (participant.arrivedAt) throw new ShadowFloorError("Приход уже отмечен", 409, "PLAYER_ALREADY_ARRIVED");
      const [placement] = await tx.select().from(floorShadowPlacements)
        .where(and(eq(floorShadowPlacements.sessionId, session.id), eq(floorShadowPlacements.participantId, participant.id))).for("update");
      if (!placement || placement.state !== "unseated") throw new ShadowFloorError("Игрок уже размещён или находится в очереди", 409);
      const sequence = session.nextArrivalSequence;
      const arrivedAt = new Date();
      const ticketDefaults = await this.ticketDefaults(tx, session.id);
      await tx.update(floorShadowParticipants).set({ arrivedAt, arrivalSequence: sequence })
        .where(and(eq(floorShadowParticipants.sessionId, session.id), eq(floorShadowParticipants.id, participant.id)));
      await tx.update(floorShadowSessions).set({ nextArrivalSequence: sequence + 1 }).where(eq(floorShadowSessions.id, session.id));
      const [queueHead] = await tx.select({ participantId: floorShadowPlacements.participantId }).from(floorShadowPlacements)
        .where(and(eq(floorShadowPlacements.sessionId, session.id), eq(floorShadowPlacements.state, "queued"))).limit(1);
      const ticketBase = { participantId: participant.id, participantNumber: participant.participantNumber, displayName: participant.displayName, ...ticketDefaults, issuedAt: arrivedAt.toISOString(), arrivalSequence: sequence };
      const [openTables, enabledSeats, occupiedSeats] = await Promise.all([
        tx.select({ id: floorShadowTables.id }).from(floorShadowTables).where(and(eq(floorShadowTables.sessionId, session.id), eq(floorShadowTables.state, "open"))),
        tx.select({ tableId: floorShadowSeats.tableId, seatNumber: floorShadowSeats.seatNumber }).from(floorShadowSeats).where(and(eq(floorShadowSeats.sessionId, session.id), eq(floorShadowSeats.enabled, true))),
        tx.select({ tableId: floorShadowPlacements.tableId, seatNumber: floorShadowPlacements.seatNumber }).from(floorShadowPlacements).where(and(eq(floorShadowPlacements.sessionId, session.id), eq(floorShadowPlacements.state, "seated"))),
      ]);
      const hasAnyFreeSeat = enabledSeats.some(seat => openTables.some(table => table.id === seat.tableId) && !occupiedSeats.some(row => row.tableId === seat.tableId && row.seatNumber === seat.seatNumber));
      if (queueHead || !hasAnyFreeSeat) {
        const joinedAt = new Date();
        await tx.update(floorShadowPlacements).set({ state: "queued", queueNumber: sequence, queueJoinedAt: joinedAt, updatedAt: joinedAt })
          .where(and(eq(floorShadowPlacements.sessionId, session.id), eq(floorShadowPlacements.participantId, participant.id)));
        return { ...ticketBase, placement: "queued", ticketKind: "waitlist", ticketNumber: `Q-${String(participant.participantNumber).padStart(4, "0")}`, queueNumber: sequence, queueJoinedAt: joinedAt.toISOString() };
      }
      if (!input.tableId || input.seatNumber === undefined) throw new ShadowFloorError("Выберите место вместе с Pit Boss", 400, "RUNNING_SEAT_REQUIRED");
      if (!input.blindPositionConfirmed) throw new ShadowFloorError("Pit Boss должен подтвердить, что место допустимо относительно малого блайнда и кнопки", 400, "BLIND_POSITION_CONFIRMATION_REQUIRED");
      await this.assertAvailableSeat(tx, session.id, input.tableId, input.seatNumber);
      const [table] = await tx.select({ tableNumber: floorShadowTables.tableNumber }).from(floorShadowTables)
        .where(and(eq(floorShadowTables.sessionId, session.id), eq(floorShadowTables.id, input.tableId))).limit(1);
      if (!table) throw new ShadowFloorError("Стол не найден в этой сессии", 404);
      const joinedAt = new Date();
      await tx.update(floorShadowPlacements).set({ state: "seated", tableId: input.tableId, seatNumber: input.seatNumber, queueNumber: null, queueJoinedAt: null, updatedAt: joinedAt })
        .where(and(eq(floorShadowPlacements.sessionId, session.id), eq(floorShadowPlacements.participantId, participant.id)));
      return { ...ticketBase, placement: "seated", ticketKind: "seat", ticketNumber: `S-${String(participant.participantNumber).padStart(4, "0")}`, tableId: input.tableId, tableNumber: table.tableNumber, seatNumber: input.seatNumber };
    });
  }

  async queueParticipant(input: MutationInput & { participantId: string }) {
    return this.mutate(input, "participant_queued", { participantId: input.participantId }, async ({ tx, session }) => {
      const participant = await this.assertArrivedUnseated(tx, session.id, input.participantId);
      const queueNumber = participant.arrivalSequence!;
      const joinedAt = new Date();
      const ticketDefaults = await this.ticketDefaults(tx, session.id);
      await tx.update(floorShadowPlacements).set({ state: "queued", tableId: null, seatNumber: null, queueNumber, queueJoinedAt: joinedAt, updatedAt: joinedAt })
        .where(and(eq(floorShadowPlacements.sessionId, session.id), eq(floorShadowPlacements.participantId, input.participantId)));
      return { participantId: input.participantId, participantNumber: participant.participantNumber, displayName: participant.displayName, ...ticketDefaults, issuedAt: joinedAt.toISOString(), ticketNumber: `Q-${String(participant.participantNumber).padStart(4, "0")}`, queueNumber, queueJoinedAt: joinedAt.toISOString() };
    });
  }

  async seatParticipant(input: MutationInput & { participantId: string; tableId: string; seatNumber: number }) {
    assertSeat(input.seatNumber);
    return this.mutate(input, "participant_seated", { participantId: input.participantId, tableId: input.tableId, seatNumber: input.seatNumber }, async ({ tx, session }) => {
      const p = await this.assertArrivedUnseated(tx, session.id, input.participantId);
      const ticketDefaults = await this.ticketDefaults(tx, session.id);
      const [head] = await tx.select({ participantId: floorShadowPlacements.participantId }).from(floorShadowPlacements)
        .where(and(eq(floorShadowPlacements.sessionId, session.id), eq(floorShadowPlacements.state, "queued")))
        .orderBy(asc(floorShadowPlacements.queueNumber)).limit(1);
      if (head) throw new ShadowFloorError("Сначала предложите место следующему игроку физической очереди", 409);
      await this.assertAvailableSeat(tx, session.id, input.tableId, input.seatNumber);
      const [table] = await tx.select({ tableNumber: floorShadowTables.tableNumber }).from(floorShadowTables).where(and(eq(floorShadowTables.sessionId, session.id), eq(floorShadowTables.id, input.tableId)));
      if (!table) throw new ShadowFloorError("Стол не найден в этой сессии", 404);
      const [placement] = await tx.select().from(floorShadowPlacements).where(and(eq(floorShadowPlacements.sessionId, session.id), eq(floorShadowPlacements.participantId, p.id)));
      await tx.update(floorShadowPlacements).set({ state: "seated", tableId: input.tableId, seatNumber: input.seatNumber, queueJoinedAt: null, updatedAt: new Date() })
        .where(and(eq(floorShadowPlacements.sessionId, session.id), eq(floorShadowPlacements.participantId, p.id)));
      return { participantId: p.id, participantNumber: p.participantNumber, displayName: p.displayName, ...ticketDefaults, issuedAt: new Date().toISOString(), ticketNumber: `S-${String(p.participantNumber).padStart(4, "0")}`, tableId: input.tableId, tableNumber: table.tableNumber, seatNumber: input.seatNumber, previousQueueNumber: placement?.queueNumber ?? null };
    });
  }

  async seatNext(input: MutationInput & { tableId: string; seatNumber: number; blindPositionConfirmed?: boolean }) {
    assertSeat(input.seatNumber);
    return this.mutate(input, "queue_head_seated", { tableId: input.tableId, seatNumber: input.seatNumber, blindPositionConfirmed: Boolean(input.blindPositionConfirmed) }, async ({ tx, session }) => {
      const [started] = await tx.select({ sequence: floorShadowEvents.sequence }).from(floorShadowEvents)
        .where(and(eq(floorShadowEvents.sessionId, session.id), eq(floorShadowEvents.command, "play_started"))).limit(1);
      if (started && !input.blindPositionConfirmed) throw new ShadowFloorError("Pit Boss должен подтвердить допустимость места относительно SB и кнопки", 400, "BLIND_POSITION_CONFIRMATION_REQUIRED");
      const [head] = await tx.select().from(floorShadowPlacements).where(and(eq(floorShadowPlacements.sessionId, session.id), eq(floorShadowPlacements.state, "queued")))
        .orderBy(asc(floorShadowPlacements.queueNumber)).limit(1).for("update");
      if (!head) throw new ShadowFloorError("Физическая очередь пуста", 409);
      const [[participant], [table]] = await Promise.all([
        tx.select({ participantNumber: floorShadowParticipants.participantNumber, displayName: floorShadowParticipants.displayName }).from(floorShadowParticipants).where(and(eq(floorShadowParticipants.sessionId, session.id), eq(floorShadowParticipants.id, head.participantId))),
        tx.select({ tableNumber: floorShadowTables.tableNumber }).from(floorShadowTables).where(and(eq(floorShadowTables.sessionId, session.id), eq(floorShadowTables.id, input.tableId))),
      ]);
      if (!participant || !table) throw new ShadowFloorError("Не удалось зафиксировать данные билета из события", 409);
      const ticketDefaults = await this.ticketDefaults(tx, session.id);
      await this.assertAvailableSeat(tx, session.id, input.tableId, input.seatNumber);
      await tx.update(floorShadowPlacements).set({ state: "seated", tableId: input.tableId, seatNumber: input.seatNumber, queueJoinedAt: null, updatedAt: new Date() })
        .where(and(eq(floorShadowPlacements.sessionId, session.id), eq(floorShadowPlacements.participantId, head.participantId)));
      return { participantId: head.participantId, participantNumber: participant.participantNumber, displayName: participant.displayName, ...ticketDefaults, issuedAt: new Date().toISOString(), ticketNumber: `S-${String(participant.participantNumber).padStart(4, "0")}`, tableId: input.tableId, tableNumber: table.tableNumber, seatNumber: input.seatNumber, queueNumber: head.queueNumber };
    });
  }

  async moveParticipant(input: MutationInput & { participantId: string; tableId: string; seatNumber: number }) {
    assertSeat(input.seatNumber);
    return this.mutate(input, "participant_moved", { participantId: input.participantId, tableId: input.tableId, seatNumber: input.seatNumber }, async ({ tx, session }) => {
      const [current] = await tx.select().from(floorShadowPlacements).where(and(eq(floorShadowPlacements.sessionId, session.id), eq(floorShadowPlacements.participantId, input.participantId))).for("update");
      if (!current || current.state !== "seated") throw new ShadowFloorError("Игрок сейчас не сидит за столом", 409);
      await this.assertAvailableSeat(tx, session.id, input.tableId, input.seatNumber);
      await tx.update(floorShadowPlacements).set({ tableId: input.tableId, seatNumber: input.seatNumber, updatedAt: new Date() }).where(and(eq(floorShadowPlacements.sessionId, session.id), eq(floorShadowPlacements.participantId, input.participantId)));
      return { participantId: input.participantId, from: { tableId: current.tableId, seatNumber: current.seatNumber }, to: { tableId: input.tableId, seatNumber: input.seatNumber } };
    });
  }

  async swapParticipants(input: MutationInput & { participantA: string; participantB: string }) {
    if (input.participantA === input.participantB) throw new ShadowFloorError("Для обмена выберите двух разных игроков", 400);
    return this.mutate(input, "participants_swapped", { participantA: input.participantA, participantB: input.participantB }, async ({ tx, session }) => {
      const rows = await tx.select().from(floorShadowPlacements).where(and(eq(floorShadowPlacements.sessionId, session.id), sql`${floorShadowPlacements.participantId} in (${input.participantA}::uuid, ${input.participantB}::uuid)`)).for("update");
      const a = rows.find(x => x.participantId === input.participantA), b = rows.find(x => x.participantId === input.participantB);
      if (!a || !b || a.state !== "seated" || b.state !== "seated") throw new ShadowFloorError("Оба игрока должны быть посажены", 409);
      await tx.update(floorShadowPlacements).set({ state: "unseated", tableId: null, seatNumber: null, queueJoinedAt: null })
        .where(and(eq(floorShadowPlacements.sessionId, session.id), sql`${floorShadowPlacements.participantId} in (${input.participantA}::uuid, ${input.participantB}::uuid)`));
      await tx.update(floorShadowPlacements).set({ state: "seated", tableId: b.tableId, seatNumber: b.seatNumber, updatedAt: new Date() })
        .where(and(eq(floorShadowPlacements.sessionId, session.id), eq(floorShadowPlacements.participantId, input.participantA)));
      await tx.update(floorShadowPlacements).set({ state: "seated", tableId: a.tableId, seatNumber: a.seatNumber, updatedAt: new Date() })
        .where(and(eq(floorShadowPlacements.sessionId, session.id), eq(floorShadowPlacements.participantId, input.participantB)));
      return { participantA: input.participantA, participantB: input.participantB, result: "swapped" };
    });
  }

  async batchMoveParticipants(input: MutationInput & { moves: Array<{ participantId: string; tableId: string; seatNumber: number }>; blindPositionConfirmed: boolean }) {
    const moves = input.moves;
    if (!Array.isArray(moves) || moves.length < 1 || moves.length > 50) throw new ShadowFloorError("План должен содержать от 1 до 50 перемещений", 400, "MOVE_PLAN_INVALID");
    const participantIds = moves.map(move => move.participantId);
    const destinationKeys = moves.map(move => `${move.tableId}:${move.seatNumber}`);
    if (new Set(participantIds).size !== participantIds.length || new Set(destinationKeys).size !== destinationKeys.length) {
      throw new ShadowFloorError("В плане повторяется игрок или конечное место", 400, "MOVE_PLAN_DUPLICATE");
    }
    for (const move of moves) assertSeat(move.seatNumber);
    return this.mutate(input, "participants_repositioned", { moves, blindPositionConfirmed: input.blindPositionConfirmed }, async ({ tx, session }) => {
      const [started] = await tx.select({ sequence: floorShadowEvents.sequence }).from(floorShadowEvents)
        .where(and(eq(floorShadowEvents.sessionId, session.id), eq(floorShadowEvents.command, "play_started"))).limit(1);
      if (started && !input.blindPositionConfirmed) throw new ShadowFloorError("В работающей игре Pit Boss должен подтвердить проверку позиций блайндов и кнопки", 400, "BLIND_POSITION_CONFIRMATION_REQUIRED");
      const placements = await tx.select().from(floorShadowPlacements).where(and(
        eq(floorShadowPlacements.sessionId, session.id), inArray(floorShadowPlacements.participantId, participantIds),
      )).for("update");
      if (placements.length !== moves.length || placements.some(item => item.state !== "seated")) {
        throw new ShadowFloorError("Каждый игрок плана должен сейчас занимать место в этой сессии", 409, "MOVE_PLAN_SOURCE_STALE");
      }
      const tables = await tx.select().from(floorShadowTables).where(and(
        eq(floorShadowTables.sessionId, session.id), inArray(floorShadowTables.id, [...new Set(moves.map(move => move.tableId))]),
      )).for("update");
      const seats = await tx.select().from(floorShadowSeats).where(and(
        eq(floorShadowSeats.sessionId, session.id), inArray(floorShadowSeats.tableId, [...new Set(moves.map(move => move.tableId))]),
      )).for("update");
      const tableById = new Map(tables.map(table => [table.id, table]));
      const seatByKey = new Map(seats.map(seat => [`${seat.tableId}:${seat.seatNumber}`, seat]));
      for (const move of moves) {
        const table = tableById.get(move.tableId);
        const seat = seatByKey.get(`${move.tableId}:${move.seatNumber}`);
        if (!table || table.state !== "open" || !seat?.enabled) throw new ShadowFloorError("Целевой стол закрыт или место не подготовлено", 409, "MOVE_PLAN_TARGET_INVALID");
      }
      const occupied = await tx.select().from(floorShadowPlacements).where(and(
        eq(floorShadowPlacements.sessionId, session.id), eq(floorShadowPlacements.state, "seated"),
      ));
      const moving = new Set(participantIds);
      const occupiedBySeat = new Map(occupied.map(item => [`${item.tableId}:${item.seatNumber}`, item.participantId]));
      for (const move of moves) {
        const occupant = occupiedBySeat.get(`${move.tableId}:${move.seatNumber}`);
        if (occupant && !moving.has(occupant)) throw new ShadowFloorError("Конечное место занято игроком, которого нет в плане", 409, "MOVE_PLAN_TARGET_OCCUPIED");
      }
      const people = await tx.select({ id: floorShadowParticipants.id, name: floorShadowParticipants.displayName }).from(floorShadowParticipants)
        .where(and(eq(floorShadowParticipants.sessionId, session.id), inArray(floorShadowParticipants.id, participantIds)));
      const nameById = new Map(people.map(person => [person.id, person.name]));
      const before = moves.map(move => {
        const placement = placements.find(item => item.participantId === move.participantId)!;
        const table = tables.find(item => item.id === placement.tableId)!;
        return { participantId: move.participantId, name: nameById.get(move.participantId) ?? "Игрок", from: { tableId: table.id, tableNumber: table.tableNumber, seatNumber: placement.seatNumber! }, to: { tableId: move.tableId, tableNumber: tableById.get(move.tableId)!.tableNumber, seatNumber: move.seatNumber } };
      });
      // Clear then reassign inside one transaction so swaps and cycles do not hit the
      // unique active-seat index between steps. No intermediate state can commit.
      await tx.update(floorShadowPlacements).set({ state: "unseated", tableId: null, seatNumber: null, queueNumber: null, queueJoinedAt: null, updatedAt: new Date() })
        .where(and(eq(floorShadowPlacements.sessionId, session.id), inArray(floorShadowPlacements.participantId, participantIds)));
      for (const move of moves) {
        await tx.update(floorShadowPlacements).set({ state: "seated", tableId: move.tableId, seatNumber: move.seatNumber, updatedAt: new Date() })
          .where(and(eq(floorShadowPlacements.sessionId, session.id), eq(floorShadowPlacements.participantId, move.participantId)));
      }
      return { moves: before, appliedAtomically: true };
    });
  }

  async releaseSeat(input: MutationInput & { participantId: string }) {
    return this.mutate(input, "seat_released", { participantId: input.participantId }, async ({ tx, session }) => {
      const [p] = await tx.select().from(floorShadowPlacements).where(and(eq(floorShadowPlacements.sessionId, session.id), eq(floorShadowPlacements.participantId, input.participantId))).for("update");
      if (!p || p.state !== "seated") throw new ShadowFloorError("У игрока нет занятого места", 409);
      await tx.update(floorShadowPlacements).set({ state: "unseated", tableId: null, seatNumber: null, queueJoinedAt: null, updatedAt: new Date() })
        .where(and(eq(floorShadowPlacements.sessionId, session.id), eq(floorShadowPlacements.participantId, input.participantId)));
      return { participantId: input.participantId, released: true };
    });
  }

  async setTableState(input: MutationInput & { tableId: string; state: "open" | "closed" }) {
    return this.mutate(input, "table_state_changed", { tableId: input.tableId, state: input.state }, async ({ tx, session }) => {
      const [table] = await tx.select().from(floorShadowTables).where(and(eq(floorShadowTables.sessionId, session.id), eq(floorShadowTables.id, input.tableId))).for("update");
      if (!table) throw new ShadowFloorError("Стол не найден в этой сессии", 404);
      if (input.state === "closed") {
        const [occupied] = await tx.select({ participantId: floorShadowPlacements.participantId }).from(floorShadowPlacements).where(and(eq(floorShadowPlacements.sessionId, session.id), eq(floorShadowPlacements.tableId, table.id), eq(floorShadowPlacements.state, "seated"))).limit(1);
        if (occupied) throw new ShadowFloorError("Нельзя закрыть занятый стол", 409);
      }
      await tx.update(floorShadowTables).set({ state: input.state, updatedAt: new Date() }).where(and(eq(floorShadowTables.sessionId, session.id), eq(floorShadowTables.id, table.id)));
      return { tableId: table.id, tableNumber: table.tableNumber, state: input.state };
    });
  }

  async addTable(input: MutationInput) {
    return this.mutate(input, "table_added", {}, async ({ tx, session }) => {
      const tableNumber = session.nextTableNumber;
      const [table] = await tx.insert(floorShadowTables).values({ sessionId: session.id, tableNumber, seatLimit: 9, isPermanentTen: false }).returning({ id: floorShadowTables.id });
      await tx.insert(floorShadowSeats).values(Array.from({ length: 10 }, (_, i) => ({ sessionId: session.id, tableId: table.id, seatNumber: i + 1, enabled: i < 9 })));
      await tx.update(floorShadowSessions).set({ nextTableNumber: tableNumber + 1 }).where(eq(floorShadowSessions.id, session.id));
      return { tableId: table.id, tableNumber, seatLimit: 9 };
    });
  }

  async setTenthSeat(input: MutationInput & { tableId: string; enabled: boolean }) {
    return this.mutate(input, "tenth_seat_changed", { tableId: input.tableId, enabled: input.enabled }, async ({ tx, session }) => {
      const [table] = await tx.select().from(floorShadowTables).where(and(eq(floorShadowTables.sessionId, session.id), eq(floorShadowTables.id, input.tableId))).for("update");
      if (!table) throw new ShadowFloorError("Стол не найден в этой сессии", 404);
      if (!input.enabled && table.isPermanentTen) throw new ShadowFloorError("Десятое место этого стола постоянно включено", 409);
      const [seat] = await tx.select().from(floorShadowSeats).where(and(eq(floorShadowSeats.sessionId, session.id), eq(floorShadowSeats.tableId, table.id), eq(floorShadowSeats.seatNumber, 10))).for("update");
      if (!seat) throw new ShadowFloorError("Десятое место не настроено", 500);
      await tx.update(floorShadowSeats).set({ enabled: input.enabled }).where(and(eq(floorShadowSeats.sessionId, session.id), eq(floorShadowSeats.tableId, table.id), eq(floorShadowSeats.seatNumber, 10)));
      await tx.update(floorShadowTables).set({ seatLimit: input.enabled ? 10 : 9, updatedAt: new Date() }).where(and(eq(floorShadowTables.sessionId, session.id), eq(floorShadowTables.id, table.id)));
      return { tableId: table.id, tableNumber: table.tableNumber, enabled: input.enabled };
    });
  }

  async archiveSession(input: MutationInput) {
    return this.mutate(input, "session_archived", {}, async ({ tx, session }) => {
      await tx.update(floorShadowSessions).set({ status: "archived" }).where(eq(floorShadowSessions.id, session.id));
      return { sessionId: session.id, status: "archived" };
    });
  }

  private async assertArrivedUnseated(tx: CommandContext["tx"], sessionId: string, participantId: string) {
    const [p] = await tx.select().from(floorShadowParticipants).where(and(eq(floorShadowParticipants.sessionId, sessionId), eq(floorShadowParticipants.id, participantId))).for("update");
    if (!p) throw new ShadowFloorError("Тестовый игрок не найден в этой сессии", 404);
    if (!p.arrivedAt) throw new ShadowFloorError("Сначала отметьте тестовый приход", 409);
    const [placement] = await tx.select().from(floorShadowPlacements).where(and(eq(floorShadowPlacements.sessionId, sessionId), eq(floorShadowPlacements.participantId, participantId))).for("update");
    if (!placement || placement.state !== "unseated") throw new ShadowFloorError("Игрок уже сидит или ожидает в очереди", 409);
    return p;
  }

  private async assertAvailableSeat(tx: CommandContext["tx"], sessionId: string, tableId: string, seatNumber: number) {
    const [seat] = await tx.select().from(floorShadowSeats).where(and(eq(floorShadowSeats.sessionId, sessionId), eq(floorShadowSeats.tableId, tableId), eq(floorShadowSeats.seatNumber, seatNumber)));
    const [table] = await tx.select().from(floorShadowTables).where(and(eq(floorShadowTables.sessionId, sessionId), eq(floorShadowTables.id, tableId)));
    if (!table || !seat) throw new ShadowFloorError("Стол или место не найдены в этой сессии", 404);
    if (table.state !== "open" || !seat.enabled) throw new ShadowFloorError("Стол закрыт или место выключено", 409);
    const [occupied] = await tx.select({ participantId: floorShadowPlacements.participantId }).from(floorShadowPlacements).where(and(eq(floorShadowPlacements.sessionId, sessionId), eq(floorShadowPlacements.tableId, tableId), eq(floorShadowPlacements.seatNumber, seatNumber), eq(floorShadowPlacements.state, "seated"))).limit(1);
    if (occupied) throw new ShadowFloorError("Это место уже занято", 409);
  }
}

export const postgresShadowFloorRepository = new PostgresShadowFloorRepository();
