import "server-only";

import { and, eq } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { tournamentScoringRuleTransitions, tournaments } from "@/lib/db/schema";
import { SCORING_RULE_TRANSITION_CONFIRMATION } from "@/lib/rating-scoring-rules";

export class ScoringRuleTransitionError extends Error {
  constructor(message: string, public readonly status = 409) {
    super(message);
    this.name = "ScoringRuleTransitionError";
  }
}

export async function transitionUpcomingTournamentScoringRules(input: {
  tournamentId: string;
  actorId: string;
  expectedVersion: "current";
  expectedStartAt: string;
  confirmation: string;
}) {
  if (input.confirmation !== SCORING_RULE_TRANSITION_CONFIRMATION) {
    throw new ScoringRuleTransitionError("Введите точную фразу подтверждения перехода", 400);
  }
  if (input.expectedVersion !== "current" || !Number.isFinite(Date.parse(input.expectedStartAt))) {
    throw new ScoringRuleTransitionError("Данные турнира устарели. Обновите страницу", 400);
  }
  if (process.env.DATABASE_PROVIDER !== "postgres") {
    throw new ScoringRuleTransitionError("Переход рейтинговых правил доступен только в PostgreSQL", 503);
  }

  try {
    return await db.transaction(async (tx) => {
    // FOR UPDATE conflicts with registration FK KEY SHARE locks and with
    // tournament status/start updates. The transition and any concurrent
    // start/registration therefore serialize on this one canonical row.
    const [tournament] = await tx.select({
      id: tournaments.id,
      type: tournaments.tournamentType,
      status: tournaments.status,
      sourceMode: tournaments.sourceMode,
      formula: tournaments.ratingFormulaVersion,
      rules: tournaments.scoringRulesVersion,
      startAt: tournaments.startAt,
    }).from(tournaments).where(eq(tournaments.id, input.tournamentId)).for("update");
    if (!tournament) throw new ScoringRuleTransitionError("Турнир не найден", 404);

    const expectedStartAt = new Date(input.expectedStartAt);
    if (tournament.rules !== "current" || tournament.startAt.getTime() !== expectedStartAt.getTime()) {
      throw new ScoringRuleTransitionError("Версия или время турнира изменились. Обновите страницу", 409);
    }
    if (!["bounty", "boss_bounty", "progressive_knockout"].includes(tournament.type) || tournament.formula !== "v2") {
      throw new ScoringRuleTransitionError("Переход применим только к Bounty, Boss Bounty и PKO с Rating V2", 409);
    }
    if (tournament.sourceMode !== "POSTGRESQL" || tournament.status !== "open" || tournament.startAt.getTime() <= Date.now()) {
      throw new ScoringRuleTransitionError("Разрешён только предстоящий открытый PostgreSQL-турнир до времени начала", 409);
    }

    // Lock existing operational rows too: comments/payment-only rows do not
    // block the transition, but a concurrent staff update cannot add scoring
    // facts between this check and the guarded tournament UPDATE.
    await tx.execute(sql`SELECT 1 FROM public.tournament_operations WHERE tournament_id = ${input.tournamentId} FOR UPDATE`);
    const [facts] = await tx.execute(sql`SELECT
      EXISTS (SELECT 1 FROM public.tournament_late_registration WHERE tournament_id = ${input.tournamentId}) AS frozen,
      EXISTS (SELECT 1 FROM public.results WHERE tournament_id = ${input.tournamentId}) AS has_results,
      EXISTS (SELECT 1 FROM public.tournament_attendance WHERE tournament_id = ${input.tournamentId}) AS has_attendance,
      EXISTS (SELECT 1 FROM public.tournament_live_entries WHERE tournament_id = ${input.tournamentId}) AS has_live_entries,
      EXISTS (SELECT 1 FROM public.tournament_player_eliminations WHERE tournament_id = ${input.tournamentId}) AS has_eliminations,
      EXISTS (SELECT 1 FROM public.tournament_rebuy_state WHERE tournament_id = ${input.tournamentId}) AS has_reentry_state,
      EXISTS (SELECT 1 FROM public.tournament_pko_events WHERE tournament_id = ${input.tournamentId}) AS has_pko_events,
      EXISTS (SELECT 1 FROM public.staff_tournament_live_edits WHERE tournament_id = ${input.tournamentId}) AS has_live_edit_audit,
      EXISTS (SELECT 1 FROM public.tournament_operations o WHERE o.tournament_id = ${input.tournamentId}
        AND (o.free_reentries IS NOT NULL OR o.knockouts IS NOT NULL OR o.boss_knockouts IS NOT NULL
          OR o.mystery_points IS NOT NULL OR o.mystery_envelopes_won IS NOT NULL OR o.place IS NOT NULL)) AS has_operation_facts,
      EXISTS (SELECT 1 FROM public.tournament_operation_audit WHERE tournament_id = ${input.tournamentId}
        AND (after ?| ARRAY['free_reentries','knockouts','boss_knockouts','mystery_points','mystery_envelopes_won','place'])) AS has_scoring_audit,
      (SELECT count(*)::int FROM public.registrations WHERE tournament_id = ${input.tournamentId}) AS registrations`);
    const state = facts as Record<string, boolean | number>;
    const blocked = ["frozen", "has_results", "has_attendance", "has_live_entries", "has_eliminations", "has_reentry_state", "has_pko_events", "has_live_edit_audit", "has_operation_facts", "has_scoring_audit"];
    const reasons = blocked.filter((field) => state[field] === true);
    if (reasons.length) {
      throw new ScoringRuleTransitionError("Обнаружены игровые, рейтинговые или зафиксированные данные; версия не изменена", 409);
    }
    // Re-check after acquiring all locks. A request can wait behind a
    // registration/start transaction long enough to cross the scheduled
    // start time; do not rely on the pre-lock wall-clock check.
    if (tournament.startAt.getTime() <= Date.now()) {
      throw new ScoringRuleTransitionError("Время начала уже наступило; переход правил закрыт", 409);
    }

    const [transaction] = await tx.execute(sql`SELECT txid_current() AS id`);
    const transactionId = BigInt((transaction as { id: string | bigint }).id);
    await tx.insert(tournamentScoringRuleTransitions).values({
      tournamentId: input.tournamentId,
      actorId: input.actorId,
      fromVersion: "current",
      toVersion: "bounty_rebalance_v1",
      expectedStartAt,
      transactionId,
    });
    const [updated] = await tx.update(tournaments)
      .set({ scoringRulesVersion: "bounty_rebalance_v1" })
      .where(and(eq(tournaments.id, input.tournamentId), eq(tournaments.scoringRulesVersion, "current")))
      .returning({ id: tournaments.id, scoringRulesVersion: tournaments.scoringRulesVersion });
    if (!updated) throw new ScoringRuleTransitionError("Версия уже изменилась; обновите страницу", 409);
    return { ...updated, registrations: Number(state.registrations), transitioned: true };
    }, { isolationLevel: "serializable" });
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === "23514" || code === "23505" || code === "40001") {
      throw new ScoringRuleTransitionError("Параллельное изменение или защитная проверка не позволили перейти. Обновите турнир и повторно проверьте его состояние", 409);
    }
    throw error;
  }
}
