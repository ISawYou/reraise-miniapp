"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchAdminJson } from "@/lib/client-request";

type OwnInvitation = {
  id: string;
  status: "pending" | "confirmed" | "declined" | "expired" | "cancelled";
  title: string;
  startAt: string;
  responseDeadline: string;
};

function formatMoscow(value: string) {
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Europe/Moscow", dateStyle: "long", timeStyle: "short",
  }).format(new Date(value)) + " МСК";
}

export function TournamentInvitationCard({ tournamentId, onUpdated }: {
  tournamentId: string;
  onUpdated?: () => void | Promise<void>;
}) {
  const [invitation, setInvitation] = useState<OwnInvitation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const payload = await fetchAdminJson<{ invitation: OwnInvitation | null }>(
        `/api/tournaments/${tournamentId}/invitation`, undefined, { retries: 0 },
      );
      setInvitation(payload.invitation);
    } catch (reason) {
      setInvitation(null);
      if (reason instanceof Error && !reason.message.includes("войти")) setError(reason.message);
    }
  }, [tournamentId]);

  useEffect(() => { void load(); }, [load]);

  async function respond(action: "confirm" | "decline") {
    if (!invitation || busy) return;
    setBusy(true);
    setError(null);
    try {
      await fetchAdminJson(`/api/tournaments/${tournamentId}/invitation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invitation_id: invitation.id, action }),
      }, { retries: 0 });
      await load();
      await onUpdated?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось ответить на приглашение");
    } finally {
      setBusy(false);
    }
  }

  if (!invitation) return error ? <p role="alert" className="mt-3 text-sm text-red-200">{error}</p> : null;
  const pending = invitation.status === "pending" && new Date(invitation.responseDeadline).getTime() > Date.now();
  const statusText = pending ? "Ожидает ответа"
    : invitation.status === "confirmed" ? "Участие подтверждено"
      : invitation.status === "declined" ? "Вы отказались"
        : invitation.status === "expired" || invitation.status === "pending" ? "Срок ответа истёк"
          : "Приглашение отменено";

  return (
    <section aria-label="Персональное приглашение" data-testid="tournament-invitation-card" className="mt-4 rounded-2xl border border-[#d7b55a]/35 bg-[#d7b55a]/[0.07] p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[#e7ca7b]">Персональное приглашение</p>
          <h2 className="mt-1 text-base font-semibold text-white">{invitation.title}</h2>
          <p className="mt-1 text-sm text-white/65">Начало: {formatMoscow(invitation.startAt)}</p>
          <p className="mt-1 text-sm text-white/65">Ответить до: {formatMoscow(invitation.responseDeadline)}</p>
        </div>
        <span className="shrink-0 rounded-full border border-white/10 px-2.5 py-1 text-xs text-white/75">{statusText}</span>
      </div>
      {pending ? (
        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button type="button" disabled={busy} onClick={() => void respond("confirm")} className="rounded-xl bg-emerald-500 px-4 py-3 text-sm font-semibold text-black disabled:opacity-60">
            {busy ? "Сохраняем…" : "Подтвердить участие"}
          </button>
          <button type="button" disabled={busy} onClick={() => void respond("decline")} className="rounded-xl border border-white/15 bg-white/[0.05] px-4 py-3 text-sm font-semibold text-white disabled:opacity-60">
            Не смогу участвовать
          </button>
        </div>
      ) : null}
      {error ? <p role="alert" className="mt-3 text-sm text-red-200">{error}</p> : null}
    </section>
  );
}
