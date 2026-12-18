/**
 * Pure PKO accounting. No database, ratings or tournament completion writes.
 * A durable, permission-checked transactional ledger must call this logic.
 * Split KO recipients/shares are always explicit administrator inputs:
 * this module deliberately does NOT invent a side-pot or odd-unit tie-break.
 */
export const PKO_STARTING_BOUNTY = 6;
/** Historical/default value. Never change: old event payloads omit this. */
export const LEGACY_PKO_STARTING_BOUNTY = 6;

export type PkoEntry = {
  entryId: string;
  playerId: string;
  bounty: number;
  earnedKoPoints: number;
  winnerBountyPoints: number;
  status: "active" | "eliminated" | "winner";
};

export type PkoEvent =
  | { eventId: string; kind: "entry"; entryId: string; playerId: string; startingBounty?: number }
  | { eventId: string; kind: "knockout"; eliminatedEntryId: string; shares: readonly { recipientEntryId: string; points: number }[] }
  | { eventId: string; kind: "finish"; winnerEntryId: string }
  | { eventId: string; kind: "void_knockout"; targetEventId: string }
  | { eventId: string; kind: "void_finish"; targetEventId: string }
  | { eventId: string; kind: "correct_knockouts"; reason: string; corrections: readonly {
      targetEventId: string;
      shares: readonly { recipientEntryId: string; points: number }[];
    }[] };

export type PkoPlayerTotals = {
  playerId: string;
  earnedKoPoints: number;
  winnerBountyPoints: number;
  totalPkoRatingPoints: number;
  entryCount: number;
};

export type PkoSnapshot = {
  entries: PkoEntry[];
  players: PkoPlayerTotals[];
  totalBountyCreated: number;
  distributedRatingPoints: number;
  outstandingBounty: number;
  finished: boolean;
  voidedKnockoutIds: string[];
  voidedFinishIds: string[];
};

export class PkoAccountingError extends Error {
  constructor(message: string) { super(message); this.name = "PkoAccountingError"; }
}

function nonemptyId(value: string, label: string): void {
  if (typeof value !== "string" || !value.trim()) throw new PkoAccountingError(`${label} is required`);
}
function safePositiveInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) throw new PkoAccountingError(`${label} must be a positive safe integer`);
}
function safeSum(a: number, b: number): number {
  const sum = a + b;
  if (!Number.isSafeInteger(sum)) throw new PkoAccountingError("PKO points integer overflow");
  return sum;
}

export function splitPkoBounty(share: number): { earnedPoints: number; growingBounty: number } {
  safePositiveInteger(share, "Bounty share");
  const earnedPoints = Math.floor(share / 2);
  return { earnedPoints, growingBounty: share - earnedPoints };
}

/**
 * Replays the immutable event stream from scratch. A void is accepted only
 * when all subsequent ledger events still form a valid, conserved history.
 * All writes/audit/idempotency/permissions belong to the caller's DB txn.
 */
export function replayPkoEvents(events: readonly PkoEvent[]): PkoSnapshot {
  const seen = new Map<string, PkoEvent>();
  const voided = new Set<string>();
  const voidedFinishes = new Set<string>();
  const correctedKnockouts = new Map<string, readonly { recipientEntryId: string; points: number }[]>();

  for (const event of events) {
    nonemptyId(event.eventId, "eventId");
    if (seen.has(event.eventId)) throw new PkoAccountingError(`Duplicate eventId: ${event.eventId}`);
    if (event.kind === "void_knockout") {
      nonemptyId(event.targetEventId, "targetEventId");
      const target = seen.get(event.targetEventId);
      if (!target || target.kind !== "knockout") throw new PkoAccountingError("Can void only an earlier knockout event");
      if (voided.has(event.targetEventId)) throw new PkoAccountingError("Knockout already voided");
      voided.add(event.targetEventId);
    }
    if (event.kind === "void_finish") {
      nonemptyId(event.targetEventId, "targetEventId");
      const target = seen.get(event.targetEventId);
      if (!target || target.kind !== "finish") throw new PkoAccountingError("Can void only an earlier finish event");
      if (voidedFinishes.has(event.targetEventId)) throw new PkoAccountingError("Finish already voided");
      voidedFinishes.add(event.targetEventId);
    }
    if (event.kind === "correct_knockouts") {
      for (const correction of event.corrections) {
        const target = seen.get(correction.targetEventId);
        if (!target || target.kind !== "knockout") throw new PkoAccountingError("Can correct only an earlier knockout event");
        if (voided.has(correction.targetEventId)) throw new PkoAccountingError("Cannot correct a voided knockout");
        if (correctedKnockouts.has(correction.targetEventId)) throw new PkoAccountingError("Knockout already corrected");
        correctedKnockouts.set(correction.targetEventId, correction.shares);
      }
    }
    seen.set(event.eventId, event);
  }
  if ([...correctedKnockouts.keys()].some(targetId => voided.has(targetId))) {
    throw new PkoAccountingError("Cannot correct a voided knockout");
  }

  const entries = new Map<string, PkoEntry>();
  let created = 0;
  let finished = false;

  for (const event of events) {
    if (finished) throw new PkoAccountingError("No events allowed after tournament finish");
    if (event.kind === "void_knockout" || event.kind === "void_finish" || event.kind === "correct_knockouts") continue;
    if (event.kind === "finish" && voidedFinishes.has(event.eventId)) continue;
    if (event.kind === "knockout" && voided.has(event.eventId)) continue;

    if (event.kind === "entry") {
      nonemptyId(event.entryId, "entryId");
      nonemptyId(event.playerId, "playerId");
      if (entries.has(event.entryId)) throw new PkoAccountingError(`Entry already exists: ${event.entryId}`);
      if ([...entries.values()].some(x => x.playerId === event.playerId && x.status === "active")) {
        throw new PkoAccountingError("Player already has an active entry");
      }
      const startingBounty = event.startingBounty ?? LEGACY_PKO_STARTING_BOUNTY;
      safePositiveInteger(startingBounty, "Starting bounty");
      entries.set(event.entryId, {
        entryId: event.entryId, playerId: event.playerId,
        bounty: startingBounty, earnedKoPoints: 0, winnerBountyPoints: 0, status: "active",
      });
      created = safeSum(created, startingBounty);
      continue;
    }

    if (event.kind === "knockout") {
      const shares = correctedKnockouts.get(event.eventId) ?? event.shares;
      nonemptyId(event.eliminatedEntryId, "eliminatedEntryId");
      const eliminated = entries.get(event.eliminatedEntryId);
      if (!eliminated || eliminated.status !== "active") throw new PkoAccountingError("Eliminated entry is not active");
      if (!Array.isArray(shares) || shares.length === 0) throw new PkoAccountingError("Explicit KO shares required");
      const recipients = new Set<string>();
      let shareTotal = 0;
      for (const share of shares) {
        nonemptyId(share.recipientEntryId, "recipientEntryId");
        safePositiveInteger(share.points, "KO share");
        if (share.recipientEntryId === eliminated.entryId || recipients.has(share.recipientEntryId)) {
          throw new PkoAccountingError("Duplicate or self-recipient KO share");
        }
        const recipient = entries.get(share.recipientEntryId);
        if (!recipient || recipient.status !== "active") throw new PkoAccountingError("KO recipient is not active");
        recipients.add(share.recipientEntryId);
        shareTotal = safeSum(shareTotal, share.points);
      }
      if (shareTotal !== eliminated.bounty) throw new PkoAccountingError("KO shares must exactly equal eliminated bounty");
      for (const share of shares) {
        const recipient = entries.get(share.recipientEntryId)!;
        const split = splitPkoBounty(share.points);
        recipient.earnedKoPoints = safeSum(recipient.earnedKoPoints, split.earnedPoints);
        recipient.bounty = safeSum(recipient.bounty, split.growingBounty);
      }
      eliminated.bounty = 0;
      eliminated.status = "eliminated";
      continue;
    }

    if (event.kind === "finish") {
      nonemptyId(event.winnerEntryId, "winnerEntryId");
      const active = [...entries.values()].filter(x => x.status === "active");
      if (active.length !== 1 || active[0].entryId !== event.winnerEntryId) {
        throw new PkoAccountingError("Finish requires exactly one surviving entry");
      }
      const winner = active[0];
      winner.winnerBountyPoints = safeSum(winner.winnerBountyPoints, winner.bounty);
      winner.bounty = 0;
      winner.status = "winner";
      finished = true;
    }
  }

  const all = [...entries.values()];
  const byPlayer = new Map<string, PkoPlayerTotals>();
  let outstandingBounty = 0;
  let distributedRatingPoints = 0;
  for (const entry of all) {
    outstandingBounty = safeSum(outstandingBounty, entry.bounty);
    distributedRatingPoints = safeSum(distributedRatingPoints, safeSum(entry.earnedKoPoints, entry.winnerBountyPoints));
    const prev = byPlayer.get(entry.playerId) ?? { playerId: entry.playerId, earnedKoPoints: 0, winnerBountyPoints: 0, totalPkoRatingPoints: 0, entryCount: 0 };
    prev.earnedKoPoints = safeSum(prev.earnedKoPoints, entry.earnedKoPoints);
    prev.winnerBountyPoints = safeSum(prev.winnerBountyPoints, entry.winnerBountyPoints);
    prev.totalPkoRatingPoints = safeSum(prev.earnedKoPoints, prev.winnerBountyPoints);
    prev.entryCount += 1;
    byPlayer.set(entry.playerId, prev);
  }
  if (safeSum(distributedRatingPoints, outstandingBounty) !== created) throw new PkoAccountingError("PKO bounty conservation violated");
  return {
    entries: all, players: [...byPlayer.values()], totalBountyCreated: created,
    distributedRatingPoints, outstandingBounty, finished,
    voidedKnockoutIds: [...voided], voidedFinishIds: [...voidedFinishes],
  };
}

/** Use only after replayPkoEvents has validated the full event stream. */
export function effectivePkoEvents(events: readonly PkoEvent[]): PkoEvent[] {
  const corrections = new Map<string, readonly { recipientEntryId: string; points: number }[]>();
  for (const event of events) if (event.kind === "correct_knockouts") {
    for (const correction of event.corrections) corrections.set(correction.targetEventId, correction.shares);
  }
  return events.map(event => event.kind === "knockout" && corrections.has(event.eventId)
    ? { ...event, shares: corrections.get(event.eventId)! }
    : event);
}

/**
 * Build one atomic correction event and replay every later KO. For dependent
 * single-recipient KOs this recalculates the total share from the corrected
 * eliminated-entry bounty while preserving the original recipient. A split
 * dependent KO needs an explicit human allocation and fails closed.
 */
export function planPkoKnockoutCorrection(input: {
  events: readonly PkoEvent[];
  targetEventId: string;
  eventId: string;
  reason: string;
  shares: readonly { recipientEntryId: string; points: number }[];
}): { event: Extract<PkoEvent, { kind: "correct_knockouts" }>; snapshot: PkoSnapshot } {
  const baseline = replayPkoEvents(input.events);
  if (baseline.finished) throw new PkoAccountingError("Турнир уже завершён; исправление исторического PKO-журнала заблокировано");
  const targetIndex = input.events.findIndex(event => event.eventId === input.targetEventId);
  const target = input.events[targetIndex];
  if (!target || target.kind !== "knockout") throw new PkoAccountingError("Can correct only an existing knockout event");
  if (baseline.voidedKnockoutIds.includes(input.targetEventId)) throw new PkoAccountingError("Cannot correct a voided knockout");
  if (input.events.some(event => event.kind === "correct_knockouts" && event.corrections.some(correction => correction.targetEventId === input.targetEventId))) {
    throw new PkoAccountingError("Этот KO уже исправлен; повторная коррекция заблокирована");
  }
  const currentTarget = effectivePkoEvents(input.events).find(event => event.eventId === input.targetEventId);
  if (currentTarget?.kind === "knockout" && JSON.stringify(currentTarget.shares) === JSON.stringify(input.shares)) {
    throw new PkoAccountingError("Новое распределение совпадает с текущим; исправление не требуется");
  }

  // Start from today's effective stream so independent prior corrections stay
  // in force. A downstream KO already corrected elsewhere may still be
  // replayed if its current allocation remains valid; if this correction
  // changes its required total, fail closed instead of silently superseding it.
  const working = effectivePkoEvents(input.events);
  const corrections: Array<{ targetEventId: string; shares: readonly { recipientEntryId: string; points: number }[] }> = [
    { targetEventId: target.eventId, shares: input.shares },
  ];
  working[targetIndex] = { ...target, shares: input.shares };
  replayPkoEvents(working.slice(0, targetIndex + 1));

  for (let index = targetIndex + 1; index < working.length; index += 1) {
    const event = working[index];
    if (event.kind !== "knockout") continue;
    const prefix = replayPkoEvents(working.slice(0, index));
    const eliminated = prefix.entries.find(entry => entry.entryId === event.eliminatedEntryId);
    if (!eliminated || eliminated.status !== "active") throw new PkoAccountingError(`Зависимый KO #${index + 1}: выбывший вход неактивен; исправление заблокировано`);
    const recordedTotal = event.shares.reduce((total, share) => safeSum(total, share.points), 0);
    if (recordedTotal === eliminated.bounty) continue;
    if (event.shares.length !== 1) throw new PkoAccountingError(`Зависимый совместный KO #${index + 1} требует ручного распределения; исправление заблокировано`);
    if (input.events.some(existing => existing.kind === "correct_knockouts" && existing.corrections.some(correction => correction.targetEventId === event.eventId))) {
      throw new PkoAccountingError(`Зависимый KO #${index + 1} уже исправлен; пересмотрите обе коррекции вместе, прежде чем менять это событие`);
    }
    const shares = [{ recipientEntryId: event.shares[0].recipientEntryId, points: eliminated.bounty }];
    corrections.push({ targetEventId: event.eventId, shares });
    working[index] = { ...event, shares };
  }

  const correctionEvent = parsePkoEvent({
    kind: "correct_knockouts", eventId: input.eventId, reason: input.reason,
    corrections,
  }) as Extract<PkoEvent, { kind: "correct_knockouts" }>;
  const snapshot = replayPkoEvents([...input.events, correctionEvent]);
  return { event: correctionEvent, snapshot };
}
/** Parse an untrusted staff API payload. The replay engine accepts typed events;
 * this parser is the mandatory JSON boundary so unknown kinds/keys cannot
 * silently become no-op ledger records. */
export function parsePkoEvent(raw: unknown): PkoEvent {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new PkoAccountingError("PKO event must be an object");
  const obj = raw as Record<string, unknown>;
  const id = (value: unknown, label: string): string => {
    if (typeof value !== "string" || value.trim() !== value || value.length < 1 || value.length > 128) {
      throw new PkoAccountingError(`${label} must be a nonempty ID (max 128 characters)`);
    }
    return value;
  };
  const only = (keys: readonly string[]) => {
    if (Object.keys(obj).some(key => !keys.includes(key))) throw new PkoAccountingError("Unexpected PKO event field");
  };
  const eventId = id(obj.eventId, "eventId");
  switch (obj.kind) {
    case "entry":
      only(["kind", "eventId", "entryId", "playerId", "startingBounty"]);
      if (obj.startingBounty !== undefined && (!Number.isSafeInteger(obj.startingBounty) || (obj.startingBounty !== 6 && obj.startingBounty !== 10))) {
        throw new PkoAccountingError("Unsupported PKO starting bounty");
      }
      return { kind: "entry", eventId, entryId: id(obj.entryId, "entryId"), playerId: id(obj.playerId, "playerId"), ...(obj.startingBounty === undefined ? {} : { startingBounty: obj.startingBounty as number }) };
    case "knockout": {
      only(["kind", "eventId", "eliminatedEntryId", "shares"]);
      if (!Array.isArray(obj.shares) || obj.shares.length < 1 || obj.shares.length > 100) {
        throw new PkoAccountingError("PKO knockout requires 1..100 explicit recipient shares");
      }
      const shares = obj.shares.map((rawShare: unknown) => {
        if (!rawShare || typeof rawShare !== "object" || Array.isArray(rawShare)) throw new PkoAccountingError("Invalid PKO share");
        const share = rawShare as Record<string, unknown>;
        if (Object.keys(share).some(key => !["recipientEntryId", "points"].includes(key))) throw new PkoAccountingError("Unexpected PKO share field");
        if (!Number.isSafeInteger(share.points) || (share.points as number) <= 0) throw new PkoAccountingError("Invalid PKO share points");
        return { recipientEntryId: id(share.recipientEntryId, "recipientEntryId"), points: share.points as number };
      });
      return { kind: "knockout", eventId, eliminatedEntryId: id(obj.eliminatedEntryId, "eliminatedEntryId"), shares };
    }
    case "void_knockout":
      only(["kind", "eventId", "targetEventId"]);
      return { kind: "void_knockout", eventId, targetEventId: id(obj.targetEventId, "targetEventId") };
    case "void_finish":
      only(["kind", "eventId", "targetEventId"]);
      return { kind: "void_finish", eventId, targetEventId: id(obj.targetEventId, "targetEventId") };
    case "correct_knockouts": {
      only(["kind", "eventId", "reason", "corrections"]);
      if (typeof obj.reason !== "string" || obj.reason.trim() !== obj.reason || obj.reason.length < 1 || obj.reason.length > 500) {
        throw new PkoAccountingError("Correction reason must contain 1..500 characters");
      }
      if (!Array.isArray(obj.corrections) || obj.corrections.length < 1 || obj.corrections.length > 100) {
        throw new PkoAccountingError("PKO correction requires 1..100 target knockouts");
      }
      const targets = new Set<string>();
      const corrections = obj.corrections.map((rawCorrection: unknown) => {
        if (!rawCorrection || typeof rawCorrection !== "object" || Array.isArray(rawCorrection)) throw new PkoAccountingError("Invalid KO correction");
        const correction = rawCorrection as Record<string, unknown>;
        if (Object.keys(correction).some(key => !["targetEventId", "shares"].includes(key))) throw new PkoAccountingError("Unexpected KO correction field");
        const targetEventId = id(correction.targetEventId, "targetEventId");
        if (targets.has(targetEventId)) throw new PkoAccountingError("Duplicate KO correction target");
        targets.add(targetEventId);
        if (!Array.isArray(correction.shares) || correction.shares.length < 1 || correction.shares.length > 100) throw new PkoAccountingError("KO correction requires 1..100 shares");
        const recipients = new Set<string>();
        const shares = correction.shares.map((rawShare: unknown) => {
          if (!rawShare || typeof rawShare !== "object" || Array.isArray(rawShare)) throw new PkoAccountingError("Invalid corrected KO share");
          const share = rawShare as Record<string, unknown>;
          if (Object.keys(share).some(key => !["recipientEntryId", "points"].includes(key))) throw new PkoAccountingError("Unexpected corrected KO share field");
          const recipientEntryId = id(share.recipientEntryId, "recipientEntryId");
          if (recipients.has(recipientEntryId) || !Number.isSafeInteger(share.points) || (share.points as number) <= 0) throw new PkoAccountingError("Invalid or duplicate corrected KO share");
          recipients.add(recipientEntryId);
          return { recipientEntryId, points: share.points as number };
        });
        return { targetEventId, shares };
      });
      return { kind: "correct_knockouts", eventId, reason: obj.reason, corrections };
    }
    case "finish":
      only(["kind", "eventId", "winnerEntryId"]);
      return { kind: "finish", eventId, winnerEntryId: id(obj.winnerEntryId, "winnerEntryId") };
    default:
      throw new PkoAccountingError("Unknown PKO event kind");
  }
}
