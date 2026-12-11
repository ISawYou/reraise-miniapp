"use client";

import { BackButton } from "@/components/ui/back-button";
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
import { getScoringRulesDescription } from "@/lib/rating-scoring-rules";
import { getDefaultNewTournamentScoringRulesVersion } from "@/lib/rating-scoring-rules";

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

export default function AdminTournamentCreatePage() {
  const [player, setPlayer] = useState<Player | null>(null);
  const [accessChecked, setAccessChecked] = useState(false);

  const [title, setTitle] = useState(DEFAULT_TOURNAMENT_TEMPLATE.title);
  const [description, setDescription] = useState(DEFAULT_TOURNAMENT_TEMPLATE.description);
  const [startAt, setStartAt] = useState("");
  const [lateRegistrationEndsAt, setLateRegistrationEndsAt] = useState("");
  const [maxPlayers, setMaxPlayers] = useState("20");
  const [preset, setPreset] = useState<TournamentPreset>(DEFAULT_TOURNAMENT_TYPE);
  const [rebalanceRulesEnabled, setRebalanceRulesEnabled] = useState(false);
  const [scoringRulesLoaded, setScoringRulesLoaded] = useState(false);
  const [scoringRulesVersion, setScoringRulesVersion] = useState<"current" | "bounty_rebalance_v1">("current");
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

  useEffect(() => {
    const type = presetToTournamentFields(preset).tournament_type;
    setScoringRulesVersion(getDefaultNewTournamentScoringRulesVersion(type, rebalanceRulesEnabled));
  }, [preset, rebalanceRulesEnabled]);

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
        const isoStartAt = new Date(startAt).toISOString();
        const data = await fetchAdminJson<{ season: { title: string } }>(
          `/api/admin/seasons/resolve?start_at=${encodeURIComponent(isoStartAt)}`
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
  }, [startAt]);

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

      await fetchAdminJson<{ tournament: unknown }>("/api/admin/tournaments", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          location: CLUB_ADDRESS,
          start_at: new Date(startAt).toISOString(),
          late_registration_ends_at: lateRegistrationEndsAt ? new Date(lateRegistrationEndsAt).toISOString() : null,
          max_players: Number(maxPlayers),
          tournament_type,
          is_final,
          placement_points_multiplier: parsedPlacementPointsMultiplier,
          ...(player?.role === "admin" && scoringRulesLoaded ? { scoring_rules_version: scoringRulesVersion } : {}),
        }),
      });

      setMessage("Турнир создан");
      setTitle(DEFAULT_TOURNAMENT_TEMPLATE.title);
      setDescription(DEFAULT_TOURNAMENT_TEMPLATE.description);
      setStartAt("");
      setMaxPlayers("20");
      setPreset(DEFAULT_TOURNAMENT_TYPE);
      setScoringRulesVersion("current");
      setPlacementPointsMultiplier(String(DEFAULT_BOOST_PLACEMENT_POINTS_MULTIPLIER));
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

          <label className="mt-4 block text-sm text-white/80">Дата и время</label>
          <input
            type="datetime-local"
            value={startAt}
            onChange={(e) => setStartAt(e.target.value)}
            className="mt-2 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 outline-none"
          />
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
          <label className="mt-4 block text-sm text-white/80">Тип турнира</label>
          <select
            value={preset}
            onChange={(e) => {
              const nextPreset = e.target.value as TournamentPreset;
              const template = TOURNAMENT_PRESET_TEMPLATES[nextPreset];
              setPreset(nextPreset);
              if (!['bounty', 'boss_bounty', 'progressive_knockout'].includes(nextPreset)) setScoringRulesVersion("current");
              if (nextPreset === "qualification_final") { setMaxPlayers("18"); setLateRegistrationEndsAt(""); }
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

          {["bounty", "boss_bounty", "progressive_knockout"].includes(preset) ? (
            <div className="mt-4 rounded-lg border border-amber-400/20 bg-amber-400/5 p-3">
              {player?.role === "admin" && scoringRulesLoaded ? <>
                <label className="block text-sm text-white/80" htmlFor="scoring-rules-version">
                  Версия рейтинговых правил
                </label>
                <select
                  id="scoring-rules-version"
                  value={scoringRulesVersion}
                  onChange={(event) => setScoringRulesVersion(event.target.value as "current" | "bounty_rebalance_v1")}
                  className="mt-2 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-white"
                >
                  {rebalanceRulesEnabled ? <option value="bounty_rebalance_v1">Утверждённая новая версия</option> : null}
                  <option value="current">Прежние правила</option>
                </select>
              </> : <p className="text-sm font-medium text-white/80">Версию правил для нового турнира назначает сервер</p>}
              <p className="mt-2 text-xs text-amber-100/70">
                {scoringRulesLoaded
                  ? `Для новых турниров по умолчанию действует ${getDefaultNewTournamentScoringRulesVersion(presetToTournamentFields(preset).tournament_type, rebalanceRulesEnabled)}. Версия фиксируется при создании и не меняется после регистрации, кроме отдельного подтверждённого перехода до начала игры.`
                  : "Настройка версии не загружена; итоговую версию при создании проверит сервер."}
              </p>
              {scoringRulesLoaded && getScoringRulesDescription(presetToTournamentFields(preset).tournament_type, player?.role === "admin" ? scoringRulesVersion : getDefaultNewTournamentScoringRulesVersion(presetToTournamentFields(preset).tournament_type, rebalanceRulesEnabled)).length > 0 ? (
                <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-white/75">
                  {getScoringRulesDescription(presetToTournamentFields(preset).tournament_type, player?.role === "admin" ? scoringRulesVersion : getDefaultNewTournamentScoringRulesVersion(presetToTournamentFields(preset).tournament_type, rebalanceRulesEnabled)).map((line) => <li key={line}>{line}</li>)}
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
        </div>
      </div>
    </main>
  );
}
