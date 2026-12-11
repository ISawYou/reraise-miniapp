"use client";

import { useState } from "react";
import { fetchAdminJson } from "@/lib/client-request";
import { SCORING_RULE_TRANSITION_CONFIRMATION } from "@/lib/rating-scoring-rules";

export function ScoringRuleTransitionPanel({
  tournamentId,
  expectedStartAt,
  onComplete,
}: {
  tournamentId: string;
  expectedStartAt: string;
  onComplete: () => void;
}) {
  const [confirmation, setConfirmation] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setSaving(true);
    setError(null);
    try {
      await fetchAdminJson(`/api/admin/tournaments/${encodeURIComponent(tournamentId)}/scoring-rules/transition`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedVersion: "current", expectedStartAt, confirmation }),
      });
      onComplete();
      setConfirmation("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось изменить версию правил");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mt-4 rounded-lg border border-amber-400/30 bg-amber-400/5 p-3" data-testid="scoring-rule-transition">
      <h3 className="text-sm font-semibold text-amber-100">Перевести предстоящий турнир на утверждённые правила</h3>
      <p className="mt-1 text-xs text-white/70">Действие сохраняет турнир и регистрации. Оно доступно только до начала игры и до любых игровых данных; версия и действие будут записаны в аудит.</p>
      <label className="mt-3 block text-xs text-white/70" htmlFor="scoring-rule-confirmation">Введите: {SCORING_RULE_TRANSITION_CONFIRMATION}</label>
      <input id="scoring-rule-confirmation" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} className="mt-1 w-full rounded border border-white/15 bg-black/40 px-3 py-2 text-sm text-white" autoComplete="off" />
      <button type="button" disabled={saving || confirmation !== SCORING_RULE_TRANSITION_CONFIRMATION} onClick={() => void submit()} className="mt-2 min-h-10 rounded bg-amber-400 px-3 py-2 text-sm font-semibold text-black disabled:cursor-not-allowed disabled:opacity-40">
        {saving ? "Проверяем и сохраняем…" : "Подтвердить переход"}
      </button>
      {error ? <p role="alert" className="mt-2 text-sm text-red-300">{error}</p> : null}
    </section>
  );
}
