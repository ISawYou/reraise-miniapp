"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { BackButton } from "@/components/ui/back-button";
import { fetchAdminJson } from "@/lib/client-request";
import { resolveCurrentPlayer } from "@/lib/current-player";
import type { Player } from "@/types/domain";

type Candidate = { playerId: string; displayName: string; adminDisplayName: string | null; username: string | null };
type Invitation = {
  id: string; playerId: string; displayName: string; adminDisplayName: string | null; username: string | null;
  status: string; invitedAt: string; responseDeadline: string; respondedAt: string | null;
};
type Model = {
  tournament: { id: string; title: string; startAt: string; status: string; maxPlayers: number; activeSeats: number; registrationMode: string; ratingEnabled: boolean | null; tournamentType: string; startingStack: number | null; maxReEntries: number | null; reentryFeeRub: number | null };
  invitations: Invitation[]; candidates: Candidate[];
};
type Selected = Candidate & { deadline: string };

const STATUS: Record<string, string> = {
  pending: "Ожидает", confirmed: "Подтвердил", declined: "Отказался", expired: "Срок истёк", cancelled: "Отменено",
};

function moscowLocal(iso: string) {
  const date = new Date(iso);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Moscow", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}T${value.hour}:${value.minute}`;
}

function defaultDeadline(startAt: string) {
  const date = moscowLocal(startAt).slice(0, 10).split("-").map(Number);
  const calendar = new Date(Date.UTC(date[0], date[1] - 1, date[2]));
  calendar.setUTCDate(calendar.getUTCDate() - 2);
  return `${calendar.toISOString().slice(0, 10)}T23:59`;
}

function asMoscowIso(local: string) {
  return new Date(`${local}:00+03:00`).toISOString();
}

function displayName(row: Candidate) {
  return row.adminDisplayName?.trim() || row.displayName;
}

export default function TournamentInvitationsAdminPage() {
  const params = useParams<{ id: string }>();
  const tournamentId = params?.id;
  const [player, setPlayer] = useState<Player | null>(null);
  const [accessChecked, setAccessChecked] = useState(false);
  const [model, setModel] = useState<Model | null>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Selected[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [defaultResponseDeadline, setDefaultResponseDeadline] = useState("");

  const load = useCallback(async (search: string, isCurrent: () => boolean = () => true) => {
    if (!tournamentId) return;
    const data = await fetchAdminJson<Model>(`/api/admin/tournaments/${tournamentId}/invitations?q=${encodeURIComponent(search)}`, undefined, { retries: 0 });
    if (isCurrent()) {
      setModel(data);
      setDefaultResponseDeadline((current) => current || defaultDeadline(data.tournament.startAt));
    }
  }, [tournamentId]);

  useEffect(() => {
    let active = true;
    resolveCurrentPlayer().then((current) => {
      if (active) setPlayer(current);
    }).catch(() => undefined).finally(() => { if (active) setAccessChecked(true); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!accessChecked || !tournamentId || player?.role !== "admin") return;
    void load("").catch((reason) => setError(reason instanceof Error ? reason.message : "Не удалось загрузить приглашения"));
  }, [accessChecked, load, player?.role, tournamentId]);

  useEffect(() => {
    if (!accessChecked || player?.role !== "admin" || query.trim().length < 2) {
      setModel((current) => current ? { ...current, candidates: [] } : current);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      void load(query, () => active).catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Поиск не выполнен"); });
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [accessChecked, load, player?.role, query, tournamentId]);

  const activeCount = useMemo(() => model?.tournament.activeSeats ?? 0, [model]);

  function toggleCandidate(candidate: Candidate) {
    setSelected((rows) => rows.some((row) => row.playerId === candidate.playerId)
      ? rows.filter((row) => row.playerId !== candidate.playerId)
      : [...rows, { ...candidate, deadline: defaultResponseDeadline }]);
  }

  async function sendInvitations() {
    if (!model || !tournamentId || selected.length === 0) return;
    setBusy(true); setError(null); setMessage(null);
    try {
      const result = await fetchAdminJson<{ created: number; notified: number }>(`/api/admin/tournaments/${tournamentId}/invitations`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invites: selected.map((row) => ({ player_id: row.playerId, response_deadline: asMoscowIso(row.deadline) })) }),
      }, { retries: 0 });
      setSelected([]);
      setMessage(`Создано приглашений: ${result.created}. Telegram-уведомлений отправлено: ${result.notified}.`);
      await load(query);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось отправить приглашения");
    } finally { setBusy(false); }
  }

  async function cancelInvitation(invitationId: string) {
    if (!tournamentId) return;
    const invitation = model?.invitations.find((row) => row.id === invitationId);
    if (invitation?.status === "confirmed" && !window.confirm(
      "Отменить подтверждённое участие и освободить место? Это разрешено только до начала турнира и до появления игровых данных.",
    )) return;
    setBusy(true); setError(null); setMessage(null);
    try {
      await fetchAdminJson(`/api/admin/tournaments/${tournamentId}/invitations/${invitationId}`, { method: "DELETE" }, { retries: 0 });
      await load(query);
      setMessage("Приглашение отменено. Освободившееся место можно предложить замене.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Не удалось отменить приглашение"); }
    finally { setBusy(false); }
  }

  if (!accessChecked) return <main className="min-h-screen bg-black p-6 text-white">Загружаем страницу…</main>;
  if (player?.role !== "admin") return <main className="min-h-screen bg-black p-6 text-white">Доступ запрещён</main>;

  return (
    <main className="min-h-screen bg-black px-4 py-6 text-white">
      <div className="mx-auto max-w-3xl">
        <BackButton href="/admin/tournaments" className="mb-4" />
        <header className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
          <p className="text-xs uppercase tracking-wide text-[#d7b55a]">Закрытый турнир</p>
          <h1 className="mt-1 text-xl font-bold">{model?.tournament.title ?? "Приглашения"}</h1>
          {model ? <p className="mt-2 text-sm text-white/65">Подтвердили: {model.invitations.filter((row) => row.status === "confirmed").length} · Ожидают: {model.invitations.filter((row) => row.status === "pending").length} · Активные места: {activeCount}/{model.tournament.maxPlayers}</p> : null}
          {model ? <p className="mt-1 text-xs text-white/45">Начало {new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", dateStyle: "long", timeStyle: "short" }).format(new Date(model.tournament.startAt))} МСК</p> : null}
        </header>

        <section className="mt-4 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
          <h2 className="font-semibold">Найти игроков и отправить приглашения</h2>
          <label className="mt-3 block text-sm text-white/70">Поиск по нику</label>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Введите часть ника" className="mt-1 w-full rounded-lg border border-white/10 bg-black/50 px-3 py-2" />
          <label className="mt-3 block text-sm text-white/70">Срок ответа по умолчанию (МСК)</label>
          <input type="datetime-local" value={defaultResponseDeadline} onChange={(event) => setDefaultResponseDeadline(event.target.value)} className="mt-1 w-full rounded-lg border border-white/10 bg-black/50 px-3 py-2" />
          <div className="mt-3 space-y-2">
            {model?.candidates.map((candidate) => {
              const checked = selected.some((row) => row.playerId === candidate.playerId);
              return <label key={candidate.playerId} className="flex items-center gap-3 rounded-lg border border-white/10 p-3 text-sm">
                <input type="checkbox" checked={checked} onChange={() => toggleCandidate(candidate)} />
                <span>{displayName(candidate)}{candidate.username ? <span className="ml-2 text-white/45">@{candidate.username}</span> : null}</span>
              </label>;
            })}
          </div>
          {selected.length ? <div className="mt-4 space-y-2">
            <p className="text-sm font-medium">Выбрано: {selected.length}</p>
            {selected.map((row) => <label key={row.playerId} className="grid gap-1 rounded-lg border border-white/10 p-3 text-sm sm:grid-cols-[1fr_auto] sm:items-center">
              <span>{displayName(row)} <span className="text-xs text-white/45">Срок ответа (МСК)</span></span>
              <input aria-label={`Срок ответа: ${displayName(row)}`} type="datetime-local" value={row.deadline} onChange={(event) => setSelected((items) => items.map((item) => item.playerId === row.playerId ? { ...item, deadline: event.target.value } : item))} className="rounded-lg border border-white/10 bg-black/50 px-2 py-1.5" />
            </label>)}
            <button type="button" disabled={busy} onClick={() => void sendInvitations()} className="w-full rounded-xl bg-[#d7b55a] px-4 py-3 font-semibold text-black disabled:opacity-60">{busy ? "Сохраняем…" : `Пригласить выбранных (${selected.length})`}</button>
            <p className="text-xs text-white/45">Укажите одного игрока, чтобы пригласить замену с индивидуальным сроком ответа.</p>
          </div> : null}
        </section>

        <section className="mt-4 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
          <h2 className="font-semibold">История приглашений</h2>
          <div className="mt-3 space-y-2">
            {model?.invitations.map((row) => <article key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 p-3">
              <div><p className="text-sm font-medium">{row.adminDisplayName?.trim() || row.displayName}{row.username ? <span className="ml-2 text-xs text-white/45">@{row.username}</span> : null}</p>
                <p className="mt-1 text-xs text-white/50">{STATUS[row.status] ?? row.status} · ответить до {new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", dateStyle: "short", timeStyle: "short" }).format(new Date(row.responseDeadline))} МСК</p></div>
              {row.status === "pending" || row.status === "confirmed" ? <button type="button" disabled={busy} onClick={() => void cancelInvitation(row.id)} className="rounded-lg border border-white/15 px-3 py-2 text-xs text-white/75 disabled:opacity-50">{row.status === "confirmed" ? "Отменить подтверждение / освободить место" : "Отменить приглашение"}</button> : null}
            </article>)}
            {model?.invitations.length === 0 ? <p className="text-sm text-white/50">Приглашений пока нет.</p> : null}
          </div>
        </section>

        {message ? <p role="status" className="mt-3 rounded-xl border border-emerald-400/20 bg-emerald-500/10 p-3 text-sm text-emerald-100">{message}</p> : null}
        {error ? <p role="alert" className="mt-3 rounded-xl border border-red-400/20 bg-red-500/10 p-3 text-sm text-red-100">{error}</p> : null}
        <Link href="/admin/tournaments" className="mt-4 inline-block text-sm text-white/55">Назад к турнирам</Link>
      </div>
    </main>
  );
}
