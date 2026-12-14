"use client";

import { BackButton } from "@/components/ui/back-button";
import Link from "next/link";
import { useEffect, useState } from "react";
import { resolveCurrentPlayer } from "@/lib/current-player";
import { fetchAdminJson } from "@/lib/client-request";
import { CLUB_ADDRESS } from "@/config/club";
import { isStaff } from "@/lib/roles";
import {
  FINAL_MONTH_LABEL,
  FINAL_MONTH_PRESET,
  TOURNAMENT_PRESET_TEMPLATES,
  DEFAULT_BOOST_PLACEMENT_POINTS_MULTIPLIER,
  parsePlacementPointsMultiplierInput,
  presetToTournamentFields,
  type TournamentPreset,
} from "@/config/tournament-presets";
import type { Player } from "@/types/domain";
import { getDefaultNewTournamentScoringRulesVersion } from "@/lib/rating-scoring-rules";
import { getTournamentPublicScoringLines } from "@/lib/tournament-helpers";

export const TOURNAMENT_TYPE_OPTIONS: Array<{ value: TournamentPreset; label: string }> = [
  { value: "classic", label: "Classic" },
  { value: "phoenix", label: "Phoenix" },
  { value: "deep_stack", label: "Deep Stack" },
  { value: "bounty", label: "Bounty Hunters" },
  { value: "boss_bounty", label: "Boss Bounty" },
  { value: "win_the_button", label: "Win The Button" },
  { value: "mystery_bounty", label: "Mystery Bounty" },
  { value: "crazy_pineapple", label: "Crazy Pineapple" },
  { value: "bomb_pot", label: "Bomb Pot" },
  { value: "boost_rating", label: "Boost Rating" },
  { value: "free_roll", label: "Free-roll" },
  { value: "omaha_holdem_mix", label: "Omaha / Hold'em Mix" },
  { value: "progressive_knockout", label: "Progressive Knockout" },
  { value: FINAL_MONTH_PRESET, label: FINAL_MONTH_LABEL },
];

const DEFAULT_TOURNAMENT_TYPE: TournamentPreset = "classic";
const DEFAULT_TOURNAMENT_TEMPLATE = TOURNAMENT_PRESET_TEMPLATES[DEFAULT_TOURNAMENT_TYPE];

function moscowInstant(local: string) {
  return new Date(`${local}:00+03:00`).toISOString();
}

export default function AdminTournamentCreatePage() {
  const [player, setPlayer] = useState<Player | null>(null);
  const [accessChecked, setAccessChecked] = useState(false);

  const [title, setTitle] = useState(DEFAULT_TOURNAMENT_TEMPLATE.title);
  const [description, setDescription] = useState(DEFAULT_TOURNAMENT_TEMPLATE.description);
  const [akisScheduleMode, setAkisScheduleMode] = useState(false);
  const [startDate, setStartDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [localStartAt, setLocalStartAt] = useState("");
  const startAt = akisScheduleMode
    ? startDate && startTime ? `${startDate}T${startTime}` : ""
    : localStartAt;
  const startAtIso = startAt ? (akisScheduleMode ? moscowInstant(startAt) : new Date(startAt).toISOString()) : "";
  const [lateRegistrationEndsAt, setLateRegistrationEndsAt] = useState("");
  const [maxPlayers, setMaxPlayers] = useState("20");
  const [registrationMode, setRegistrationMode] = useState<"public" | "invite_only">("public");
  const [ratingEnabled, setRatingEnabled] = useState(true);
  const [maxReEntries, setMaxReEntries] = useState("");
  const [reentryFeeRub, setReentryFeeRub] = useState("");
  const [createdTournamentId, setCreatedTournamentId] = useState<string | null>(null);
  const [preset, setPreset] = useState<TournamentPreset>(DEFAULT_TOURNAMENT_TYPE);
  const [rebalanceRulesEnabled, setRebalanceRulesEnabled] = useState(false);
  const [scoringRulesLoaded, setScoringRulesLoaded] = useState(false);
  const scoringRulesVersion = getDefaultNewTournamentScoringRulesVersion(
    presetToTournamentFields(preset).tournament_type,
    rebalanceRulesEnabled,
  );
  // Only shown for Boost / PHOENIX; all other presets submit 1.
  const [placementPointsMultiplier, setPlacementPointsMultiplier] = useState(
    String(DEFAULT_BOOST_PLACEMENT_POINTS_MULTIPLIER)
  );
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resolvedSeason, setResolvedSeason] = useState<{ title: string } | null>(null);
  const [seasonError, setSeasonError] = useState<string | null>(null);

  useEffect(() => {
    async function loadPage() {
      try {
        const ensuredPlayer = await resolveCurrentPlayer();
        setPlayer(ensuredPlayer);
        if (isStaff(ensuredPlayer.role)) {
          try {
            const rules = await fetchAdminJson<{ enabled: boolean }>("/api/admin/tournaments?scope=scoring-rules");
            setRebalanceRulesEnabled(rules.enabled === true);
            setScoringRulesLoaded(true);
          } catch {
            // The server remains authoritative; don't claim a default in UI
            // when the policy endpoint could not be read.
            setRebalanceRulesEnabled(false);
            setScoringRulesLoaded(false);
          }
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Ошибка загрузки страницы");
      } finally {
        setAccessChecked(true);
      }
    }

    loadPage();
  }, []);

  // Read-only preview only -- calls the same canonical server-side
  // resolver the actual create request uses (see app/api/admin/seasons/
  // resolve/route.ts). No client-side date-resolution logic here; this
  // never gates submission by itself, the server re-resolves and validates
  // at save time regardless.
  useEffect(() => {
    if (!startAt) {
      setResolvedSeason(null);
      setSeasonError(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const data = await fetchAdminJson<{ season: { title: string } }>(
          `/api/admin/seasons/resolve?start_at=${encodeURIComponent(startAtIso)}`
        );
        if (!cancelled) {
          setResolvedSeason(data.season);
          setSeasonError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setResolvedSeason(null);
          setSeasonError(err instanceof Error ? err.message : "Не удалось определить сезон");
        }
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [startAt, startAtIso]);

  async function handleCreateTournament() {
    if (!title.trim()) {
      setError("Введите название турнира");
      return;
    }

    if (!description.trim()) {
      setError("Введите описание турнира");
      return;
    }

    if (!startAt) {
      setError("Выберите дату и время");
      return;
    }

    if (!maxPlayers || Number(maxPlayers) <= 0) {
      setError("Укажите корректный лимит игроков");
      return;
    }

    const { tournament_type: tournamentType } = presetToTournamentFields(preset);

    const parsedPlacementPointsMultiplier = parsePlacementPointsMultiplierInput(
      tournamentType,
      placementPointsMultiplier
    );
    if (parsedPlacementPointsMultiplier === null) {
      setError("Коэффициент буста должен быть положительным числом (не более 2 знаков после запятой)");
      return;
    }

    try {
      setLoading(true);
      setMessage(null);
      setError(null);

      const { tournament_type, is_final } = presetToTournamentFields(preset);

      const created = await fetchAdminJson<{ tournament: { id: string } }>("/api/admin/tournaments", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          location: CLUB_ADDRESS,
          start_at: startAtIso,
          late_registration_ends_at: lateRegistrationEndsAt ? new Date(lateRegistrationEndsAt).toISOString() : null,
          max_players: Number(maxPlayers),
          tournament_type,
          is_final,
          registration_mode: registrationMode,
          rating_enabled: ratingEnabled,
          max_reentries: maxReEntries === "" ? null : Number(maxReEntries),
          reentry_fee_rub: reentryFeeRub === "" ? null : Number(reentryFeeRub),
          placement_points_multiplier: parsedPlacementPointsMultiplier,
        }),
      });

      setMessage("Турнир создан");
      setCreatedTournamentId(created.tournament.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка создания турнира");
    } finally {
      setLoading(false);
    }
  }

  if (!accessChecked) {
    return (
      <main className="min-h-screen bg-black px-4 py-6 text-white">
        <div className="mx-auto max-w-3xl">
          <p className="text-sm text-white/70">Загружаем страницу создания...</p>
        </div>
      </main>
    );
  }

  if (!isStaff(player?.role)) {
    return (
      <main className="min-h-screen bg-black px-4 py-6 text-white">
        <div className="mx-auto max-w-3xl">
          <BackButton href="/admin" className="mb-4" />

          <div className="rounded-xl border border-white/10 bg-white/5 p-4">
            <h1 className="text-xl font-semibold">Доступ запрещён</h1>
            <p className="mt-2 text-sm text-white/70">
              Эта страница доступна только администратору.
            </p>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-black px-4 py-6 text-white">
      <div className="mx-auto max-w-3xl">
        <BackButton href="/admin" className="mb-4" />

        <h1 className="text-2xl font-bold">Создание турнира</h1>
        <p className="mt-2 text-sm text-white/70">
          Заполните базовые параметры нового турнира.
        </p>

        {message ? (
          <div className="mt-4 rounded-xl border border-green-500/30 bg-green-500/10 p-4 text-sm text-green-200">
            {message}
          </div>
        ) : null}

        {error ? (
          <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
            {error}
          </div>
        ) : null}

        <div className="mt-6 rounded-xl border border-white/10 bg-white/5 p-4">
          <label className="block text-sm text-white/80">Название турнира</label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Например, Friday Deep Stack"
            className="mt-2 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 outline-none"
          />

          <label className="mt-4 block text-sm text-white/80">
            Описание турнира
          </label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Например, bounty, повторный вход, поздняя регистрация 60 минут"
            className="mt-2 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 outline-none"
            rows={4}
          />

          <label className="mt-4 block text-sm text-white/80">Дата и время начала{akisScheduleMode ? " (МСК)" : ""}</label>
          {akisScheduleMode ? (
            <div className="mt-2 grid grid-cols-2 gap-2">
              <input aria-label="Дата начала" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 outline-none" />
              <input aria-label="Время начала" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 outline-none" />
            </div>
          ) : (
            <input aria-label="Дата и время начала" type="datetime-local" value={localStartAt} onChange={(e) => setLocalStartAt(e.target.value)} className="mt-2 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 outline-none" />
          )}
          {startAt ? (
            resolvedSeason ? (
              <p className="mt-1.5 text-xs text-white/50">Сезон: {resolvedSeason.title}</p>
            ) : seasonError ? (
              <p className="mt-1.5 text-xs text-red-300">{seasonError}</p>
            ) : null
          ) : null}

          <label className="mt-4 block text-sm text-white/80">
            Лимит игроков
          </label>
          <input
            type="number"
            min="1"
            value={maxPlayers}
            onChange={(e) => setMaxPlayers(e.target.value)}
            className="mt-2 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 outline-none"
          />

          <label className="mb-4 block text-sm text-white/70">Конец поздней регистрации (местное время устройства)<input type="datetime-local" className="mt-2 block w-full rounded-xl border border-white/15 bg-black p-3 text-white" value={lateRegistrationEndsAt} onChange={e=>setLateRegistrationEndsAt(e.target.value)} disabled={preset==="qualification_final"}/></label>
          <button type="button" onClick={() => {
            setTitle("АКИС — Финальный турнир");
            setDescription("Закрытый финальный турнир АКИС. Игровая механика Phoenix. Первый вход бесплатный. Максимум один re-entry за 1 500 ₽. Турнир не участвует в рейтинге клуба. Подтвердите участие до 17 декабря 2026 года, 23:59 МСК. Поздняя регистрация закрывается администратором вручную.");
            setAkisScheduleMode(true); setStartDate("2026-12-19"); setStartTime(""); setMaxPlayers("18"); setPreset("phoenix");
            setRegistrationMode("invite_only"); setRatingEnabled(false); setMaxReEntries("1"); setReentryFeeRub("1500");
            setLateRegistrationEndsAt(""); setPlacementPointsMultiplier("1"); setCreatedTournamentId(null);
          }} className="mb-2 rounded-lg border border-[#d7b55a]/40 px-3 py-2 text-sm text-[#e7ca7b]">Заполнить параметры АКИС · 19.12.2026</button>

          <label className="mt-4 block text-sm text-white/80">Тип турнира</label>
          <select
            value={preset}
            onChange={(e) => {
              const nextPreset = e.target.value as TournamentPreset;
              const template = TOURNAMENT_PRESET_TEMPLATES[nextPreset];
              setPreset(nextPreset);
              setAkisScheduleMode(false);
              if (nextPreset === "qualification_final") { setMaxPlayers("18"); setLateRegistrationEndsAt(""); }
              setRatingEnabled(nextPreset !== FINAL_MONTH_PRESET && nextPreset !== "qualification_final");
              setTitle(template.title);
              setDescription(template.description);
              if (nextPreset === "phoenix") setPlacementPointsMultiplier("1");
              if (nextPreset === "boost_rating") {
                setPlacementPointsMultiplier(String(DEFAULT_BOOST_PLACEMENT_POINTS_MULTIPLIER));
              }
            }}
            className="mt-2 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 outline-none"
          >
            {TOURNAMENT_TYPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>

          <div className="mt-4 space-y-3 rounded-xl border border-white/10 bg-black/20 p-3">
            <label className="flex items-start gap-2 text-sm text-white/80">
              <input type="checkbox" checked={registrationMode === "invite_only"} onChange={(event) => setRegistrationMode(event.target.checked ? "invite_only" : "public")} />
              <span>Закрытый допуск по персональным приглашениям</span>
            </label>
            <label className="flex items-start gap-2 text-sm text-white/80">
              <input type="checkbox" checked={ratingEnabled} onChange={(event) => setRatingEnabled(event.target.checked)} />
              <span>Начислять рейтинг клуба</span>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-white/65">Максимум re-entry<input type="number" min="0" max={preset === "phoenix" ? "1" : undefined} value={maxReEntries} onChange={(event) => setMaxReEntries(event.target.value)} placeholder="Без ограничения" className="mt-1 w-full rounded-lg border border-white/10 bg-black/40 px-2 py-2 text-sm text-white" /></label>
              <label className="text-xs text-white/65">Цена re-entry, ₽<input type="number" min="0" value={reentryFeeRub} onChange={(event) => setReentryFeeRub(event.target.value)} placeholder="Не задана" className="mt-1 w-full rounded-lg border border-white/10 bg-black/40 px-2 py-2 text-sm text-white" /></label>
            </div>
            {registrationMode === "invite_only" ? <p className="text-xs text-white/50">Неприглашённые игроки не смогут записаться. После создания откроется управление приглашениями.</p> : null}
          </div>

          {["bounty", "boss_bounty", "progressive_knockout"].includes(preset) ? (
            <div className="mt-4 rounded-lg border border-amber-400/20 bg-amber-400/5 p-3">
              <p className="text-sm font-medium text-white/80">Условия рейтинга назначаются автоматически при создании турнира.</p>
              {scoringRulesLoaded ? (
                <ul className="mt-2 space-y-1 text-xs leading-snug text-white/75">
                  {getTournamentPublicScoringLines(presetToTournamentFields(preset).tournament_type, scoringRulesVersion).map((line) => <li key={line}>{line}</li>)}
                </ul>
              ) : null}
            </div>
          ) : null}

          {preset === "boost_rating" || preset === "phoenix" ? (
            <>
              <label className="mt-4 block text-sm text-white/80">
                Коэффициент буста (очки за место)
              </label>
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={placementPointsMultiplier}
                onChange={(e) => setPlacementPointsMultiplier(e.target.value)}
                placeholder="Например, 2 или 1.5"
                className="mt-2 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 outline-none"
              />
              <p className="mt-1 text-xs text-white/50">
                Умножает только рейтинговые очки за занятое место. +2 за участие не умножаются.
                Фиксируется в структуре мест при закрытии поздней регистрации.
              </p>
            </>
          ) : null}

          <button
            type="button"
            onClick={handleCreateTournament}
            disabled={loading}
            className="mt-4 w-full rounded-lg bg-yellow-500 py-2 font-semibold text-black disabled:opacity-60"
          >
            {loading ? "Создаём..." : "Создать турнир"}
          </button>
          {createdTournamentId && registrationMode === "invite_only" ? <Link href={`/admin/tournaments/${createdTournamentId}/invitations`} className="mt-3 block w-full rounded-lg border border-[#d7b55a]/40 px-3 py-2.5 text-center text-sm font-semibold text-[#e7ca7b]">Перейти к приглашениям</Link> : null}
        </div>
      </div>
    </main>
  );
}
