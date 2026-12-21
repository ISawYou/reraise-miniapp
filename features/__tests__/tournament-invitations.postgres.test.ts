import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import postgres, { type Sql } from "postgres";

const TEST_URL = process.env.AKIS_TOURNAMENT_POSTGRES_TEST_URL;
const describePostgres = TEST_URL ? describe : describe.skip;
const auth = vi.hoisted(() => ({
  actorId: "80000000-0000-4000-8000-000000000001",
  assertServerActorRole: vi.fn(async () => ({ id: "80000000-0000-4000-8000-000000000001", role: "admin" })),
  resolveCurrentServerActor: vi.fn(async () => ({ id: auth.actorId, is_blocked: false })),
  assertPlayerActive: vi.fn(async () => undefined),
}));

vi.mock("@/lib/admin-auth", () => ({
  assertServerActorRole: auth.assertServerActorRole,
  resolveCurrentServerActor: auth.resolveCurrentServerActor,
}));
vi.mock("@/features/auth-server", () => ({ assertPlayerActive: auth.assertPlayerActive }));
vi.mock("@/lib/telegram-bot-notify", () => ({ sendTournamentInvitationTelegramNotification: vi.fn(async () => true) }));

const STAFF = auth.actorId;
const PLAYER_1 = "80000000-0000-4000-8000-000000000011";
const PLAYER_2 = "80000000-0000-4000-8000-000000000012";
const PLAYER_3 = "80000000-0000-4000-8000-000000000013";
const TOURNAMENT = "80000000-0000-4000-8000-000000000021";
const SEAT_PLAYERS = Array.from({ length: 12 }, (_, index) =>
  `80000000-0000-4000-8000-${(0x31 + index).toString(16).padStart(12, "0")}`,
);

function assertDisposableLocalDatabase(value: string) {
  const url = new URL(value);
  if (!["localhost", "127.0.0.1"].includes(url.hostname) || !url.pathname.includes("akis_test")) {
    throw new Error("AKIS tournament tests require a disposable localhost database named akis_test");
  }
}

function futureResponseDeadline() {
  return new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
}

describePostgres("Closed tournament invitations (real PostgreSQL)", () => {
  let client: Sql;
  let service: typeof import("@/features/tournament-invitations");
  let tournaments: typeof import("@/features/tournaments");

  async function reset() {
    await client`DELETE FROM tournaments WHERE id = ${TOURNAMENT}::uuid`;
    await client`DELETE FROM players WHERE id IN (${STAFF}::uuid, ${PLAYER_1}::uuid, ${PLAYER_2}::uuid, ${PLAYER_3}::uuid)`;
    for (const id of SEAT_PLAYERS) await client`DELETE FROM players WHERE id = ${id}::uuid`;
    await client`INSERT INTO players (id, display_name, role) VALUES
      (${STAFF}::uuid, 'AKIS Test Admin', 'admin'),
      (${PLAYER_1}::uuid, 'AKIS Synthetic One', 'player'),
      (${PLAYER_2}::uuid, 'AKIS Synthetic Two', 'player'),
      (${PLAYER_3}::uuid, 'AKIS Synthetic Replacement', 'player')`;
    await client`INSERT INTO tournaments (id, title, start_at, max_players, status, kind, is_final, tournament_type, starting_stack, registration_mode, rating_enabled, max_reentries, reentry_fee_rub)
      VALUES (${TOURNAMENT}::uuid, 'AKIS Synthetic Final', ${new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()}, 2, 'open', 'free', false, 'phoenix', 50000, 'invite_only', false, 1, 1500)`;
    for (const [index, id] of SEAT_PLAYERS.entries()) {
      await client`INSERT INTO players (id, display_name, role) VALUES (${id}::uuid, ${`AKIS Seat ${index + 1}`}, 'player')`;
    }
    auth.actorId = PLAYER_1;
  }

  beforeAll(async () => {
    if (!TEST_URL) return;
    assertDisposableLocalDatabase(TEST_URL);
    process.env.DATABASE_PROVIDER = "postgres";
    process.env.DATABASE_URL = TEST_URL;
    client = postgres(TEST_URL, { max: 8, onnotice: () => undefined });
    service = await import("@/features/tournament-invitations");
    tournaments = await import("@/features/tournaments");
    await reset();
  });
  beforeEach(async () => { if (TEST_URL) await reset(); });
  afterAll(async () => { if (TEST_URL) { await client`DELETE FROM tournaments WHERE id = ${TOURNAMENT}::uuid`; await client`DELETE FROM players WHERE id IN (${STAFF}::uuid, ${PLAYER_1}::uuid, ${PLAYER_2}::uuid, ${PLAYER_3}::uuid)`; for (const id of SEAT_PLAYERS) await client`DELETE FROM players WHERE id = ${id}::uuid`; await client.end(); } });

  it("loads all new runtime tournament columns after schema 0052", async () => {
    await expect(tournaments.getTournamentById(TOURNAMENT)).resolves.toMatchObject({
      registration_mode: "invite_only", rating_enabled: false, max_reentries: 1,
      reentry_fee_rub: 1500, starting_stack: 50000, kind: "free",
    });
  });

  it("returns the pending invitation for a signed-in player's tournament list", async () => {
    await service.createTournamentInvitations({ tournamentId: TOURNAMENT, invites: [
      { playerId: PLAYER_1, responseDeadline: futureResponseDeadline() },
    ] });
    auth.actorId = PLAYER_1;
    await expect(service.getOwnTournamentInvitationStatuses()).resolves.toEqual([
      { tournamentId: TOURNAMENT, status: "pending" },
    ]);
  });

  it("serializes concurrent confirmation and creates one registration", async () => {
    await service.createTournamentInvitations({ tournamentId: TOURNAMENT, invites: [
      { playerId: PLAYER_1, responseDeadline: futureResponseDeadline() },
    ] });
    const [invitation] = await client`SELECT id FROM tournament_invitations WHERE tournament_id = ${TOURNAMENT}::uuid`;
    auth.actorId = PLAYER_1;
    const outcomes = await Promise.allSettled([
      service.respondToTournamentInvitation(TOURNAMENT, invitation.id, "confirm"),
      service.respondToTournamentInvitation(TOURNAMENT, invitation.id, "confirm"),
    ]);
    expect(outcomes.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(await client`SELECT id FROM registrations WHERE tournament_id = ${TOURNAMENT}::uuid AND player_id = ${PLAYER_1}::uuid AND status = 'registered'`).toHaveLength(1);
    expect((await client`SELECT status FROM tournament_invitations WHERE id = ${invitation.id}`)[0].status).toBe("confirmed");
    await expect(service.respondToTournamentInvitation(TOURNAMENT, invitation.id, "confirm")).rejects.toThrow("уже дан ответ");
    expect(await client`SELECT id FROM registrations WHERE tournament_id = ${TOURNAMENT}::uuid AND player_id = ${PLAYER_1}::uuid AND status = 'registered'`).toHaveLength(1);
  });

  it("counts confirmed registrations once while pending invitations reserve the remaining seats", async () => {
    await client`UPDATE tournaments SET max_players = 18 WHERE id = ${TOURNAMENT}::uuid`;
    await service.createTournamentInvitations({ tournamentId: TOURNAMENT, invites: SEAT_PLAYERS.map((playerId) => ({
      playerId, responseDeadline: futureResponseDeadline(),
    })) });
    const invitations = await client`SELECT id, player_id FROM tournament_invitations WHERE tournament_id = ${TOURNAMENT}::uuid ORDER BY player_id`;
    for (const invitation of invitations.slice(0, 6)) {
      auth.actorId = invitation.player_id;
      await service.respondToTournamentInvitation(TOURNAMENT, invitation.id, "confirm");
    }
    expect((await service.getAdminTournamentInvitations(TOURNAMENT)).tournament.activeSeats).toBe(12);

    for (const invitation of invitations.slice(6)) {
      auth.actorId = invitation.player_id;
      await service.respondToTournamentInvitation(TOURNAMENT, invitation.id, "confirm");
    }
    expect((await service.getAdminTournamentInvitations(TOURNAMENT)).tournament.activeSeats).toBe(12);
  });

  it("rejects all self-registration and staff walk-in bypasses for non-invited players", async () => {
    await expect(tournaments.registerPlayerForTournament(PLAYER_2, TOURNAMENT)).rejects.toThrow("доступна только по приглашению");
    await expect(tournaments.addExistingPlayerToTournament(TOURNAMENT, PLAYER_2)).rejects.toThrow("персональное приглашение");
    await expect(tournaments.addAdminTournamentParticipant(TOURNAMENT, "Синтетический Walk-in")).rejects.toThrow("персональное приглашение");
    expect(await client`SELECT id FROM registrations WHERE tournament_id = ${TOURNAMENT}::uuid`).toHaveLength(0);
  });

  it("reserves capacity, then lets the administrator invite a replacement after a decline", async () => {
    const result = await service.createTournamentInvitations({ tournamentId: TOURNAMENT, invites: [
      { playerId: PLAYER_1, responseDeadline: futureResponseDeadline() },
      { playerId: PLAYER_2, responseDeadline: futureResponseDeadline() },
    ] });
    expect(result.created).toBe(2);
    expect((await service.getAdminTournamentInvitations(TOURNAMENT, "Synthetic")).tournament.activeSeats).toBe(2);
    expect((await service.getAdminTournamentInvitations(TOURNAMENT, "Synthetic")).candidates).toHaveLength(1);
    await expect(service.createTournamentInvitations({ tournamentId: TOURNAMENT, invites: [
      { playerId: PLAYER_3, responseDeadline: futureResponseDeadline() },
    ] })).rejects.toThrow("Свободно мест: 0");

    const [first] = await client`SELECT id FROM tournament_invitations WHERE tournament_id = ${TOURNAMENT}::uuid AND player_id = ${PLAYER_1}::uuid`;
    auth.actorId = PLAYER_1;
    await service.respondToTournamentInvitation(TOURNAMENT, first.id, "decline");
    auth.assertServerActorRole.mockResolvedValueOnce({ id: STAFF, role: "admin" });
    expect((await service.createTournamentInvitations({ tournamentId: TOURNAMENT, invites: [
      { playerId: PLAYER_3, responseDeadline: futureResponseDeadline() },
    ] })).created).toBe(1);
    const [replacement] = await client`SELECT id FROM tournament_invitations WHERE tournament_id = ${TOURNAMENT}::uuid AND player_id = ${PLAYER_3}::uuid`;
    auth.actorId = PLAYER_3;
    await service.respondToTournamentInvitation(TOURNAMENT, replacement.id, "confirm");
    expect(await client`SELECT id FROM registrations WHERE tournament_id = ${TOURNAMENT}::uuid AND status = 'registered'`).toHaveLength(1);
  });

  it("atomically cancels a confirmed registration before play and frees its seat for a replacement", async () => {
    await service.createTournamentInvitations({ tournamentId: TOURNAMENT, invites: [
      { playerId: PLAYER_1, responseDeadline: futureResponseDeadline() },
    ] });
    const [invitation] = await client`SELECT id FROM tournament_invitations WHERE tournament_id = ${TOURNAMENT}::uuid`;
    auth.actorId = PLAYER_1;
    await service.respondToTournamentInvitation(TOURNAMENT, invitation.id, "confirm");

    auth.actorId = STAFF;
    await expect(service.cancelTournamentInvitation(TOURNAMENT, invitation.id)).resolves.toMatchObject({ ok: true, releasedRegistration: true });
    expect((await client`SELECT status FROM tournament_invitations WHERE id = ${invitation.id}`)[0].status).toBe("cancelled");
    expect((await client`SELECT status FROM registrations WHERE tournament_id = ${TOURNAMENT}::uuid AND player_id = ${PLAYER_1}::uuid`)[0].status).toBe("cancelled");

    expect((await service.createTournamentInvitations({ tournamentId: TOURNAMENT, invites: [
      { playerId: PLAYER_3, responseDeadline: futureResponseDeadline() },
    ] })).created).toBe(1);
    const [replacement] = await client`SELECT id FROM tournament_invitations WHERE tournament_id = ${TOURNAMENT}::uuid AND player_id = ${PLAYER_3}::uuid`;
    auth.actorId = PLAYER_3;
    await service.respondToTournamentInvitation(TOURNAMENT, replacement.id, "confirm");
    expect((await client`SELECT id FROM registrations WHERE tournament_id = ${TOURNAMENT}::uuid AND status = 'registered'`)).toHaveLength(1);
  });

  it("refuses confirmed-participant removal after an attendance fact exists", async () => {
    await service.createTournamentInvitations({ tournamentId: TOURNAMENT, invites: [
      { playerId: PLAYER_1, responseDeadline: futureResponseDeadline() },
    ] });
    const [invitation] = await client`SELECT id FROM tournament_invitations WHERE tournament_id = ${TOURNAMENT}::uuid`;
    auth.actorId = PLAYER_1;
    await service.respondToTournamentInvitation(TOURNAMENT, invitation.id, "confirm");
    await client`INSERT INTO tournament_attendance (tournament_id, player_id, arrived, arrived_at) VALUES (${TOURNAMENT}::uuid, ${PLAYER_1}::uuid, true, now())`;

    auth.actorId = STAFF;
    await expect(service.cancelTournamentInvitation(TOURNAMENT, invitation.id)).rejects.toThrow("Уже есть игровые данные");
    expect((await client`SELECT status FROM tournament_invitations WHERE id = ${invitation.id}`)[0].status).toBe("confirmed");
    expect((await client`SELECT status FROM registrations WHERE tournament_id = ${TOURNAMENT}::uuid AND player_id = ${PLAYER_1}::uuid`)[0].status).toBe("registered");
  });

  it("expires at the response deadline and never creates a late registration", async () => {
    await service.createTournamentInvitations({ tournamentId: TOURNAMENT, invites: [
      { playerId: PLAYER_1, responseDeadline: futureResponseDeadline() },
    ] });
    const [invitation] = await client`SELECT id FROM tournament_invitations WHERE tournament_id = ${TOURNAMENT}::uuid`;
    await client`UPDATE tournament_invitations SET response_deadline = now() - interval '1 minute' WHERE id = ${invitation.id}`;
    auth.actorId = PLAYER_1;
    await expect(service.respondToTournamentInvitation(TOURNAMENT, invitation.id, "confirm")).rejects.toThrow("Срок подтверждения истёк");
    expect(await client`SELECT id FROM registrations WHERE tournament_id = ${TOURNAMENT}::uuid`).toHaveLength(0);
    expect((await service.getOwnTournamentInvitation(TOURNAMENT))?.status).toBe("expired");
  });

  it("allows the free initial Phoenix entry plus one re-entry, but rejects a third total entry", async () => {
    await service.createTournamentInvitations({ tournamentId: TOURNAMENT, invites: [
      { playerId: PLAYER_1, responseDeadline: futureResponseDeadline() },
    ] });
    const [invitation] = await client`SELECT id FROM tournament_invitations WHERE tournament_id = ${TOURNAMENT}::uuid AND player_id = ${PLAYER_1}::uuid`;
    auth.actorId = PLAYER_1;
    await service.respondToTournamentInvitation(TOURNAMENT, invitation.id, "confirm");
    await expect(tournaments.setTournamentPlayerRebuyState(TOURNAMENT, PLAYER_1, 2, 0, { source: "staff", actorId: STAFF })).resolves.toMatchObject({ rebuys: 2, addons: 0 });
    await expect(tournaments.setTournamentPlayerRebuyState(TOURNAMENT, PLAYER_1, 3, 0, { source: "staff", actorId: STAFF })).rejects.toThrow("Превышено ограничение входов");
    expect(await client`SELECT rebuys FROM tournament_rebuy_state WHERE tournament_id = ${TOURNAMENT}::uuid AND player_id = ${PLAYER_1}::uuid`).toMatchObject([{ rebuys: 2 }]);
  });
});
