import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  PKO_STARTING_BOUNTY,
  effectivePkoEvents,
  planPkoKnockoutCorrection,
  replayPkoEvents,
  splitPkoBounty,
  parsePkoEvent,
  type PkoEvent,
} from "../progressive-knockout-core";

const entry = (entryId: string, playerId = entryId): PkoEvent => ({
  kind: "entry", eventId: "enter:" + entryId, entryId, playerId,
});

const ko = (eventId: string, eliminatedEntryId: string, recipientEntryId: string, points: number): PkoEvent => ({
  kind: "knockout", eventId, eliminatedEntryId, shares: [{ recipientEntryId, points }],
});

describe("pure PKO accounting (intentionally not wired to production)", () => {
  it("mints six points per entry and splits floor/ceil on each KO share", () => {
    expect(PKO_STARTING_BOUNTY).toBe(6);
    expect(splitPkoBounty(6)).toEqual({ earnedPoints: 3, growingBounty: 3 });
    expect(splitPkoBounty(9)).toEqual({ earnedPoints: 4, growingBounty: 5 });
    expect(splitPkoBounty(13)).toEqual({ earnedPoints: 6, growingBounty: 7 });
    expect(splitPkoBounty(27)).toEqual({ earnedPoints: 13, growingBounty: 14 });
  });

  it("awards surviving bounty once and preserves the entire pool", () => {
    const x = replayPkoEvents([
      entry("a"), entry("b"), ko("k1", "b", "a", 6),
      { kind: "finish", eventId: "f1", winnerEntryId: "a" },
    ]);
    expect(x).toMatchObject({
      totalBountyCreated: 12, outstandingBounty: 0,
      distributedRatingPoints: 12, finished: true,
    });
    expect(x.players.find(p => p.playerId === "a")).toMatchObject({
      earnedKoPoints: 3, winnerBountyPoints: 9, totalPkoRatingPoints: 12,
    });
  });

  it("requires explicit allocations for shared KO, without inventing tie-breaks", () => {
    const x = replayPkoEvents([
      entry("a"), entry("b"), entry("c"),
      { kind: "knockout", eventId: "k", eliminatedEntryId: "c",
        shares: [
          { recipientEntryId: "a", points: 3 },
          { recipientEntryId: "b", points: 3 },
        ],
      },
    ]);
    expect(x).toMatchObject({ totalBountyCreated: 18, distributedRatingPoints: 2, outstandingBounty: 16 });
    expect(x.entries.find(p => p.entryId === "a")).toMatchObject({ bounty: 8, earnedKoPoints: 1 });
    expect(x.entries.find(p => p.entryId === "b")).toMatchObject({ bounty: 8, earnedKoPoints: 1 });
  });

  it("rejects invalid allocation totals, missing shares and duplicates", () => {
    expect(() => replayPkoEvents([entry("a"), entry("b"), ko("k", "b", "a", 5)])).toThrow(/exactly equal/);
    expect(() => replayPkoEvents([
      entry("a"), entry("b"),
      { kind: "knockout", eventId: "k", eliminatedEntryId: "b", shares: [] },
    ])).toThrow(/Explicit KO shares/);
    expect(() => replayPkoEvents([entry("a"), entry("b"), ko("k", "b", "a", 6), ko("k2", "b", "a", 6)])).toThrow(/not active/);
    expect(() => replayPkoEvents([entry("a"), entry("b"), ko("k", "b", "a", 6), ko("k", "b", "a", 6)])).toThrow(/Duplicate eventId/);
  });

  it("preserves earned player totals across sequential re-entry", () => {
    const x = replayPkoEvents([entry("a"), entry("b"), ko("k", "b", "a", 6), entry("b2", "b")]);
    expect(x.entries.find(p => p.entryId === "b2")).toMatchObject({ bounty: 6, status: "active" });
    expect(x.players.find(p => p.playerId === "b")).toMatchObject({ entryCount: 2 });
    expect(() => replayPkoEvents([entry("a"), entry("a2", "a")])).toThrow(/active entry/);
  });

  it("replays a voided KO without leaking or duplicating points", () => {
    const x = replayPkoEvents([
      entry("a"), entry("b"), ko("k", "b", "a", 6),
      { kind: "void_knockout", eventId: "v", targetEventId: "k" },
    ]);
    expect(x).toMatchObject({ totalBountyCreated: 12, distributedRatingPoints: 0, outstandingBounty: 12 });
    expect(x.entries.find(p => p.entryId === "b")).toMatchObject({ bounty: 6, status: "active" });
    expect(() => replayPkoEvents([
      entry("a"), entry("b"), ko("k", "b", "a", 6),
      { kind: "void_knockout", eventId: "v", targetEventId: "k" },
      { kind: "void_knockout", eventId: "v2", targetEventId: "k" },
    ])).toThrow(/already voided/);
  });

  it("requires exactly one surviving entry and forbids events after finish", () => {
    expect(() => replayPkoEvents([entry("a"), entry("b"), {
      kind: "finish", eventId: "f", winnerEntryId: "a",
    }])).toThrow(/one surviving/);
    expect(() => replayPkoEvents([entry("a"), {
      kind: "finish", eventId: "f", winnerEntryId: "a",
    }, entry("b")])).toThrow(/after tournament finish/);
  });
});

describe("PKO untrusted JSON boundary", () => {
  it("accepts a strict entry event", () => {
    expect(parsePkoEvent({ kind: "entry", eventId: "request-1", entryId: "entry-1", playerId: "player-1" }))
      .toEqual({ kind: "entry", eventId: "request-1", entryId: "entry-1", playerId: "player-1" });
  });
  it.each(["surprise", null, undefined])("fails closed on unknown kinds (%s)", kind => {
    expect(() => parsePkoEvent({ kind, eventId: "x" })).toThrow();
  });
  it("rejects forged extra event and share fields", () => {
    expect(() => parsePkoEvent({ kind: "entry", eventId: "x", entryId: "a", playerId: "p", actorId: "forged" })).toThrow(/Unexpected/);
    expect(() => parsePkoEvent({ kind: "knockout", eventId: "k", eliminatedEntryId: "a", shares: [{ recipientEntryId: "b", points: 6, bonus: 600 }] })).toThrow(/Unexpected/);
  });
  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, "6", null])("rejects invalid share points (%s)", points => {
    expect(() => parsePkoEvent({ kind: "knockout", eventId: "k", eliminatedEntryId: "a", shares: [{ recipientEntryId: "b", points }] })).toThrow();
  });
  it("rejects empty IDs and oversized allocations", () => {
    expect(() => parsePkoEvent({ kind: "entry", eventId: " ", entryId: "a", playerId: "p" })).toThrow();
    expect(() => parsePkoEvent({ kind: "entry", eventId: "x", entryId: "a", playerId: "p".repeat(129) })).toThrow();
    expect(() => parsePkoEvent({ kind: "knockout", eventId: "x", eliminatedEntryId: "a", shares: Array(101).fill({ recipientEntryId: "b", points: 1 }) })).toThrow();
  });
});

describe("PKO reversible winner payout", () => {
  const preFinish = [
    { kind: "entry", eventId: "e1", entryId: "a", playerId: "a" },
    { kind: "entry", eventId: "e2", entryId: "b", playerId: "b" },
    { kind: "knockout", eventId: "k1", eliminatedEntryId: "b", shares: [{ recipientEntryId: "a", points: 6 }] },
  ] as const;
  const finish = { kind: "finish", eventId: "winner-1", winnerEntryId: "a" } as const;
  const undo = { kind: "void_finish", eventId: "undo-winner", targetEventId: "winner-1" } as const;
  it("restores the surviving bounty on explicit staff correction and can finish again exactly once", () => {
    const closed = replayPkoEvents([...preFinish, finish]);
    expect(closed).toMatchObject({ finished: true, distributedRatingPoints: 12, outstandingBounty: 0 });
    const restored = replayPkoEvents([...preFinish, finish, undo]);
    expect(restored).toMatchObject({ finished: false, distributedRatingPoints: 3, outstandingBounty: 9, voidedFinishIds: ["winner-1"] });
    expect(restored.entries.find(e => e.entryId === "a")).toMatchObject({ status: "active", bounty: 9, winnerBountyPoints: 0 });
    expect(replayPkoEvents([...preFinish, finish, undo, { kind: "finish", eventId: "winner-2", winnerEntryId: "a" }])).toMatchObject({
      finished: true, distributedRatingPoints: 12, outstandingBounty: 0,
    });
  });
  it("rejects repeated or forged winner-void events", () => {
    expect(() => replayPkoEvents([...preFinish, finish, undo, { ...undo, eventId: "undo-twice" }])).toThrow(/already voided/);
    expect(() => replayPkoEvents([...preFinish, { ...undo, targetEventId: "missing" }])).toThrow(/earlier finish/);
    expect(() => parsePkoEvent({ kind: "void_finish", eventId: "x", targetEventId: "winner-1", bonus: 5 })).toThrow(/Unexpected/);
    expect(parsePkoEvent({ kind: "void_finish", eventId: "x", targetEventId: "winner-1" })).toEqual({ kind: "void_finish", eventId: "x", targetEventId: "winner-1" });
  });
});

describe("append-only PKO knockout correction", () => {
  it("replays the anonymized 79-entry/157-revision tournament fixture without changing historical facts", () => {
    const fixture = JSON.parse(readFileSync("lib/__tests__/fixtures/pko-tournament-2026-12-18-anonymized.json", "utf8")) as { revision: number; events: PkoEvent[] };
    const original = JSON.stringify(fixture.events);
    expect(fixture.revision).toBe(157);
    expect(fixture.events).toHaveLength(157);
    expect(fixture.events.filter(event => event.kind === "entry")).toHaveLength(79);
    expect(fixture.events[74]).toMatchObject({ kind: "knockout", eventId: "event_075", eliminatedEntryId: "entry_050" });
    expect(fixture.events[156]).toMatchObject({ kind: "knockout", eventId: "event_157", eliminatedEntryId: "entry_063" });

    const before = replayPkoEvents(fixture.events);
    const plan = planPkoKnockoutCorrection({ events: fixture.events, targetEventId: "event_075", eventId: "fixture-correction", reason: "Anonymized regression fixture: recipient was recorded incorrectly", shares: [{ recipientEntryId: "entry_046", points: 10 }] });
    expect(plan.event.corrections.map(correction => [correction.targetEventId, correction.shares[0].points])).toEqual([
      ["event_075", 10], ["event_113", 38], ["event_143", 81],
      ["event_148", 44], ["event_152", 50], ["event_157", 131],
    ]);
    expect(JSON.stringify(fixture.events)).toBe(original);
    expect(plan.snapshot.entries).toHaveLength(79);
    const entryPlayer = (entryId: string) => {
      const event = fixture.events.find((item): item is Extract<PkoEvent, { kind: "entry" }> => item.kind === "entry" && item.entryId === entryId);
      if (!event) throw new Error(`Missing anonymized fixture entry ${entryId}`);
      return event.playerId;
    };
    const delta = (entryId: string) => (plan.snapshot.players.find(p => p.playerId === entryPlayer(entryId))?.totalPkoRatingPoints ?? 0) - (before.players.find(p => p.playerId === entryPlayer(entryId))?.totalPkoRatingPoints ?? 0);
    expect({ artem: delta("entry_046"), lobsn: delta("entry_044"), dmi: delta("entry_024"), xswxs: delta("entry_005"), fcsm: delta("entry_063"), twik: delta("entry_055") })
      .toEqual({ artem: 5, lobsn: -5, dmi: 3, xswxs: 1, fcsm: -3, twik: 0 });
    expect(plan.snapshot).toMatchObject({ totalBountyCreated: 790, distributedRatingPoints: 656, outstandingBounty: 134, finished: false });
    expect(plan.snapshot.entries.find(entry => entry.entryId === "entry_055")).toMatchObject({ status: "active", bounty: 134 });

    const finished = replayPkoEvents([...fixture.events, plan.event, { kind: "finish", eventId: "fixture-finish", winnerEntryId: "entry_055" }]);
    expect(finished).toMatchObject({ totalBountyCreated: 790, distributedRatingPoints: 790, outstandingBounty: 0, finished: true });
    expect(finished.entries.find(entry => entry.entryId === "entry_055")).toMatchObject({ status: "winner", winnerBountyPoints: 134 });
    expect(finished.entries.filter(entry => entry.status === "eliminated")).toHaveLength(78);
  });

  it("replays a batch correction before all later events and preserves entry history", () => {
    const events: PkoEvent[] = [
      { kind: "entry", eventId: "e-f", entryId: "f1", playerId: "f", startingBounty: 10 },
      { kind: "entry", eventId: "e-l", entryId: "l1", playerId: "l", startingBounty: 10 },
      { kind: "entry", eventId: "e-a", entryId: "a1", playerId: "a", startingBounty: 10 },
      { kind: "entry", eventId: "e-v", entryId: "v1", playerId: "v", startingBounty: 10 },
      { kind: "entry", eventId: "e-d", entryId: "d1", playerId: "d", startingBounty: 10 },
      { kind: "entry", eventId: "e-x", entryId: "x1", playerId: "x", startingBounty: 10 },
      { kind: "knockout", eventId: "k1", eliminatedEntryId: "f1", shares: [{ recipientEntryId: "l1", points: 10 }] },
      { kind: "knockout", eventId: "k2", eliminatedEntryId: "v1", shares: [{ recipientEntryId: "a1", points: 10 }] },
      { kind: "knockout", eventId: "k3", eliminatedEntryId: "a1", shares: [{ recipientEntryId: "d1", points: 15 }] },
      { kind: "knockout", eventId: "k4", eliminatedEntryId: "d1", shares: [{ recipientEntryId: "x1", points: 18 }] },
    ];
    const plan = planPkoKnockoutCorrection({ events, targetEventId: "k1", eventId: "c1", reason: "Wrong recipient and dependent bounty recalculation", shares: [{ recipientEntryId: "a1", points: 10 }] });
    const result = plan.snapshot;
    expect(plan.event.corrections).toEqual([
      { targetEventId: "k1", shares: [{ recipientEntryId: "a1", points: 10 }] },
      { targetEventId: "k3", shares: [{ recipientEntryId: "d1", points: 20 }] },
      { targetEventId: "k4", shares: [{ recipientEntryId: "x1", points: 20 }] },
    ]);
    expect(result).toMatchObject({ totalBountyCreated: 60, distributedRatingPoints: 30, outstandingBounty: 30 });
    expect(result.entries.find(entry => entry.entryId === "f1")).toMatchObject({ status: "eliminated", bounty: 0 });
    expect(result.entries.find(entry => entry.entryId === "l1")).toMatchObject({ status: "active", bounty: 10, earnedKoPoints: 0 });
    expect(result.entries.find(entry => entry.entryId === "a1")).toMatchObject({ status: "eliminated", bounty: 0, earnedKoPoints: 10 });
    expect(result.entries.find(entry => entry.entryId === "d1")).toMatchObject({ status: "eliminated", bounty: 0, earnedKoPoints: 10 });
    expect(result.entries.find(entry => entry.entryId === "x1")).toMatchObject({ status: "active", bounty: 20, earnedKoPoints: 10 });
    expect(events.find(event => event.eventId === "k1")).toMatchObject({ kind: "knockout", shares: [{ recipientEntryId: "l1", points: 10 }] });
    expect(effectivePkoEvents([...events, plan.event]).find(event => event.eventId === "k1")).toMatchObject({ kind: "knockout", shares: [{ recipientEntryId: "a1", points: 10 }] });
  });

  it("rejects unknown, future, duplicate, or voided targets and malformed corrections", () => {
    const base: PkoEvent[] = [
      { kind: "entry", eventId: "e1", entryId: "a", playerId: "a", startingBounty: 10 },
      { kind: "entry", eventId: "e2", entryId: "b", playerId: "b", startingBounty: 10 },
      { kind: "knockout", eventId: "k1", eliminatedEntryId: "b", shares: [{ recipientEntryId: "a", points: 10 }] },
    ];
    const correction: PkoEvent = { kind: "correct_knockouts", eventId: "c1", reason: "Correct recipient", corrections: [{ targetEventId: "k1", shares: [{ recipientEntryId: "a", points: 10 }] }] };
    expect(() => replayPkoEvents([...base, { ...correction, corrections: [{ ...correction.corrections[0], targetEventId: "missing" }] }])).toThrow(/earlier knockout/);
    expect(() => replayPkoEvents([...base, { kind: "void_knockout", eventId: "v1", targetEventId: "k1" }, correction])).toThrow(/voided/);
    expect(() => replayPkoEvents([...base, correction, { ...correction, eventId: "c2" }])).toThrow(/already corrected/);
    expect(() => parsePkoEvent({ kind: "correct_knockouts", eventId: "c", reason: " ", corrections: [] })).toThrow();
  });

  it("keeps independent earlier corrections while planning another correction", () => {
    const events: PkoEvent[] = [
      { kind: "entry", eventId: "e-a", entryId: "a", playerId: "a", startingBounty: 10 },
      { kind: "entry", eventId: "e-b", entryId: "b", playerId: "b", startingBounty: 10 },
      { kind: "entry", eventId: "e-c", entryId: "c", playerId: "c", startingBounty: 10 },
      { kind: "entry", eventId: "e-d", entryId: "d", playerId: "d", startingBounty: 10 },
      ko("k1", "b", "a", 10), ko("k2", "c", "a", 15),
      { kind: "correct_knockouts", eventId: "fix-1", reason: "First independent fix", corrections: [{ targetEventId: "k1", shares: [{ recipientEntryId: "c", points: 10 }] }] },
    ];
    const plan = planPkoKnockoutCorrection({ events, targetEventId: "k2", eventId: "fix-2", reason: "Second independent fix", shares: [{ recipientEntryId: "d", points: 15 }] });
    expect(plan.event.corrections).toEqual([{ targetEventId: "k2", shares: [{ recipientEntryId: "d", points: 15 }] }]);
    expect(plan.snapshot.entries.find(entry => entry.entryId === "d")).toMatchObject({ bounty: 18, earnedKoPoints: 7 });
  });

  it("blocks recalculating a previously corrected dependent KO instead of overwriting its audit", () => {
    const events: PkoEvent[] = [
      { kind: "entry", eventId: "e-f", entryId: "f", playerId: "f", startingBounty: 10 },
      { kind: "entry", eventId: "e-w", entryId: "w", playerId: "w", startingBounty: 10 },
      { kind: "entry", eventId: "e-r", entryId: "r", playerId: "r", startingBounty: 10 },
      ko("k1", "f", "w", 10), ko("k2", "w", "r", 15),
      { kind: "correct_knockouts", eventId: "fix-k2", reason: "Previously reviewed", corrections: [{ targetEventId: "k2", shares: [{ recipientEntryId: "r", points: 15 }] }] },
    ];
    expect(() => planPkoKnockoutCorrection({ events, targetEventId: "k1", eventId: "fix-k1", reason: "New upstream fix", shares: [{ recipientEntryId: "r", points: 10 }] }))
      .toThrow(/Зависимый KO #5 уже исправлен/);
  });

  it("replays a split KO correction with odd shares, preserves re-entry, then awards the corrected winner pool once", () => {
    const events: PkoEvent[] = [
      { kind: "entry", eventId: "e-v", entryId: "v1", playerId: "victim", startingBounty: 9 },
      { kind: "entry", eventId: "e-w", entryId: "w1", playerId: "wrong", startingBounty: 9 },
      { kind: "entry", eventId: "e-r", entryId: "r1", playerId: "right", startingBounty: 9 },
      { kind: "entry", eventId: "e-z", entryId: "z1", playerId: "winner", startingBounty: 9 },
      { kind: "knockout", eventId: "split-ko", eliminatedEntryId: "v1", shares: [
        { recipientEntryId: "w1", points: 5 }, { recipientEntryId: "z1", points: 4 },
      ] },
      { kind: "knockout", eventId: "ko-wrong", eliminatedEntryId: "w1", shares: [{ recipientEntryId: "r1", points: 12 }] },
      { kind: "entry", eventId: "re-entry", entryId: "w2", playerId: "wrong", startingBounty: 9 },
      { kind: "knockout", eventId: "ko-re-entry", eliminatedEntryId: "w2", shares: [{ recipientEntryId: "z1", points: 9 }] },
      { kind: "knockout", eventId: "ko-right", eliminatedEntryId: "r1", shares: [{ recipientEntryId: "z1", points: 15 }] },
    ];
    const plan = planPkoKnockoutCorrection({ events, targetEventId: "split-ko", eventId: "fix-split", reason: "Correct split recipient", shares: [
      { recipientEntryId: "r1", points: 5 }, { recipientEntryId: "z1", points: 4 },
    ] });
    expect(plan.event.corrections).toEqual([
      { targetEventId: "split-ko", shares: [{ recipientEntryId: "r1", points: 5 }, { recipientEntryId: "z1", points: 4 }] },
      { targetEventId: "ko-wrong", shares: [{ recipientEntryId: "r1", points: 9 }] },
      { targetEventId: "ko-right", shares: [{ recipientEntryId: "z1", points: 17 }] },
    ]);
    expect(plan.snapshot.entries.find(entry => entry.entryId === "w2")).toMatchObject({ status: "eliminated", bounty: 0 });
    const finished = replayPkoEvents([...events, plan.event, { kind: "finish", eventId: "finish-corrected", winnerEntryId: "z1" }]);
    expect(finished).toMatchObject({ finished: true, totalBountyCreated: 45, distributedRatingPoints: 45, outstandingBounty: 0 });
    expect(finished.entries.filter(entry => entry.playerId === "wrong")).toHaveLength(2);
    expect(finished.players.find(player => player.playerId === "winner")?.winnerBountyPoints).toBeGreaterThan(0);
  });

  it("fails closed when a downstream split allocation no longer matches the recomputed bounty", () => {
    const events: PkoEvent[] = [
      { kind: "entry", eventId: "e-f", entryId: "f", playerId: "f", startingBounty: 10 },
      { kind: "entry", eventId: "e-a", entryId: "a", playerId: "a", startingBounty: 10 },
      { kind: "entry", eventId: "e-b", entryId: "b", playerId: "b", startingBounty: 10 },
      { kind: "entry", eventId: "e-r", entryId: "r", playerId: "r", startingBounty: 10 },
      ko("k1", "f", "a", 10),
      { kind: "knockout", eventId: "split-dependent", eliminatedEntryId: "a", shares: [{ recipientEntryId: "b", points: 8 }, { recipientEntryId: "r", points: 7 }] },
    ];
    expect(() => planPkoKnockoutCorrection({ events, targetEventId: "k1", eventId: "fix", reason: "Upstream", shares: [{ recipientEntryId: "r", points: 10 }] }))
      .toThrow(/Зависимый совместный KO #6 требует ручного распределения/);
  });

  it("does not recalculate a tournament whose ledger is already finished", () => {
    const finished: PkoEvent[] = [
      { kind: "entry", eventId: "e-a", entryId: "a", playerId: "a", startingBounty: 6 },
      { kind: "entry", eventId: "e-b", entryId: "b", playerId: "b", startingBounty: 6 },
      ko("k", "b", "a", 6),
      { kind: "finish", eventId: "finish", winnerEntryId: "a" },
    ];
    expect(() => planPkoKnockoutCorrection({ events: finished, targetEventId: "k", eventId: "correction", reason: "Historical", shares: [{ recipientEntryId: "a", points: 6 }] }))
      .toThrow(/Турнир уже завершён/);
  });
});
