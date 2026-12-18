import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import * as schema from "@/lib/db/schema";
import type { db as Database } from "@/lib/db";

const url = process.env.FLOOR_SHADOW_POSTGRES_TEST_URL;
if (url) {
  const parsed = new URL(url);
  if (process.env.FLOOR_SHADOW_DISPOSABLE_DATABASE !== "true" || !["localhost", "127.0.0.1"].includes(parsed.hostname) || parsed.pathname !== "/reraise" || parsed.username !== "reraise") {
    throw new Error("Floor Shadow integration tests require the explicit disposable localhost PostgreSQL database");
  }
}
const h = vi.hoisted(() => ({ db: null as unknown as typeof Database, cookie: "" }));
vi.mock("@/lib/db", () => ({ db: new Proxy({}, { get(_target, key) { const value = Reflect.get(h.db, key); return typeof value === "function" ? value.bind(h.db) : value; } }) }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: (name: string) => name === "reraise_session" && h.cookie ? { value: h.cookie } : undefined }),
}));
const { postgresShadowFloorRepository: repo } = await import("@/lib/repositories/floor-shadow/PostgresShadowFloorRepository");
const { GET: listSessions, POST: createSessionRoute } = await import("@/app/api/admin/floor-control/shadow/sessions/route");
const { POST: commandRoute } = await import("@/app/api/admin/floor-control/shadow/sessions/[sessionId]/commands/route");
const { signSession } = await import("@/lib/telegram-web-session");
let client: ReturnType<typeof postgres>;
const actorId = randomUUID();
const operatorId = randomUUID();
const canonicalPlayerId = randomUUID();
const dealerPlayerId = randomUUID();
const canonicalTournamentId = randomUUID();
const completedTournamentId = randomUUID();
const pkoTournamentId = randomUUID();
const seasonId = randomUUID();
const canonicalRegistrationId = randomUUID();
const completedRegistrationId = randomUUID();
const key = () => randomUUID();
const canonicalTables = [
  "players", "tournaments", "registrations", "tournament_attendance", "tournament_live_entries",
  "tournament_rebuy_state", "tournament_player_eliminations", "tournament_operations",
  "tournament_operation_audit", "tournament_late_registration", "tournament_pko_events", "results",
  "seasons", "season_rating_exclusions", "player_achievements", "dealer_profiles", "dealer_shifts", "admin_shifts",
];

async function newSession(scoringRulesVersion: "current" | "bounty_rebalance_v1" = "current") { return repo.createSession({ actorId, idempotencyKey: key(), scoringRulesVersion }); }
async function participant(sessionId: string, revision: number) {
  const added = await repo.addParticipant({ sessionId, actorId, key: key(), expectedRevision: revision });
  const arrived = await repo.simulateArrival({ sessionId, actorId, key: key(), expectedRevision: added.revision, participantId: added.participantId });
  return { ...added, revision: arrived.revision };
}
async function canonicalCounts(): Promise<Record<string, { count: number; fingerprint: string }>> {
  const rows = await Promise.all(canonicalTables.map(async table => {
    const [row] = await client`SELECT count(*)::int AS n, md5(COALESCE(string_agg(to_jsonb(t)::text, '' ORDER BY to_jsonb(t)::text), '')) AS fingerprint FROM ${client(table)} AS t`;
    return [table, { count: row.n, fingerprint: row.fingerprint }] as const;
  }));
  return Object.fromEntries(rows);
}

describe.runIf(!!url)("Shadow Floor isolated core on disposable PostgreSQL", () => {
  let canonicalBefore: Record<string, { count: number; fingerprint: string }>;
  beforeAll(async () => {
    client = postgres(url!, { max: 12, onnotice: () => {} });
    h.db = drizzle(client, { schema });
    process.env.SESSION_SECRET = "floor-shadow-disposable-auth-secret";
    process.env.RERAISE_SHADOW_FLOOR_ENABLED = "true";
    await h.db.insert(schema.players).values([
      { id: actorId, displayName: "Shadow Integration Admin", role: "admin" },
      { id: operatorId, displayName: "Shadow Integration Operator", role: "operator" },
      { id: canonicalPlayerId, displayName: "Canonical Fixture Player", role: "player" },
      { id: dealerPlayerId, displayName: "Canonical Fixture Dealer", role: "player" },
    ]);
    await h.db.insert(schema.seasons).values({ id: seasonId, title: "Disposable Shadow Season", startDate: "2026-12-01", endDate: "2027-02-28", isActive: false });
    await h.db.insert(schema.tournaments).values([
      { id: canonicalTournamentId, title: "Disposable canonical live fixture", startAt: new Date("2026-12-10T12:00:00Z"), maxPlayers: 46, status: "open", kind: "free", tournamentType: "classic", seasonId },
      { id: completedTournamentId, title: "Disposable canonical completed fixture", startAt: new Date("2026-12-08T12:00:00Z"), maxPlayers: 10, status: "open", kind: "free", tournamentType: "classic", seasonId },
      { id: pkoTournamentId, title: "Disposable canonical PKO fixture", startAt: new Date("2026-12-12T12:00:00Z"), maxPlayers: 46, status: "open", kind: "free", tournamentType: "progressive_knockout", seasonId },
    ]);
    await h.db.insert(schema.registrations).values({ id: canonicalRegistrationId, tournamentId: canonicalTournamentId, playerId: canonicalPlayerId, status: "registered" });
    await h.db.insert(schema.registrations).values([
      { id: completedRegistrationId, tournamentId: completedTournamentId, playerId: canonicalPlayerId, status: "attended" },
      { tournamentId: pkoTournamentId, playerId: canonicalPlayerId, status: "registered" },
    ]);
    await h.db.insert(schema.tournamentAttendance).values({ tournamentId: canonicalTournamentId, playerId: canonicalPlayerId, arrived: true });
    await h.db.insert(schema.tournamentLiveEntries).values({ tournamentId: canonicalTournamentId, playerId: canonicalPlayerId, registrationId: canonicalRegistrationId, arrived: true, rebuys: 2, addons: 1, knockouts: 1 });
    await h.db.insert(schema.tournamentRebuyState).values({ tournamentId: canonicalTournamentId, playerId: canonicalPlayerId, rebuys: 2, addons: 1 });
    await h.db.insert(schema.tournamentOperations).values({ tournamentId: canonicalTournamentId, playerId: canonicalPlayerId, paid: true, knockouts: 1, version: 1, updatedBy: actorId });
    await h.db.insert(schema.tournamentOperationAudit).values({ tournamentId: canonicalTournamentId, playerId: canonicalPlayerId, actorId, before: { paid: false }, after: { paid: true, knockouts: 1 } });
    await h.db.insert(schema.tournamentPlayerEliminations).values({ tournamentId: completedTournamentId, playerId: canonicalPlayerId, eliminated: true, eliminatedAt: new Date("2026-12-08T14:00:00Z") });
    await h.db.insert(schema.tournamentLateRegistration).values({
      tournamentId: completedTournamentId, arrivedPlayersCount: 1, initialStacksCount: 1, totalEntriesCount: 2,
      rebuysCount: 1, addonsCount: 0, tournamentType: "classic", ratingFormulaVersion: "v2",
      ratingPlaces: [{ place: 1, points: 15 }], closedAt: new Date("2026-12-08T13:00:00Z"),
    });
    await h.db.insert(schema.tournamentPkoEvents).values({
      tournamentId: pkoTournamentId, sequence: 1, eventId: "fixture-pko-entry-1", actorId,
      eventData: { eventId: "fixture-pko-entry-1", kind: "entry", entryId: "fixture-pko-entry-1", playerId: canonicalPlayerId, startingBounty: 6 },
    });
    await h.db.insert(schema.results).values({
      tournamentId: completedTournamentId, playerId: canonicalPlayerId, seasonId, place: 1, reentries: 1, addons: 0,
      knockouts: 1, bossKnockouts: 0, freeReentries: 0, mysteryBountyPoints: 0, ratingPoints: 17, arrived: true,
      participationPoints: 2, knockoutPoints: 5, bossBountyPoints: 0, itmPoints: 10,
    });
    await h.db.insert(schema.playerAchievements).values({ playerId: canonicalPlayerId, achievementCode: "shadow-fixture-completed", currentValue: 3, completedAt: new Date("2026-12-08T14:00:00Z") });
    await h.db.insert(schema.seasonRatingExclusions).values({ seasonId, playerId: dealerPlayerId, createdByPlayerId: actorId, reason: "Synthetic isolation fixture" });
    await h.db.insert(schema.dealerProfiles).values({ playerId: dealerPlayerId, isActive: true, hourlyRateRub: 700 });
    await h.db.insert(schema.dealerShifts).values({
      dealerPlayerId, startedAt: new Date("2026-12-08T10:00:00Z"), endedAt: new Date("2026-12-08T12:00:00Z"),
      hourlyRateRub: 700, workedMinutes: 120, paidHours: 2, amountRub: 1400, taxiAllowanceRub: 500,
      tournamentId: completedTournamentId, createdByPlayerId: actorId, endedByPlayerId: actorId,
    });
    await h.db.insert(schema.adminShifts).values({
      adminPlayerId: actorId, startedAt: new Date("2026-12-08T09:00:00Z"), endedAt: new Date("2026-12-08T13:00:00Z"),
      amountRub: 4000, tournamentId: completedTournamentId, createdByPlayerId: actorId, endedByPlayerId: actorId,
    });
    // Seed historical facts while open, then freeze the canonical fixture as completed.
    await h.db.update(schema.tournaments).set({ status: "completed" }).where(eq(schema.tournaments.id, completedTournamentId));
    canonicalBefore = await canonicalCounts();
    for (const table of canonicalTables) expect(canonicalBefore[table].count, `${table} fixture must be non-empty`).toBeGreaterThan(0);
  });
  afterAll(async () => { if (client) { expect(await canonicalCounts()).toEqual(canonicalBefore); await client.end(); } });

  it("enforces expiring session grants for Front Desk, Pit Boss and table-scoped Dealer", async () => {
    const { grantAdminShadowStaffAccess, executeStaffShadowCommand, readDealerShadowTable } = await import("@/features/floor-shadow-staff");
    const session = await newSession();
    const added = await repo.addParticipant({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: session.revision });
    h.cookie = signSession(operatorId);
    await expect(executeStaffShadowCommand(session.sessionId, key(), { command: "simulate_arrival", expectedRevision: added.revision, participantId: added.participantId })).rejects.toMatchObject({ status: 403 });
    h.cookie = signSession(actorId);
    const frontGrant = await grantAdminShadowStaffAccess({ sessionId: session.sessionId, idempotencyKey: key(), expectedRevision: added.revision, targetActorId: operatorId, capability: "front_desk", grantId: key(), expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString() });
    h.cookie = signSession(operatorId);
    const arrival = await executeStaffShadowCommand(session.sessionId, key(), { command: "simulate_arrival", expectedRevision: frontGrant.revision, participantId: added.participantId });
    await expect(executeStaffShadowCommand(session.sessionId, key(), { command: "add_table", expectedRevision: arrival.revision })).rejects.toMatchObject({ status: 403 });
    h.cookie = signSession(actorId);
    await expect(grantAdminShadowStaffAccess({ sessionId: session.sessionId, idempotencyKey: key(), expectedRevision: arrival.revision, targetActorId: operatorId, capability: "front_desk", grantId: key(), expiresAt: new Date(Date.now() - 1000).toISOString() })).rejects.toMatchObject({ status: 400 });
    const pitGrant = await grantAdminShadowStaffAccess({ sessionId: session.sessionId, idempotencyKey: key(), expectedRevision: arrival.revision, targetActorId: operatorId, capability: "pit_boss", grantId: key(), expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString() });
    h.cookie = signSession(operatorId);
    const extraTable = await executeStaffShadowCommand(session.sessionId, key(), { command: "add_table", expectedRevision: pitGrant.revision });
    expect("tableNumber" in extraTable ? extraTable.tableNumber : null).toBe(6);
    h.cookie = signSession(actorId);
    const snapshot = await repo.readSession(session.sessionId);
    const dealerGrant = await grantAdminShadowStaffAccess({ sessionId: session.sessionId, idempotencyKey: key(), expectedRevision: snapshot.session.revision, targetActorId: dealerPlayerId, capability: "dealer_view", grantId: key(), tableId: snapshot.tables[0].id, expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString() });
    h.cookie = signSession(dealerPlayerId);
    const dealerView = await readDealerShadowTable(session.sessionId);
    expect(dealerView.table.id).toBe(snapshot.tables[0].id);
    expect(dealerView.table.seats).toHaveLength(10);
    expect(dealerView.participants).toHaveLength(0);
    expect(dealerView.capability).toBe("dealer_view");
    h.cookie = signSession(actorId);
    const revoked = await repo.revokeStaffAccess({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: dealerGrant.revision, grantId: frontGrant.grantId });
    const allRevoked = await repo.revokeStaffAccess({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: revoked.revision, grantId: pitGrant.grantId });
    h.cookie = signSession(operatorId);
    await expect(executeStaffShadowCommand(session.sessionId, key(), { command: "queue_participant", expectedRevision: allRevoked.revision, participantId: added.participantId })).rejects.toMatchObject({ status: 403 });
    h.cookie = "";
  });

  it("creates 5 tables at 46 seats, expands to 50, then permits additional tables", async () => {
    const session = await newSession();
    const snapshot = await repo.readSession(session.sessionId);
    expect(snapshot.tables).toHaveLength(5);
    expect(snapshot.tables.flatMap(t => t.seats).filter(s => s.enabled)).toHaveLength(46);
    let revision = session.revision;
    for (const table of snapshot.tables.filter(t => !t.isPermanentTen)) {
      revision = (await repo.setTenthSeat({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: revision, tableId: table.id, enabled: true })).revision;
    }
    const expanded = await repo.readSession(session.sessionId);
    expect(expanded.tables.flatMap(t => t.seats).filter(s => s.enabled)).toHaveLength(50);
    const extra = await repo.addTable({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: revision });
    expect(extra.tableNumber).toBe(6);
    expect((await repo.readSession(session.sessionId)).tables).toHaveLength(6);
  });

  it("keeps FIFO ticket numbers by arrival even when staff queues participants in a different order", async () => {
    const session = await newSession();
    const a = await participant(session.sessionId, session.revision);
    const b = await participant(session.sessionId, a.revision);
    const afterB = await repo.queueParticipant({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: b.revision, participantId: b.participantId });
    await repo.queueParticipant({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: afterB.revision, participantId: a.participantId });
    const snapshot = await repo.readSession(session.sessionId);
    expect(snapshot.queue.map(q => q.participantId)).toEqual([a.participantId, b.participantId]);
    expect(snapshot.queue.map(q => q.queueNumber)).toEqual([1, 2]);
    const seated = await repo.seatNext({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: snapshot.session.revision, tableId: snapshot.tables[0].id, seatNumber: 1 });
    expect(seated.participantId).toBe(a.participantId);
    expect((await repo.readSession(session.sessionId)).queue[0].participantId).toBe(b.participantId);
  });

  it("admits atomically by filling the first prepared table before the next", async () => {
    const session = await newSession();
    let revision = session.revision;
    const ids: string[] = [];
    for (let i = 0; i < 11; i += 1) {
      const added = await repo.addParticipant({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: revision });
      revision = added.revision;
      ids.push(added.participantId);
    }
    const results = [];
    for (const participantId of ids) {
      const admitted = await repo.admitPlayer({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: revision, participantId });
      revision = admitted.revision;
      results.push(admitted);
    }
    const snapshot = await repo.readSession(session.sessionId);
    const occupancy = snapshot.tables.map(table => table.seats.filter(seat => seat.participant).length);
    expect(occupancy).toEqual([10, 1, 0, 0, 0]);
    expect(snapshot.participants.filter(player => player.number <= 10).every(player => player.tableId === snapshot.tables[0].id)).toBe(true);
    expect(snapshot.participants.find(player => player.number === 11)?.tableId).toBe(snapshot.tables[1].id);
    expect(results.every(result => result.placement === "seated" && result.ticketKind === "seat" && typeof result.ticketNumber === "string")).toBe(true);
    expect(snapshot.participants.every(player => player.arrivedAt && player.state === "seated")).toBe(true);
    expect(snapshot.events.filter(event => event.command === "player_admitted")).toHaveLength(11);
  });

  it("applies a Pit Boss batch move atomically and leaves no partial state on invalid destination", async () => {
    const { grantAdminShadowStaffAccess, executeStaffShadowCommand } = await import("@/features/floor-shadow-staff");
    const session = await newSession();
    const a = await participant(session.sessionId, session.revision);
    const b = await participant(session.sessionId, a.revision);
    const c = await participant(session.sessionId, b.revision);
    const table = (await repo.readSession(session.sessionId)).tables[0];
    const first = await repo.seatParticipant({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: c.revision, participantId: a.participantId, tableId: table.id, seatNumber: 1 });
    const second = await repo.seatParticipant({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: first.revision, participantId: b.participantId, tableId: table.id, seatNumber: 2 });
    const third = await repo.seatParticipant({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: second.revision, participantId: c.participantId, tableId: table.id, seatNumber: 3 });
    h.cookie = signSession(actorId);
    const grant = await grantAdminShadowStaffAccess({ sessionId: session.sessionId, idempotencyKey: key(), expectedRevision: third.revision, targetActorId: operatorId, capability: "pit_boss", grantId: key(), expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString() });
    h.cookie = signSession(operatorId);
    const applied = await executeStaffShadowCommand(session.sessionId, key(), { command: "batch_move_plan", expectedRevision: grant.revision, moves: [
      { participantId: a.participantId, tableId: table.id, seatNumber: 2 },
      { participantId: b.participantId, tableId: table.id, seatNumber: 1 },
    ] });
    expect(applied.revision).toBe(grant.revision + 1);
    const after = await repo.readSession(session.sessionId);
    expect(after.participants.find(player => player.id === a.participantId)).toMatchObject({ tableId: table.id, seatNumber: 2 });
    expect(after.participants.find(player => player.id === b.participantId)).toMatchObject({ tableId: table.id, seatNumber: 1 });
    expect(after.events.at(-1)).toMatchObject({ command: "participants_repositioned" });
    const stableRevision = after.session.revision;
    await expect(executeStaffShadowCommand(session.sessionId, key(), { command: "batch_move_plan", expectedRevision: stableRevision, moves: [
      { participantId: a.participantId, tableId: table.id, seatNumber: 3 },
      { participantId: b.participantId, tableId: table.id, seatNumber: 4 },
    ] })).rejects.toMatchObject({ code: "MOVE_PLAN_TARGET_OCCUPIED" });
    const unchanged = await repo.readSession(session.sessionId);
    expect(unchanged.session.revision).toBe(stableRevision);
    expect(unchanged.participants.find(player => player.id === a.participantId)).toMatchObject({ tableId: table.id, seatNumber: 2 });
    expect(unchanged.participants.find(player => player.id === b.participantId)).toMatchObject({ tableId: table.id, seatNumber: 1 });
    expect(unchanged.participants.find(player => player.id === c.participantId)).toMatchObject({ tableId: table.id, seatNumber: 3 });
    expect(await canonicalCounts()).toEqual(canonicalBefore);
    h.cookie = "";
  });

  it("allows Dealer KO only for active entry identities seated at the assigned table", async () => {
    const { grantAdminShadowStaffAccess, executeStaffShadowCommand, executeDealerShadowKnockout, readDealerShadowPkoContext } = await import("@/features/floor-shadow-staff");
    const session = await newSession("bounty_rebalance_v1");
    const people = [await participant(session.sessionId, session.revision)];
    let revision = people[0].revision;
    for (let index = 1; index < 4; index += 1) { const next = await participant(session.sessionId, revision); people.push(next); revision = next.revision; }
    const availableTables = (await repo.readSession(session.sessionId)).tables;
    const table = availableTables[0];
    const otherTable = availableTables[1];
    for (const [index, person] of people.entries()) {
      const seated = await repo.seatParticipant({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: revision, participantId: person.participantId, tableId: index === 3 ? otherTable.id : table.id, seatNumber: index === 3 ? 1 : index + 1 });
      revision = seated.revision;
    }
    h.cookie = signSession(actorId);
    const dealerGrant = await grantAdminShadowStaffAccess({ sessionId: session.sessionId, idempotencyKey: key(), expectedRevision: revision, targetActorId: dealerPlayerId, capability: "dealer_view", tableId: table.id, grantId: key(), expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString() });
    const pitGrant = await grantAdminShadowStaffAccess({ sessionId: session.sessionId, idempotencyKey: key(), expectedRevision: dealerGrant.revision, targetActorId: operatorId, capability: "pit_boss", grantId: key(), expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString() });
    const entryIds = people.map(() => randomUUID());
    h.cookie = signSession(operatorId);
    for (const [index, person] of people.entries()) {
      const entered = await repo.recordPkoEvent({ sessionId: session.sessionId, actorId: operatorId, key: key(), expectedRevision: index ? revision : pitGrant.revision, requiredStaffCapability: "pit_boss", event: { eventId: randomUUID(), kind: "entry", entryId: entryIds[index], playerId: person.participantId, startingBounty: 10 } });
      revision = entered.revision;
    }
    h.cookie = signSession(dealerPlayerId);
    const context = await readDealerShadowPkoContext(session.sessionId);
    expect(context.entries).toHaveLength(3);
    expect(context.entries.map(entry => entry.entryId)).not.toContain(entryIds[3]);
    expect(context.sessionPhase).toBe("pre_start");
    const premature = { expectedRevision: revision, event: { eventId: randomUUID(), kind: "knockout" as const, eliminatedEntryId: entryIds[0], shares: [{ recipientEntryId: entryIds[1], points: 10 }] } };
    await expect(executeDealerShadowKnockout(session.sessionId, key(), premature)).rejects.toMatchObject({ code: "SHADOW_SESSION_NOT_RUNNING" });
    h.cookie = signSession(operatorId);
    const started = await executeStaffShadowCommand(session.sessionId, key(), { command: "start_play", expectedRevision: revision });
    revision = started.revision;
    h.cookie = signSession(dealerPlayerId);
    expect((await readDealerShadowPkoContext(session.sessionId)).sessionPhase).toBe("running");
    const recorded = await executeDealerShadowKnockout(session.sessionId, key(), { expectedRevision: revision, event: { eventId: randomUUID(), kind: "knockout", eliminatedEntryId: entryIds[0], shares: [{ recipientEntryId: entryIds[1], points: 10 }] } });
    expect(recorded.snapshot).toMatchObject({ totalBountyCreated: 40, distributedRatingPoints: 5, outstandingBounty: 35, finished: false });
    await expect(executeDealerShadowKnockout(session.sessionId, key(), { expectedRevision: recorded.revision, event: { eventId: randomUUID(), kind: "knockout", eliminatedEntryId: entryIds[2], shares: [{ recipientEntryId: entryIds[3], points: 10 }] } })).rejects.toMatchObject({ code: "DEALER_KO_OUT_OF_SCOPE" });
    h.cookie = signSession(operatorId);
    await expect(executeDealerShadowKnockout(session.sessionId, key(), { expectedRevision: recorded.revision, event: { eventId: randomUUID(), kind: "knockout", eliminatedEntryId: entryIds[2], shares: [{ recipientEntryId: entryIds[1], points: 10 }] } })).rejects.toMatchObject({ status: 403 });
    const finalSnapshot = await repo.readPkoLedger(session.sessionId, operatorId);
    expect(finalSnapshot.events.filter(item => item.event.kind === "knockout")).toHaveLength(1);
    expect(finalSnapshot.snapshot.distributedRatingPoints + finalSnapshot.snapshot.outstandingBounty).toBe(finalSnapshot.snapshot.totalBountyCreated);
    expect(dealerGrant.grantId).toBeTruthy();
    expect(await canonicalCounts()).toEqual(canonicalBefore);
    h.cookie = "";
  });

  it("uses FIFO only when the prepared pool is full and keeps later arrivals behind the queue", async () => {
    const session = await newSession();
    let revision = session.revision;
    const initial = await repo.readSession(session.sessionId);
    for (const table of initial.tables.slice(1)) {
      const closed = await repo.setTableState({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: revision, tableId: table.id, state: "closed" });
      revision = closed.revision;
    }
    const ids: string[] = [];
    for (let i = 0; i < 12; i += 1) {
      const added = await repo.addParticipant({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: revision });
      revision = added.revision;
      ids.push(added.participantId);
    }
    const admissions = [];
    for (const participantId of ids.slice(0, 11)) {
      const admitted = await repo.admitPlayer({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: revision, participantId });
      revision = admitted.revision;
      admissions.push(admitted);
    }
    expect(admissions.slice(0, 10).every(result => result.placement === "seated")).toBe(true);
    expect(admissions[10]).toMatchObject({ placement: "queued", ticketKind: "waitlist", queueNumber: 11 });
    const reopened = await repo.setTableState({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: revision, tableId: initial.tables[1].id, state: "open" });
    revision = reopened.revision;
    const later = await repo.admitPlayer({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: revision, participantId: ids[11] });
    expect(later).toMatchObject({ placement: "queued", ticketKind: "waitlist", queueNumber: 12 });
    expect((await repo.readSession(session.sessionId)).queue.map(item => item.participantId)).toEqual(ids.slice(10));
  });

  it("serializes concurrent Front Desk admissions so a player receives only one seat and ticket event", async () => {
    const session = await newSession();
    const added = await repo.addParticipant({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: session.revision });
    const request = { sessionId: session.sessionId, actorId, participantId: added.participantId, expectedRevision: added.revision };
    const outcomes = await Promise.allSettled([
      repo.admitPlayer({ ...request, key: key() }),
      repo.admitPlayer({ ...request, key: key() }),
    ]);
    expect(outcomes.filter(item => item.status === "fulfilled")).toHaveLength(1);
    const snapshot = await repo.readSession(session.sessionId);
    expect(snapshot.participants.filter(player => player.id === added.participantId && player.state === "seated")).toHaveLength(1);
    expect(snapshot.events.filter(event => event.command === "player_admitted")).toHaveLength(1);
  });

  it("separates pre-start admission from running admission and requires explicit blind-position confirmation", async () => {
    const session = await newSession();
    const added = await repo.addParticipant({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: session.revision });
    const started = await repo.startPlay({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: added.revision });
    expect((await repo.readSession(session.sessionId)).session.phase).toBe("running");
    await expect(repo.admitPlayer({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: started.revision, participantId: added.participantId })).rejects.toMatchObject({ code: "RUNNING_REQUIRES_PIT_BOSS_CONFIRMATION" });
    const table = (await repo.readSession(session.sessionId)).tables[0];
    await expect(repo.admitRunningPlayer({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: started.revision, participantId: added.participantId, tableId: table.id, seatNumber: 1, blindPositionConfirmed: false })).rejects.toMatchObject({ code: "BLIND_POSITION_CONFIRMATION_REQUIRED" });
    expect((await repo.readSession(session.sessionId)).participants[0]).toMatchObject({ arrivedAt: null, state: "unseated" });
    const admitted = await repo.admitRunningPlayer({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: started.revision, participantId: added.participantId, tableId: table.id, seatNumber: 1, blindPositionConfirmed: true });
    expect(admitted).toMatchObject({ placement: "seated", ticketKind: "seat", tableNumber: 1, seatNumber: 1 });
  });

  it("replays exact idempotency before stale revision and rejects key reuse with another payload", async () => {
    const session = await newSession();
    const first = await repo.addParticipant({ sessionId: session.sessionId, actorId, key: "same-key", expectedRevision: session.revision });
    const replay = await repo.addParticipant({ sessionId: session.sessionId, actorId, key: "same-key", expectedRevision: session.revision });
    expect(replay).toEqual(first);
    await expect(repo.addParticipant({ sessionId: session.sessionId, actorId, key: "same-key", expectedRevision: first.revision })).rejects.toThrow(/Idempotency-Key/);
    await expect(repo.simulateArrival({ sessionId: session.sessionId, actorId, key: "same-key", expectedRevision: session.revision, participantId: first.participantId })).rejects.toThrow(/Idempotency-Key/);
  });

  it("replays concurrent identical commands from the persisted receipt exactly once", async () => {
    const session = await newSession();
    const request = { sessionId: session.sessionId, actorId, key: "concurrent-identical", expectedRevision: session.revision };
    const [a, b] = await Promise.all([repo.addParticipant(request), repo.addParticipant(request)]);
    expect(a).toEqual(b);
    const snapshot = await repo.readSession(session.sessionId);
    expect(snapshot.participants).toHaveLength(1);
    expect(snapshot.events.filter(e => e.command === "participant_created")).toHaveLength(1);
  });

  it("returns the original session for concurrent identical creation and rejects mismatched key reuse", async () => {
    const sameKey = key();
    const [a, b] = await Promise.all([
      repo.createSession({ actorId, idempotencyKey: sameKey, permanentTenTableNumber: 3 }),
      repo.createSession({ actorId, idempotencyKey: sameKey, permanentTenTableNumber: 3 }),
    ]);
    expect(a.sessionId).toBe(b.sessionId);
    expect((await repo.readSession(a.sessionId)).tables).toHaveLength(5);
    const participantAdded = await repo.addParticipant({ sessionId: a.sessionId, actorId, key: key(), expectedRevision: 1 });
    expect(participantAdded.revision).toBe(2);
    const replayAfterMutation = await repo.createSession({ actorId, idempotencyKey: sameKey, permanentTenTableNumber: 3 });
    expect(replayAfterMutation).toEqual({ sessionId: a.sessionId, revision: 1, replayed: true });
    await expect(repo.createSession({ actorId, idempotencyKey: sameKey, permanentTenTableNumber: 4 })).rejects.toThrow(/другими настройками/);
  });

  it("allows one concurrent seat assignment, keeps the participant in one state, and swaps atomically", async () => {
    const session = await newSession();
    const a = await participant(session.sessionId, session.revision);
    const b = await participant(session.sessionId, a.revision);
    const table = (await repo.readSession(session.sessionId)).tables[0];
    const attempts = await Promise.allSettled([
      repo.seatParticipant({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: b.revision, participantId: a.participantId, tableId: table.id, seatNumber: 1 }),
      repo.seatParticipant({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: b.revision, participantId: b.participantId, tableId: table.id, seatNumber: 1 }),
    ]);
    expect(attempts.filter(x => x.status === "fulfilled")).toHaveLength(1);
    const winner = attempts.find(x => x.status === "fulfilled")! as PromiseFulfilledResult<{ revision: number; participantId: string }>;
    const loserId = winner.value.participantId === a.participantId ? b.participantId : a.participantId;
    let snapshot = await repo.readSession(session.sessionId);
    await expect(repo.seatParticipant({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: snapshot.session.revision, participantId: loserId, tableId: table.id, seatNumber: 1 })).rejects.toThrow();
    const unseated = snapshot.participants.find(p => p.id === loserId)!;
    await repo.queueParticipant({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: snapshot.session.revision, participantId: unseated.id });
    snapshot = await repo.readSession(session.sessionId);
    expect(snapshot.participants.find(p => p.id === loserId)?.state).toBe("queued");
    expect(snapshot.queue).toHaveLength(1);

    const c = await participant(session.sessionId, snapshot.session.revision);
    snapshot = await repo.readSession(session.sessionId);
    const queuedSeat = snapshot.tables[0].seats.find(s => s.enabled && !s.participant)!;
    const seatedHead = await repo.seatNext({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: snapshot.session.revision, tableId: table.id, seatNumber: queuedSeat.number });
    expect(seatedHead.participantId).toBe(loserId);
    snapshot = await repo.readSession(session.sessionId);
    const freeSeat = snapshot.tables[0].seats.find(s => s.enabled && !s.participant)!;
    const occupied = snapshot.tables[0].seats.find(s => s.participant)!;
    const other = await repo.seatParticipant({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: snapshot.session.revision, participantId: c.participantId, tableId: table.id, seatNumber: freeSeat.number });
    const swapped = await repo.swapParticipants({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: other.revision, participantA: winner.value.participantId, participantB: c.participantId });
    expect(swapped.revision).toBe(other.revision + 1);
    snapshot = await repo.readSession(session.sessionId);
    expect(snapshot.tables[0].seats.find(s => s.number === occupied.number)?.participant?.id).toBe(c.participantId);
    expect(snapshot.tables[0].seats.find(s => s.number === freeSeat.number)?.participant?.id).toBe(winner.value.participantId);
  });

  it("database constraints reject cross-session references, occupied seat disable, and occupied table close", async () => {
    const aSession = await newSession(), bSession = await newSession();
    const a = await participant(aSession.sessionId, aSession.revision);
    const aTable = (await repo.readSession(aSession.sessionId)).tables[0];
    const seated = await repo.seatParticipant({ sessionId: aSession.sessionId, actorId, key: key(), expectedRevision: a.revision, participantId: a.participantId, tableId: aTable.id, seatNumber: 10 });
    const [foreignSeat] = await h.db.select().from(schema.floorShadowSeats).where(eq(schema.floorShadowSeats.sessionId, bSession.sessionId)).limit(1);
    await expect(h.db.insert(schema.floorShadowPlacements).values({ sessionId: bSession.sessionId, participantId: a.participantId, state: "seated", tableId: foreignSeat.tableId, seatNumber: foreignSeat.seatNumber })).rejects.toMatchObject({ cause: { code: "23514" } });
    await expect(h.db.update(schema.floorShadowSeats).set({ enabled: false }).where(eq(schema.floorShadowSeats.tableId, aTable.id)).returning()).rejects.toMatchObject({ cause: { code: "23514" } });
    await expect(repo.setTableState({ sessionId: aSession.sessionId, actorId, key: key(), expectedRevision: seated.revision, tableId: aTable.id, state: "closed" })).rejects.toThrow(/занятый стол/);
    await expect(h.db.update(schema.floorShadowTables).set({ state: "closed" }).where(eq(schema.floorShadowTables.id, aTable.id)).returning()).rejects.toMatchObject({ cause: { code: "23514" } });
  });

  it("rolls back participant, placement, revision and event when the append-only event write fails", async () => {
    const session = await newSession();
    await client.unsafe(`CREATE FUNCTION floor_shadow_test_abort_event() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.command = 'participant_created' THEN RAISE EXCEPTION 'injected test failure' USING ERRCODE='23514'; END IF; RETURN NEW; END $$`);
    await client.unsafe("CREATE TRIGGER floor_shadow_test_abort_event_trg BEFORE INSERT ON floor_shadow_events FOR EACH ROW EXECUTE FUNCTION floor_shadow_test_abort_event()");
    try {
      await expect(repo.addParticipant({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: session.revision })).rejects.toThrow();
    } finally {
      await client.unsafe("DROP TRIGGER floor_shadow_test_abort_event_trg ON floor_shadow_events");
      await client.unsafe("DROP FUNCTION floor_shadow_test_abort_event()");
    }
    const snapshot = await repo.readSession(session.sessionId);
    expect(snapshot.session.revision).toBe(session.revision);
    expect(snapshot.participants).toHaveLength(0);
    expect(snapshot.events).toHaveLength(1);
  });

  it("persists after reopening and leaves canonical operational tables unchanged", async () => {
    const session = await newSession();
    await participant(session.sessionId, session.revision);
    const reopened = await repo.readSession(session.sessionId);
    expect(reopened.participants).toHaveLength(1);
    expect(reopened.events.length).toBeGreaterThan(1);
    expect(await canonicalCounts()).toEqual(canonicalBefore);
  });

  it("keeps a complete PKO replay, split, re-entry and winner settlement in the Shadow event stream only", async () => {
    const { grantAdminShadowStaffAccess, executeStaffShadowPkoEvent, readStaffShadowPkoLedger, revokeAdminShadowStaffAccess } = await import("@/features/floor-shadow-staff");
    const session = await newSession();
    const a = await participant(session.sessionId, session.revision);
    const b = await participant(session.sessionId, a.revision);
    const c = await participant(session.sessionId, b.revision);
    h.cookie = signSession(actorId);
    let revision = c.revision;
    const frontGrant = await grantAdminShadowStaffAccess({ sessionId: session.sessionId, idempotencyKey: key(), expectedRevision: revision, targetActorId: operatorId, capability: "front_desk", grantId: key(), expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString() });
    revision = frontGrant.revision;
    h.cookie = signSession(operatorId);
    await expect(readStaffShadowPkoLedger(session.sessionId)).rejects.toMatchObject({ status: 403 });
    h.cookie = signSession(actorId);
    const grant = await grantAdminShadowStaffAccess({ sessionId: session.sessionId, idempotencyKey: key(), expectedRevision: revision, targetActorId: operatorId, capability: "pit_boss", grantId: key(), expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString() });
    revision = grant.revision;
    h.cookie = signSession(operatorId);
    expect(await readStaffShadowPkoLedger(session.sessionId)).toMatchObject({ events: [], snapshot: { finished: false } });
    const record = async (event: unknown, eventKey = key()) => {
      const saved = await executeStaffShadowPkoEvent(session.sessionId, eventKey, { expectedRevision: revision, event });
      revision = saved.revision;
      return saved;
    };
    const a1 = randomUUID(), b1 = randomUUID(), c1 = randomUUID();
    const firstEntry = { eventId: randomUUID(), kind: "entry" as const, entryId: a1, playerId: a.participantId, startingBounty: 6 };
    const firstKey = key();
    const revisionBeforeRetry = revision;
    const e1 = await record(firstEntry, firstKey);
    expect(await executeStaffShadowPkoEvent(session.sessionId, firstKey, { expectedRevision: revisionBeforeRetry, event: firstEntry })).toEqual(e1);
    await record({ eventId: randomUUID(), kind: "entry", entryId: b1, playerId: b.participantId, startingBounty: 6 });
    await record({ eventId: randomUUID(), kind: "entry", entryId: c1, playerId: c.participantId, startingBounty: 6 });
    await record({ eventId: randomUUID(), kind: "knockout", eliminatedEntryId: c1, shares: [{ recipientEntryId: a1, points: 6 }] });
    const c2 = randomUUID();
    await record({ eventId: randomUUID(), kind: "entry", entryId: c2, playerId: c.participantId, startingBounty: 6 });
    const erroneousSplit = await record({ eventId: randomUUID(), kind: "knockout", eliminatedEntryId: b1, shares: [{ recipientEntryId: a1, points: 3 }, { recipientEntryId: c2, points: 3 }] });
    await record({ eventId: randomUUID(), kind: "void_knockout", targetEventId: erroneousSplit.event.eventId });
    await record({ eventId: randomUUID(), kind: "knockout", eliminatedEntryId: b1, shares: [{ recipientEntryId: a1, points: 3 }, { recipientEntryId: c2, points: 3 }] });
    await record({ eventId: randomUUID(), kind: "knockout", eliminatedEntryId: c2, shares: [{ recipientEntryId: a1, points: 8 }] });
    const finish = await record({ eventId: randomUUID(), kind: "finish", winnerEntryId: a1 });
    expect(finish.snapshot).toMatchObject({ finished: true, outstandingBounty: 0, distributedRatingPoints: 24, totalBountyCreated: 24 });
    expect(finish.snapshot.entries.find(entry => entry.entryId === a1)).toMatchObject({ status: "winner", winnerBountyPoints: 15, earnedKoPoints: 8 });
    expect(finish.snapshot.entries.find(entry => entry.entryId === c2)).toMatchObject({ status: "eliminated", earnedKoPoints: 1 });
    const canonical = await readStaffShadowPkoLedger(session.sessionId);
    expect(canonical.snapshot).toEqual(finish.snapshot);
    expect(canonical.events).toHaveLength(10);
    expect(canonical.snapshot.voidedKnockoutIds).toContain(erroneousSplit.event.eventId);
    expect((await repo.readSession(session.sessionId)).events.some(event => event.command === "pko_event")).toBe(true);
    expect(await canonicalCounts()).toEqual(canonicalBefore);

    h.cookie = signSession(actorId);
    const current = await repo.readSession(session.sessionId);
    const grants = await repo.listStaffGrants(session.sessionId);
    const active = grants.find(item => item.actorId === operatorId && item.capability === "pit_boss")!;
    await revokeAdminShadowStaffAccess({ sessionId: session.sessionId, grantId: active.grantId, idempotencyKey: key(), expectedRevision: current.session.revision });
    h.cookie = signSession(operatorId);
    await expect(readStaffShadowPkoLedger(session.sessionId)).rejects.toMatchObject({ status: 403 });
    await expect(executeStaffShadowPkoEvent(session.sessionId, key(), { expectedRevision: revision, event: { eventId: randomUUID(), kind: "entry", entryId: randomUUID(), playerId: a.participantId, startingBounty: 6 } })).rejects.toMatchObject({ status: 403 });
    expect(e1.snapshot.entries).toHaveLength(1);
    expect(await canonicalCounts()).toEqual(canonicalBefore);
  });

  it("requires arrived membership in the same Shadow session and preserves legacy six-point sessions", async () => {
    const { grantAdminShadowStaffAccess, executeStaffShadowPkoEvent, readStaffShadowPkoLedger } = await import("@/features/floor-shadow-staff");
    const session = await newSession();
    const otherSession = await newSession();
    const arrived = await participant(session.sessionId, session.revision);
    const notArrived = await repo.addParticipant({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: arrived.revision });
    const foreign = await participant(otherSession.sessionId, otherSession.revision);
    h.cookie = signSession(actorId);
    await grantAdminShadowStaffAccess({ sessionId: session.sessionId, idempotencyKey: key(), expectedRevision: notArrived.revision, targetActorId: operatorId, capability: "pit_boss", grantId: key(), expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString() });
    h.cookie = signSession(operatorId);
    expect(await readStaffShadowPkoLedger(session.sessionId)).toMatchObject({ scoringRulesVersion: "current", startingBounty: 6 });
    const send = (playerId: string) => executeStaffShadowPkoEvent(session.sessionId, key(), { expectedRevision: notArrived.revision + 1, event: { eventId: randomUUID(), kind: "entry", entryId: randomUUID(), playerId, startingBounty: 6 } });
    await expect(send(randomUUID())).rejects.toMatchObject({ code: "PKO_PARTICIPANT_NOT_IN_SESSION" });
    await expect(send(foreign.participantId)).rejects.toMatchObject({ code: "PKO_PARTICIPANT_NOT_IN_SESSION" });
    await expect(send(notArrived.participantId)).rejects.toMatchObject({ code: "PKO_PARTICIPANT_NOT_ARRIVED" });
    const accepted = await send(arrived.participantId);
    expect(accepted.event).toMatchObject({ kind: "entry", playerId: arrived.participantId, startingBounty: 6 });
  });

  it("simulates 45 synthetic arrivals, FIFO seats, dealer scope and a conserved PKO finish", async () => {
    const { grantAdminShadowStaffAccess, readStaffShadowPkoLedger } = await import("@/features/floor-shadow-staff");
    const session = await repo.createSession({ actorId, idempotencyKey: key(), scoringRulesVersion: "bounty_rebalance_v1" });
    const people: Array<{ participantId: string; revision: number }> = [];
    let revision = session.revision;
    for (let index = 0; index < 45; index += 1) {
      const created = await repo.addParticipant({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: revision });
      const arrived = await repo.simulateArrival({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: created.revision, participantId: created.participantId });
      const queued = await repo.queueParticipant({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: arrived.revision, participantId: created.participantId });
      people.push({ participantId: created.participantId, revision: queued.revision });
      revision = queued.revision;
    }
    let snapshot = await repo.readSession(session.sessionId);
    expect(snapshot.queue.map(item => item.position)).toEqual(Array.from({ length: 45 }, (_, index) => index + 1));
    const freeSeats = snapshot.tables.flatMap(table => table.seats.filter(seat => seat.enabled && !seat.participant).map(seat => ({ tableId: table.id, seatNumber: seat.number })));
    expect(freeSeats).toHaveLength(46);
    for (const seat of freeSeats.slice(0, 45)) {
      const result = await repo.seatNext({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: revision, tableId: seat.tableId, seatNumber: seat.seatNumber });
      revision = result.revision;
    }
    snapshot = await repo.readSession(session.sessionId);
    expect(snapshot.participants.filter(person => person.state === "seated")).toHaveLength(45);
    expect(snapshot.queue).toHaveLength(0);

    h.cookie = signSession(actorId);
    const tableGrant = await grantAdminShadowStaffAccess({ sessionId: session.sessionId, idempotencyKey: key(), expectedRevision: snapshot.session.revision, targetActorId: dealerPlayerId, capability: "dealer_view", tableId: snapshot.tables[0].id, grantId: key(), expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString() });
    expect(tableGrant.revision).toBe(snapshot.session.revision + 1);
    expect(await repo.readDealerTable(session.sessionId, dealerPlayerId)).toMatchObject({ table: { id: snapshot.tables[0].id } });
    const scoped = await repo.readDealerTable(session.sessionId, dealerPlayerId);
    expect(scoped.participants.length).toBeLessThan(45);

    const pkoGrant = await grantAdminShadowStaffAccess({ sessionId: session.sessionId, idempotencyKey: key(), expectedRevision: tableGrant.revision, targetActorId: operatorId, capability: "pit_boss", tableId: null, grantId: key(), expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString() });
    revision = pkoGrant.revision;
    const entries = people.map(() => randomUUID());
    h.cookie = signSession(operatorId);
    expect(await readStaffShadowPkoLedger(session.sessionId)).toMatchObject({ scoringRulesVersion: "bounty_rebalance_v1", startingBounty: 10 });
    await expect(repo.recordPkoEvent({ sessionId: session.sessionId, actorId: operatorId, key: key(), expectedRevision: revision, requiredStaffCapability: "pit_boss", event: { eventId: randomUUID(), kind: "entry", entryId: randomUUID(), playerId: people[0].participantId, startingBounty: 6 } })).rejects.toMatchObject({ code: "PKO_SCORING_RULE_MISMATCH" });
    for (let index = 0; index < people.length; index += 1) {
      const result = await repo.recordPkoEvent({ sessionId: session.sessionId, actorId: operatorId, key: key(), expectedRevision: revision, requiredStaffCapability: "pit_boss", event: { eventId: randomUUID(), kind: "entry", entryId: entries[index], playerId: people[index].participantId, startingBounty: 10 } });
      revision = result.revision;
    }
    const seatingBeforeElimination = await repo.readSession(session.sessionId);
    const eliminatedPlacement = seatingBeforeElimination.participants.find(person => person.id === people[1].participantId)!;
    const firstElimination = await repo.recordPkoEvent({ sessionId: session.sessionId, actorId: operatorId, key: key(), expectedRevision: revision, requiredStaffCapability: "pit_boss", event: { eventId: randomUUID(), kind: "knockout", eliminatedEntryId: entries[1], shares: [{ recipientEntryId: entries[0], points: 10 }] } });
    revision = firstElimination.revision;
    expect((await repo.readSession(session.sessionId)).participants.find(person => person.id === people[1].participantId)).toMatchObject({ state: "seated", tableId: eliminatedPlacement.tableId, seatNumber: eliminatedPlacement.seatNumber });

    const release = await repo.executeStaffMutation({ sessionId: session.sessionId, actorId: operatorId, key: key(), expectedRevision: revision, requiredStaffCapability: "pit_boss", command: "release_seat", participantId: people[1].participantId });
    revision = release.revision;
    expect((await repo.readSession(session.sessionId)).participants.find(person => person.id === people[1].participantId)).toMatchObject({ state: "unseated", tableId: null, seatNumber: null });
    const reentryId = randomUUID();
    const reentry = await repo.recordPkoEvent({ sessionId: session.sessionId, actorId: operatorId, key: key(), expectedRevision: revision, requiredStaffCapability: "pit_boss", event: { eventId: randomUUID(), kind: "entry", entryId: reentryId, playerId: people[1].participantId, startingBounty: 10 } });
    revision = reentry.revision;
    expect(reentry.event).toMatchObject({ kind: "entry", startingBounty: 10 });
    expect((await repo.readSession(session.sessionId)).participants.find(person => person.id === people[1].participantId)).toMatchObject({ state: "unseated", tableId: null, seatNumber: null });
    const requeue = await repo.executeStaffMutation({ sessionId: session.sessionId, actorId: operatorId, key: key(), expectedRevision: revision, requiredStaffCapability: "front_desk", command: "queue_participant", participantId: people[1].participantId });
    revision = requeue.revision;
    const reseat = await repo.executeStaffMutation({ sessionId: session.sessionId, actorId: operatorId, key: key(), expectedRevision: revision, requiredStaffCapability: "front_desk", command: "seat_next", tableId: eliminatedPlacement.tableId!, seatNumber: eliminatedPlacement.seatNumber! });
    revision = reseat.revision;
    expect((await repo.readSession(session.sessionId)).participants.find(person => person.id === people[1].participantId)).toMatchObject({ state: "seated", tableId: eliminatedPlacement.tableId, seatNumber: eliminatedPlacement.seatNumber });

    for (let index = 1; index < entries.length; index += 1) {
      if (index === 1) continue; // This original entry was eliminated before explicit re-entry.
      const result = await repo.recordPkoEvent({ sessionId: session.sessionId, actorId: operatorId, key: key(), expectedRevision: revision, requiredStaffCapability: "pit_boss", event: { eventId: randomUUID(), kind: "knockout", eliminatedEntryId: entries[index], shares: [{ recipientEntryId: entries[0], points: 10 }] } });
      revision = result.revision;
    }
    const reentryElimination = await repo.recordPkoEvent({ sessionId: session.sessionId, actorId: operatorId, key: key(), expectedRevision: revision, requiredStaffCapability: "pit_boss", event: { eventId: randomUUID(), kind: "knockout", eliminatedEntryId: reentryId, shares: [{ recipientEntryId: entries[0], points: 10 }] } });
    revision = reentryElimination.revision;
    const settled = await repo.recordPkoEvent({ sessionId: session.sessionId, actorId: operatorId, key: key(), expectedRevision: revision, requiredStaffCapability: "pit_boss", event: { eventId: randomUUID(), kind: "finish", winnerEntryId: entries[0] } });
    expect(settled.snapshot).toMatchObject({ finished: true, totalBountyCreated: 460, distributedRatingPoints: 460, outstandingBounty: 0 });
    expect(settled.snapshot.entries[0]).toMatchObject({ status: "winner", winnerBountyPoints: 235, earnedKoPoints: 225 });
    h.cookie = signSession(operatorId);
    const ledger = await readStaffShadowPkoLedger(session.sessionId);
    expect(ledger.events).toHaveLength(92);
    expect(ledger.snapshot).toEqual(settled.snapshot);
    expect(await canonicalCounts()).toEqual(canonicalBefore);
  });

  it("archives a synthetic session transactionally and rejects later mutations", async () => {
    const session = await newSession();
    const archived = await repo.archiveSession({ sessionId: session.sessionId, actorId, key: "archive-once", expectedRevision: session.revision });
    expect(archived).toMatchObject({ sessionId: session.sessionId, status: "archived", revision: 2 });
    expect(await repo.archiveSession({ sessionId: session.sessionId, actorId, key: "archive-once", expectedRevision: session.revision })).toEqual(archived);
    await expect(repo.addParticipant({ sessionId: session.sessionId, actorId, key: key(), expectedRevision: archived.revision })).rejects.toThrow(/закрыта/);
    expect((await repo.readSession(session.sessionId)).session.status).toBe("archived");
    expect(await canonicalCounts()).toEqual(canonicalBefore);
  });

  it("executes real session and command routes through signed admin auth against disposable PostgreSQL", async () => {
    const request = (url: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) =>
      new Request(url, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
    h.cookie = signSession(actorId);
    expect((await listSessions()).status).toBe(200);
    const createdResponse = await createSessionRoute(request("http://localhost/api/admin/floor-control/shadow/sessions", "POST", {
      permanentTenTableNumber: 2,
      preparedTableCount: 2,
      tournamentName: "Disposable route integration tournament",
      tournamentStartsAt: "2026-12-17T12:00:00.000Z",
      startingStack: 50000,
    }, { "idempotency-key": key() }));
    expect(createdResponse.status).toBe(201);
    const created = await createdResponse.json() as { sessionId: string; revision: number };
    expect((await repo.readSession(created.sessionId)).events.find(event => event.command === "create_session")?.payload).toMatchObject({ pkoScoringRulesVersion: "bounty_rebalance_v1" });
    expect((await repo.readSession(created.sessionId)).session.preparedTableCount).toBe(2);
    const commandResponse = await commandRoute(request(`http://localhost/api/admin/floor-control/shadow/sessions/${created.sessionId}/commands`, "POST", { command: "add_participant", expectedRevision: created.revision }, { "idempotency-key": key() }), { params: Promise.resolve({ sessionId: created.sessionId }) });
    expect(commandResponse.status).toBe(200);
    expect((await commandResponse.json()).revision).toBe(2);
    expect((await repo.readSession(created.sessionId)).participants).toHaveLength(1);
    expect(await canonicalCounts()).toEqual(canonicalBefore);
  });
});
