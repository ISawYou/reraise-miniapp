"use client";

import {admitTournamentPlayer,getStaffAdmissionContext} from "@/features/admin-tournament-admission";
import {admissionConfirmation} from "@/lib/admin-admission";
import { BackButton } from "@/components/ui/back-button";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState, useRef, type ReactNode } from "react";
import { resolveCurrentPlayer } from "@/lib/current-player";
import {
  addAdminTournamentParticipant,
  addExistingPlayerToTournament,
  getAdminTournamentParticipants,
  getTournamentById,
  removeAdminTournamentParticipant,
  updateTournament,
  type AdminTournamentParticipant,
} from "@/features/tournaments";
import {
  admitTournamentPlayerFromWaitlist,
  markTournamentPlayerNoShow,
} from "@/features/tournament-roster-actions";
import { fetchAdminJson } from "@/lib/client-request";
import { getPlayerAvatarFallback, getPlayerAvatarUrl } from "@/lib/player-avatar";
import {
  getExpectedPrizePlaces,
  getTournamentTypeBonusLines,
  getTournamentTypeLabel,
} from "@/lib/tournament-helpers";
import { isStaff } from "@/lib/roles";
import {
  FINAL_MONTH_LABEL,
  FINAL_MONTH_PRESET,
  TOURNAMENT_PRESET_TEMPLATES,
  presetToTournamentFields,
  tournamentToPreset,
  DEFAULT_BOOST_PLACEMENT_POINTS_MULTIPLIER,
  parsePlacementPointsMultiplierInput,
  type TournamentPreset,
} from "@/config/tournament-presets";
import { FINAL_PARTICIPANTS_ADMIN_NOTE } from "@/lib/tournament-final-policy";
import type { Player } from "@/types/domain";
import { ScoringRuleTransitionPanel } from "./scoring-rule-transition-panel";

export const TOURNAMENT_TYPE_OPTIONS: Array<{ value: TournamentPreset; label: string }> = [
  { value: "qualification_final", label: "ФИНАЛ ОТБОРА (закрытый, без рейтинга)" },
  { value: "classic", label: "Texas Classic" },
  { value: "phoenix", label: "Phoenix" },
  { value: "deep_stack", label: "Deep Stack" },
  { value: "bounty", label: "Bounty" },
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

// Compact policy badges for one participant row (admin-only data).
function ParticipantPolicyBadges({ participant }: { participant: AdminTournamentParticipant }) {
  if (!participant.online_registration_restricted && participant.no_show_count === 0) {
    return null;
  }
  return (
    <div className="mt-0.5 flex flex-wrap gap-1">
      {participant.online_registration_restricted ? (
        <span className="rounded-md border border-amber-400/30 bg-amber-500/10 px-1.5 py-0.5 text-[11px] font-medium text-amber-200">
          ⚠ После неявки
        </span>
      ) : null}
      {participant.no_show_count > 0 ? (
        <span className="rounded-md border border-white/10 bg-white/[0.06] px-1.5 py-0.5 text-[11px] text-white/60">
          Неявок: {participant.no_show_count}
        </span>
      ) : null}
    </div>
  );
}

// A waitlist registration carrying THIS tournament's "Не пришёл" mark is a
// quarantined no-show -- shown in its own "Не пришли" section, never in (or
// counted toward) the normal waitlist. Auto-promotion skips it server-side
// (features/tournament-waitlist-capacity.ts, NO-SHOW QUARANTINE).
function isQuarantinedNoShow(participant: AdminTournamentParticipant): boolean {
  return participant.status === "waitlist" && participant.no_show_at != null;
}

function ParticipantIdentity({ participant }: { participant: AdminTournamentParticipant }) {
  const avatarUrl = getPlayerAvatarUrl({
    display_name: participant.admin_nick,
    custom_avatar_url: participant.custom_avatar_url,
    telegram_avatar_url: participant.telegram_avatar_url,
  });
  const avatarFallback = getPlayerAvatarFallback({ display_name: participant.admin_nick });

  return (
    <div data-testid="participant-identity" className="flex min-w-0 flex-1 items-center gap-3">
      {avatarUrl ? (
        <img
          src={avatarUrl}
          alt={participant.admin_nick}
          className="h-9 w-9 flex-shrink-0 rounded-full border border-white/10 object-cover"
        />
      ) : (
        <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.06] text-sm font-semibold text-white/80">
          {avatarFallback}
        </div>
      )}
      {/* Full nickname, never truncated: wraps, and breaks inside a
          genuinely long unbroken nick instead of overflowing. */}
      <div className="min-w-0 flex-1">
        <p
          data-testid="participant-nick"
          className="whitespace-normal break-words text-sm font-medium leading-snug text-white [overflow-wrap:anywhere]"
        >
          {participant.admin_nick}
        </p>
        <ParticipantPolicyBadges participant={participant} />
      </div>
    </div>
  );
}

// Two-level participant card: identity (avatar + full nickname + badges)
// on top, actions on their own row below -- so on a narrow phone the
// buttons never squeeze the nickname. From `sm` up it collapses back into
// one compact row.
function ParticipantCard({
  participant,
  testId,
  children,
}: {
  participant: AdminTournamentParticipant;
  testId: string;
  children: ReactNode;
}) {
  return (
    <div
      data-testid={testId}
      className="flex flex-col gap-2.5 px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
    >
      <ParticipantIdentity participant={participant} />
      <div
        data-testid="participant-actions"
        className="flex w-full items-center gap-2 sm:w-auto sm:flex-shrink-0"
      >
        {children}
      </div>
    </div>
  );
}

const PARTICIPANT_ACTION_BUTTON_BASE =
  "min-h-10 flex-1 rounded-lg px-3 py-2 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-black disabled:opacity-50 disabled:cursor-not-allowed sm:min-h-0 sm:flex-none sm:py-1.5 sm:text-xs";

function toDateTimeLocalValue(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const pad = (part: number) => String(part).padStart(2, "0");

  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
  ].join("-") + `T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function AdminTournamentEditPage() {
  const params = useParams<{ id: string }>();
  const tournamentId = params?.id;

  const [player, setPlayer] = useState<Player | null>(null);
  const [accessChecked, setAccessChecked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [startAt, setStartAt] = useState("");
  const [lateRegistrationEndsAt, setLateRegistrationEndsAt] = useState("");
  const [maxPlayers, setMaxPlayers] = useState("20");
  const [preset, setPreset] = useState<TournamentPreset>("classic");
  // Derived, not stored separately -- the one real TournamentType behind
  // whatever preset is selected (final_month always derives to "classic").
  // Used anywhere real per-type behavior (bonus lines, the type label) is
  // needed; is_final is the only signal for anything final-specific.
  const { tournament_type: tournamentType, is_final: isFinal } = presetToTournamentFields(preset);
  // Loaded from the stored tournament and submitted back unchanged unless
  // the admin edits it -- never silently reset to the default.
  const [placementPointsMultiplier, setPlacementPointsMultiplier] = useState(
    String(DEFAULT_BOOST_PLACEMENT_POINTS_MULTIPLIER)
  );
  const [resolvedSeason, setResolvedSeason] = useState<{ title: string } | null>(null);
  const [seasonError, setSeasonError] = useState<string | null>(null);
  const [tournamentStatus, setTournamentStatus] = useState<string | null>(null);
  const [scoringRulesVersion, setScoringRulesVersion] = useState<"current" | "bounty_rebalance_v1">("current");
  const [persistedTournamentStartAt, setPersistedTournamentStartAt] = useState<string | null>(null);
  const [participants, setParticipants] = useState<AdminTournamentParticipant[]>([]);
  // Snapshot remains frozen; staff additions use separately confirmed admission.
  const [lateRegistrationClosed, setLateRegistrationClosed] = useState(false);
  const [physicalArrival,setPhysicalArrival]=useState(false);
  const [frozenPrizeCount,setFrozenPrizeCount]=useState<number|null>(null);
  const admissionRequest=useRef<{key:string;id:string}|null>(null);
  async function confirmedAdmission(target:{playerId?:string;nickname?:string},nickname:string){
    const context=await getStaffAdmissionContext(tournamentId!,target.playerId);
    setFrozenPrizeCount(context.ratedPlaces);
    if(context.status==='completed'){setError('Турнир завершён — добавление запрещено');return false;}
    if(context.tournamentType==='qualification_final'){
      const result=target.playerId?await addExistingPlayerToTournament(tournamentId!,target.playerId):await addAdminTournamentParticipant(tournamentId!,target.nickname!);
      if(!result.ok){setError(result.error);return false;}setMessage('Участник добавлен');return true;
    }
    if(context.noShowRestricted&&!physicalArrival){setError('Для допуска после неявки подтвердите физическое присутствие игрока');return false;}
    if((context.phase!=='normal'||context.noShowRestricted)&&!window.confirm(admissionConfirmation(context.phase,nickname,context.title)+(context.noShowRestricted?'\n\nУ игрока ограничение после неявки. Подтверждаю физическое присутствие и отдельный допуск со снятием ограничения.':'')+(physicalArrival?'\n\nПодтверждаю: игрок физически пришёл и получил первый стек.':'')))return false;
    const key=JSON.stringify({target,physicalArrival});if(admissionRequest.current?.key!==key)admissionRequest.current={key,id:crypto.randomUUID()};
    const result=await admitTournamentPlayer({tournamentId:tournamentId!,requestId:admissionRequest.current.id,...target,expectedPhase:context.phase,confirmed:context.phase!=='normal',arrivalConfirmed:physicalArrival,noShowAdmissionConfirmed:context.noShowRestricted&&physicalArrival});
    if(!result.ok){setError(result.error);return false;}
    setMessage(result.noOp?'Игрок уже зарегистрирован':result.status==='waitlist'?'Игрок добавлен в лист ожидания':physicalArrival?'Игрок добавлен и отмечен как «Пришёл»':'Участник добавлен');admissionRequest.current=null;setPhysicalArrival(false);return true;
  }
  const [showAddParticipantForm, setShowAddParticipantForm] = useState(false);
  const [newParticipantNick, setNewParticipantNick] = useState("");
  const [participantSaving, setParticipantSaving] = useState(false);
  const [deletingRegistrationId, setDeletingRegistrationId] = useState<string | null>(null);
  // No-show policy actions. `savedIsFinal` is the STORED is_final (the
  // preset dropdown above may hold an unsaved change).
  const [savedIsFinal, setSavedIsFinal] = useState(false);
  const [noShowCandidate, setNoShowCandidate] = useState<AdminTournamentParticipant | null>(null);
  const [rosterActionRegistrationId, setRosterActionRegistrationId] = useState<string | null>(null);

  const [addMode, setAddMode] = useState<"new" | "existing">("existing");
  const [allPlayers, setAllPlayers] = useState<Player[]>([]);
  const [playersLoading, setPlayersLoading] = useState(false);
  const [playerSearch, setPlayerSearch] = useState("");
  const [addingExistingPlayerId, setAddingExistingPlayerId] = useState<string | null>(null);

  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadParticipants(currentTournamentId: string) {
    const participantsData = await getAdminTournamentParticipants(currentTournamentId);
    setParticipants(participantsData);
  }

  // Display-only; on any failure the controls stay visible and the server
  // still rejects (addAdminTournamentParticipant / addExistingPlayerToTournament).
  async function refreshLateRegistrationClosed(currentTournamentId: string): Promise<boolean> {
    try {
      const payload = await fetchAdminJson<{ snapshot: unknown | null }>(
        `/api/admin/tournaments/${currentTournamentId}/late-registration`
      );
      const closed = payload?.snapshot != null;
      setLateRegistrationClosed(closed);

      return closed;
    } catch {
      return false;
    }
  }

  useEffect(() => {
    async function loadPage() {
      try {
        if (!tournamentId) {
          throw new Error("Tournament id not found");
        }

        const ensuredPlayer = await resolveCurrentPlayer();
        setPlayer(ensuredPlayer);

        if (!isStaff(ensuredPlayer.role)) {
          return;
        }

        const tournament = await getTournamentById(tournamentId);
        const participantsData = await getAdminTournamentParticipants(tournamentId);

        setTitle(tournament.title);
        setFrozenPrizeCount(tournament.frozen_rating_places_count??null);
        setDescription(tournament.description ?? "");
        setLocation(tournament.location ?? "");
        setStartAt(toDateTimeLocalValue(tournament.start_at));
        setPersistedTournamentStartAt(tournament.start_at);
        setMaxPlayers(String(tournament.max_players));
        setLateRegistrationEndsAt(tournament.late_registration_ends_at ? toDateTimeLocalValue(tournament.late_registration_ends_at) : "");
        setPreset(tournamentToPreset(tournament));
        // A stored Boost / PHOENIX value is authoritative; other types have
        // 1 stored, so pre-fill the boost default in case the admin
        // switches this tournament to a multiplier-enabled format.
        setPlacementPointsMultiplier(
          String(
            tournament.tournament_type === "boost_rating" || tournament.tournament_type === "phoenix"
              ? tournament.placement_points_multiplier
              : DEFAULT_BOOST_PLACEMENT_POINTS_MULTIPLIER
          )
        );
        setTournamentStatus(tournament.status);
        setScoringRulesVersion(tournament.scoring_rules_version ?? "current");
        setSavedIsFinal(tournament.is_final === true);
        setParticipants(participantsData);
        await refreshLateRegistrationClosed(tournamentId);
      } catch (err) {
        const nextMessage =
          err instanceof Error ? err.message : "Ошибка загрузки турнира";
        setError(nextMessage);
      } finally {
        setAccessChecked(true);
        setLoading(false);
      }
    }

    loadPage();
  }, [tournamentId]);

  // Read-only preview, same canonical resolver the save action itself uses
  // (see app/api/admin/seasons/resolve/route.ts) -- for a COMPLETED
  // tournament this still shows what the date resolves to today, but
  // saving will NOT move it between seasons (see updateTournament's doc
  // comment in features/tournaments.ts): historical season membership is
  // frozen.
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

  async function handleSave() {
    if (!tournamentId) {
      return;
    }

    if (!title.trim()) {
      setError("Введите название турнира");
      return;
    }

    if (!description.trim()) {
      setError("Введите описание турнира");
      return;
    }

    if (!location.trim()) {
      setError("Укажите место проведения");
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

    const parsedPlacementPointsMultiplier = parsePlacementPointsMultiplierInput(
      tournamentType,
      placementPointsMultiplier
    );
    if (parsedPlacementPointsMultiplier === null) {
      setError("Коэффициент буста должен быть положительным числом (не более 2 знаков после запятой)");
      return;
    }

    try {
      setSaving(true);
      setMessage(null);
      setError(null);

      await updateTournament(tournamentId, {
        title: title.trim(),
        description: description.trim(),
        location: location.trim(),
        start_at: new Date(startAt).toISOString(),
        late_registration_ends_at: lateRegistrationEndsAt ? new Date(lateRegistrationEndsAt).toISOString() : null,
        max_players: Number(maxPlayers),
        tournament_type: tournamentType,
        is_final: isFinal,
        placement_points_multiplier: parsedPlacementPointsMultiplier,
      });

      setMessage("Турнир обновлен");
    } catch (err) {
      const nextMessage =
        err instanceof Error ? err.message : "Ошибка сохранения турнира";
      setError(nextMessage);
    } finally {
      setSaving(false);
    }
  }

  async function handleAddParticipant() {
    if (!tournamentId) {
      return;
    }

    if (!newParticipantNick.trim()) {
      setError("Введите ник");
      return;
    }

    try {
      setParticipantSaving(true);
      setMessage(null);
      setError(null);

      if(!await confirmedAdmission({nickname:newParticipantNick.trim()},newParticipantNick.trim()))return;
      await loadParticipants(tournamentId);

      setNewParticipantNick("");
      setShowAddParticipantForm(false);
    } catch (err) {
      const nextMessage =
        err instanceof Error ? err.message : "Ошибка добавления участника";
      setError(nextMessage);
    } finally {
      setParticipantSaving(false);
    }
  }

  async function handleDeleteParticipant(registrationId: string) {
    if (!tournamentId) {
      return;
    }

    try {
      setDeletingRegistrationId(registrationId);
      setMessage(null);
      setError(null);

      await removeAdminTournamentParticipant(registrationId);
      await loadParticipants(tournamentId);

      setMessage("Участник удален из регистрации");
    } catch (err) {
      const nextMessage =
        err instanceof Error ? err.message : "Ошибка удаления участника";
      setError(nextMessage);
    } finally {
      setDeletingRegistrationId(null);
    }
  }

  async function handleConfirmNoShow() {
    if (!tournamentId || !noShowCandidate) {
      return;
    }
    const candidate = noShowCandidate;

    try {
      setRosterActionRegistrationId(candidate.registration_id);
      setMessage(null);
      setError(null);

      const result = await markTournamentPlayerNoShow(tournamentId, candidate.registration_id);
      setNoShowCandidate(null);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      await loadParticipants(tournamentId);
      setMessage(
        result.promotedCount > 0
          ? `${candidate.admin_nick} отмечен(а) как «Не пришёл». Освободившееся место занято из листа ожидания.`
          : `${candidate.admin_nick} отмечен(а) как «Не пришёл» и перенесён(а) в «Не пришли».`
      );
      if (result.warning) {
        setError(result.warning);
      }
    } catch (err) {
      setNoShowCandidate(null);
      setError(err instanceof Error ? err.message : "Не удалось отметить «Не пришёл»");
    } finally {
      setRosterActionRegistrationId(null);
    }
  }

  async function handleAdmitFromWaitlist(participant: AdminTournamentParticipant) {
    if (!tournamentId) {
      return;
    }

    try {
      setRosterActionRegistrationId(participant.registration_id);
      setMessage(null);
      setError(null);

      const result = await admitTournamentPlayerFromWaitlist(
        tournamentId,
        participant.registration_id
      );
      if (!result.ok) {
        setError(result.error);
        return;
      }
      await loadParticipants(tournamentId);
      setMessage(`${participant.admin_nick} допущен(а) в игру`);
      if (result.warning) {
        setError(result.warning);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось допустить игрока");
    } finally {
      setRosterActionRegistrationId(null);
    }
  }

  function renderDeleteButton(participant: AdminTournamentParticipant) {
    return (
      <button
        type="button"
        onClick={() => handleDeleteParticipant(participant.registration_id)}
        disabled={deletingRegistrationId === participant.registration_id}
        className={`${PARTICIPANT_ACTION_BUTTON_BASE} border border-red-500/30 bg-red-500/10 text-red-300 hover:border-red-500/50 hover:bg-red-500/20 hover:text-red-200 active:bg-red-500/30 focus-visible:ring-red-500/50`}
      >
        {deletingRegistrationId === participant.registration_id ? "Удаляем..." : "Удалить"}
      </button>
    );
  }

  // "Допустить в игру" -- same staff admission for a normal waitlist row and
  // a quarantined no-show alike (the server clears THIS registration's
  // no-show mark and the restriction; capacity / Late Registration checks
  // stay authoritative). Hidden once the tournament is completed.
  function renderAdmitButton(participant: AdminTournamentParticipant) {
    if (isCompleted) {
      return null;
    }
    return (
      <button
        type="button"
        onClick={() => handleAdmitFromWaitlist(participant)}
        disabled={rosterActionRegistrationId === participant.registration_id}
        className={`${PARTICIPANT_ACTION_BUTTON_BASE} bg-emerald-500 text-black hover:bg-emerald-400 active:bg-emerald-600 focus-visible:ring-emerald-400/60`}
      >
        {rosterActionRegistrationId === participant.registration_id
          ? "Допускаем..."
          : "Допустить в игру"}
      </button>
    );
  }

  const registeredParticipants = useMemo(
    () => participants.filter((p) => p.status === "registered" || p.status === "attended"),
    [participants]
  );

  // Normal waitlist = waitlist WITHOUT this tournament's no-show mark.
  const waitlistParticipants = useMemo(
    () => participants.filter((p) => p.status === "waitlist" && !isQuarantinedNoShow(p)),
    [participants]
  );

  const noShowParticipants = useMemo(
    () => participants.filter(isQuarantinedNoShow),
    [participants]
  );

  const isCompleted = tournamentStatus === "completed";

  const registeredPlayerIds = useMemo(
    () => new Set(participants.filter(p=>p.status==="registered"||p.status==="attended").map((p) => p.player_id)),
    [participants]
  );

  const registeredCount = useMemo(
    () => participants.filter((p) => p.status === "registered" || p.status === "attended").length,
    [participants]
  );

  const waitlistCount = waitlistParticipants.length;
  const noShowCount = noShowParticipants.length;
  const expectedPrizePlaces = useMemo(
    () => frozenPrizeCount ?? getExpectedPrizePlaces(participants.length),
    [participants.length,frozenPrizeCount]
  );
  const tournamentTypeBonusLines = useMemo(
    () => getTournamentTypeBonusLines(tournamentType, "v2", scoringRulesVersion),
    [tournamentType, scoringRulesVersion]
  );

  const filteredPlayers = useMemo(() => {
    const query = playerSearch.trim().toLowerCase();
    const unregistered = allPlayers.filter((p) => !registeredPlayerIds.has(p.id));
    const matched = query
      ? unregistered.filter((p) =>
          (p.display_name ?? "").toLowerCase().includes(query) ||
          (p.admin_display_name ?? "").toLowerCase().includes(query) ||
          (p.username ?? "").toLowerCase().includes(query)
        )
      : unregistered.slice(0, 50);
    return matched.sort((a, b) =>
      (a.admin_display_name ?? a.display_name ?? "").localeCompare(
        b.admin_display_name ?? b.display_name ?? "",
        "ru"
      )
    );
  }, [allPlayers, playerSearch, registeredPlayerIds]);

  async function handleSwitchToExisting() {
    setAddMode("existing");
    if (allPlayers.length === 0) {
      try {
        setPlayersLoading(true);
        const data = await fetchAdminJson<{ players: Player[] }>("/api/admin/nicknames/players");
        setAllPlayers(data.players);
      } catch {
        setError("Не удалось загрузить список игроков");
      } finally {
        setPlayersLoading(false);
      }
    }
  }

  async function handleAddExistingPlayer(playerId: string) {
    if (!tournamentId) return;
    setAddingExistingPlayerId(playerId);
    setMessage(null);
    setError(null);
    try {
      const selected=allPlayers.find(p=>p.id===playerId);
      if(!await confirmedAdmission({playerId},selected?.display_name??'Выбранный игрок')){
        try{const data=await fetchAdminJson<{players:Player[]}>("/api/admin/nicknames/players");setAllPlayers(data.players);}catch{}
        return;
      }
      await loadParticipants(tournamentId);
      setPlayerSearch("");
    } catch (err) {
      const nextMessage = err instanceof Error ? err.message : "Ошибка добавления участника";
      setError(nextMessage);
    } finally {
      setAddingExistingPlayerId(null);
    }
  }

  if (!accessChecked || loading) {
    return (
      <main className="min-h-screen bg-black px-4 py-6 text-white">
        <div className="mx-auto max-w-3xl">
          <p className="text-sm text-white/70">Загружаем настройки турнира...</p>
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
            <h1 className="text-xl font-semibold">Доступ запрещен</h1>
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

        <h1 className="text-2xl font-bold">Редактирование турнира</h1>
        <p className="mt-2 text-sm text-white/70">
          Обновление базовых настроек турнира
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
            className="mt-2 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 outline-none"
          />

          <label className="mt-4 block text-sm text-white/80">
            Описание турнира
          </label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={4}
            className="mt-2 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 outline-none"
          />

          <label className="mt-4 block text-sm text-white/80">
            Место проведения
          </label>
          <input
            type="text"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className="mt-2 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 outline-none"
          />

          <label className="mt-4 block text-sm text-white/80">Когда</label>
          <input
            type="datetime-local"
            value={startAt}
            onChange={(e) => setStartAt(e.target.value)}
            className="mt-2 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 outline-none"
          />
          {startAt ? (
            resolvedSeason ? (
              <p className="mt-1.5 text-xs text-white/50">
                Сезон: {resolvedSeason.title}
                {tournamentStatus === "completed" ? " (турнир завершён, сезон не изменится)" : ""}
              </p>
            ) : seasonError ? (
              <p className="mt-1.5 text-xs text-red-300">{seasonError}</p>
            ) : null
          ) : null}

          <label className="mt-4 block text-sm text-white/80">Кол-во мест</label>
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
              // Auto-fill only at the Final Month boundary -- entering it,
              // or leaving it back to a normal type -- exactly like the
              // create screen's template fill. Any other switch (one normal
              // type to another) keeps this screen's existing behavior of
              // never touching title/description, so a manually edited
              // normal tournament's text is never clobbered by an unrelated
              // type change.
              const enteringFinal = nextPreset === FINAL_MONTH_PRESET;
              const leavingFinal = preset === FINAL_MONTH_PRESET && !enteringFinal;
              if (enteringFinal || leavingFinal) {
                const template = TOURNAMENT_PRESET_TEMPLATES[nextPreset];
                setTitle(template.title);
                setDescription(template.description);
              }
              if (nextPreset === "phoenix" && preset !== "phoenix") setPlacementPointsMultiplier("1");
              if (nextPreset === "boost_rating" && preset !== "boost_rating") setPlacementPointsMultiplier(String(DEFAULT_BOOST_PLACEMENT_POINTS_MULTIPLIER));
              setPreset(nextPreset);
              if (nextPreset === "qualification_final") { setMaxPlayers("18"); setLateRegistrationEndsAt(""); }
            }}
            className="mt-2 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 outline-none"
          >
            {TOURNAMENT_TYPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>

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
                disabled={preset === "phoenix" && tournamentStatus === "completed"}
                onChange={(e) => setPlacementPointsMultiplier(e.target.value)}
                placeholder="Например, 2 или 1.5"
                className="mt-2 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 outline-none"
              />
              <p className="mt-1 text-xs text-white/50">
                Умножает только рейтинговые очки за занятое место. +2 за участие не умножаются.
                Фиксируется в структуре мест при закрытии поздней регистрации.
                {preset === "phoenix" && tournamentStatus === "completed" ? " Завершённый PHOENIX: изменение возможно только через отдельную историческую коррекцию." : ""}
              </p>
            </>
          ) : null}

          <div className="mt-4 rounded-lg border border-white/10 bg-black/20 p-3">
            <p className="text-xs text-white/50">Тип турнира</p>
            <p className="mt-1 text-sm font-semibold text-white">
              {isFinal ? FINAL_MONTH_LABEL : getTournamentTypeLabel(tournamentType)}
            </p>
            {tournamentTypeBonusLines.length > 0 ? (
              <p className="mt-1 text-xs text-white/60">
                {tournamentTypeBonusLines.join(" · ")}
              </p>
            ) : null}
          </div>

          <div className="mt-3 rounded-lg border border-white/10 bg-black/20 p-3">
            <p className="text-xs text-white/50">Ожидаемое количество призовых мест</p>
            <p className="mt-1 text-sm font-semibold text-white">{expectedPrizePlaces}</p>
            {expectedPrizePlaces > 0 ? (
              <p className="mt-1 text-xs text-white/60">
                Рейтинговая зона: места 1-{expectedPrizePlaces}
              </p>
            ) : null}
          </div>

          {player?.role === "admin" && tournamentStatus === "open" &&
          persistedTournamentStartAt && Date.parse(persistedTournamentStartAt) > Date.now() &&
          scoringRulesVersion === "current" && ["bounty", "boss_bounty", "progressive_knockout"].includes(tournamentType) ? (
            <ScoringRuleTransitionPanel
              tournamentId={tournamentId!}
              expectedStartAt={persistedTournamentStartAt}
              onComplete={() => setScoringRulesVersion("bounty_rebalance_v1")}
            />
          ) : null}

          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="mt-4 w-full rounded-lg bg-yellow-500 py-2.5 font-semibold text-black transition-colors hover:bg-yellow-400 active:bg-yellow-600 focus-visible:ring-2 focus-visible:ring-yellow-500/60 focus-visible:ring-offset-2 focus-visible:ring-offset-black disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-yellow-500"
          >
            {saving ? "Сохраняем..." : "Сохранить изменения"}
          </button>
        </div>

        <div className="mt-6 rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-white">
              Участники
            </h2>
            {tournamentStatus === "completed" ? null : (
              <button
                type="button"
                onClick={() => { if(!showAddParticipantForm)void handleSwitchToExisting();setShowAddParticipantForm((prev) => !prev); }}
                className="rounded-lg border border-white/15 px-3 py-2 text-sm text-white/80 transition-colors hover:bg-white/10 hover:text-white active:bg-white/15 focus-visible:ring-2 focus-visible:ring-white/30 focus-visible:ring-offset-2 focus-visible:ring-offset-black disabled:opacity-50 disabled:cursor-not-allowed"
              >
                + Добавить
              </button>
            )}
          </div>

          {lateRegistrationClosed ? (
            <p className="mt-3 text-xs text-white/50">
              Поздняя регистрация закрыта. Ручное добавление доступно с отдельным подтверждением, без пересчёта зафиксированных очков.
            </p>
          ) : null}

          {isFinal ? (
            <p className="mt-3 text-xs text-white/50">{FINAL_PARTICIPANTS_ADMIN_NOTE}</p>
          ) : null}

          {showAddParticipantForm && tournamentStatus !== "completed" ? (
            <div className="mt-4 rounded-lg border border-white/10 bg-black/20 p-3">
              <label className="mb-3 flex gap-2 text-sm text-white/80"><input type="checkbox" checked={physicalArrival} onChange={e=>setPhysicalArrival(e.target.checked)}/>Игрок физически пришёл и получил первый стек — добавить и отметить «Пришёл»</label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setAddMode("new")}
                  className={`rounded-lg border px-3 py-2 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-white/30 focus-visible:ring-offset-2 focus-visible:ring-offset-black ${addMode === "new" ? "border-white/20 bg-white/10 text-white" : "border-white/15 text-white/70 hover:bg-white/10 hover:text-white active:bg-white/15"}`}
                >
                  Создать нового
                </button>
                <button
                  type="button"
                  onClick={handleSwitchToExisting}
                  className={`rounded-lg border px-3 py-2 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-white/30 focus-visible:ring-offset-2 focus-visible:ring-offset-black ${addMode === "existing" ? "border-white/20 bg-white/10 text-white" : "border-white/15 text-white/70 hover:bg-white/10 hover:text-white active:bg-white/15"}`}
                >
                  Добавить существующего
                </button>
              </div>

              {addMode === "new" ? (
                <>
                  <label className="mt-3 block text-sm text-white/80">Ник</label>
                  <input
                    type="text"
                    value={newParticipantNick}
                    onChange={(e) => setNewParticipantNick(e.target.value)}
                    className="mt-2 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 outline-none"
                    placeholder="Введите ник"
                  />
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={handleAddParticipant}
                      disabled={participantSaving}
                      className="rounded-lg bg-yellow-500 px-3 py-2 text-sm font-semibold text-black transition-colors hover:bg-yellow-400 active:bg-yellow-600 focus-visible:ring-2 focus-visible:ring-yellow-500/60 focus-visible:ring-offset-2 focus-visible:ring-offset-black disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-yellow-500"
                    >
                      {participantSaving ? "Добавляем..." : "Создать"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAddParticipantForm(false);
                        setNewParticipantNick("");
                        setAddMode("new");
                      }}
                      disabled={participantSaving}
                      className="rounded-lg border border-white/15 px-3 py-2 text-sm text-white/80 transition-colors hover:bg-white/10 hover:text-white active:bg-white/15 focus-visible:ring-2 focus-visible:ring-white/30 focus-visible:ring-offset-2 focus-visible:ring-offset-black disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Отмена
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <input
                    type="text"
                    value={playerSearch}
                    onChange={(e) => setPlayerSearch(e.target.value)}
                    className="mt-3 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 outline-none"
                    placeholder="Поиск по нику или админскому нику"
                  />
                  {playersLoading ? (
                    <p className="mt-3 text-sm text-white/60">Загружаем игроков...</p>
                  ) : (
                    <div className="mt-3 max-h-72 overflow-y-auto rounded-lg border border-white/10 divide-y divide-white/10 bg-black/20">
                      {filteredPlayers.length === 0 ? (
                        <div className="px-3 py-4 text-sm text-white/60">Ничего не найдено</div>
                      ) : (
                        filteredPlayers.map((p) => {
                          const avatarUrl = getPlayerAvatarUrl(p);
                          const avatarFallback = getPlayerAvatarFallback(p);
                          return (
                            <div
                              key={p.id}
                              className="flex items-center justify-between gap-3 px-3 py-2"
                            >
                              <div className="flex min-w-0 items-center gap-2">
                                {avatarUrl ? (
                                  <img
                                    src={avatarUrl}
                                    alt={p.admin_display_name ?? p.display_name}
                                    className="h-8 w-8 flex-shrink-0 rounded-full border border-white/10 object-cover"
                                  />
                                ) : (
                                  <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.06] text-xs font-semibold text-white/80">
                                    {avatarFallback}
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-medium text-white">
                                    {p.admin_display_name ?? p.display_name}
                                  </p>
                                  {p.username ? (
                                    <p className="truncate text-xs text-white/50">@{p.username}</p>
                                  ) : null}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleAddExistingPlayer(p.id)}
                                disabled={addingExistingPlayerId === p.id}
                                className="flex-shrink-0 rounded-lg bg-yellow-500 px-3 py-1.5 text-xs font-semibold text-black transition-colors hover:bg-yellow-400 active:bg-yellow-600 focus-visible:ring-2 focus-visible:ring-yellow-500/60 focus-visible:ring-offset-2 focus-visible:ring-offset-black disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-yellow-500"
                              >
                                {addingExistingPlayerId === p.id ? "Добавляем..." : "Добавить"}
                              </button>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddParticipantForm(false);
                      setPlayerSearch("");
                      setAddMode("new");
                    }}
                    className="mt-3 rounded-lg border border-white/15 px-3 py-2 text-sm text-white/80 transition-colors hover:bg-white/10 hover:text-white active:bg-white/15 focus-visible:ring-2 focus-visible:ring-white/30 focus-visible:ring-offset-2 focus-visible:ring-offset-black"
                  >
                    Отмена
                  </button>
                </>
              )}
            </div>
          ) : null}

          <section className="mt-4" aria-label="Основная регистрация">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-white/60">
              Основная регистрация{" "}
              <span data-testid="registered-count" className="text-white">
                {registeredCount} / {maxPlayers}
              </span>
            </h3>
            <div
              data-testid="registered-section"
              className="mt-2 divide-y divide-white/10 rounded-lg border border-white/10 bg-black/20"
            >
              {registeredParticipants.length === 0 ? (
                <div className="px-3 py-4 text-sm text-white/60">Участников пока нет</div>
              ) : (
                registeredParticipants.map((participant) => (
                  <ParticipantCard
                    key={participant.registration_id}
                    participant={participant}
                    testId={`registered-row-${participant.registration_id}`}
                  >
                    {/* "Не пришёл" is a behavioral action, unavailable for
                        an invite-only Final Month (v1) and for a completed
                        tournament; the server re-checks every rule. */}
                    {participant.status === "registered" && !savedIsFinal && !isCompleted ? (
                      <button
                        type="button"
                        onClick={() => setNoShowCandidate(participant)}
                        disabled={rosterActionRegistrationId === participant.registration_id}
                        className={`${PARTICIPANT_ACTION_BUTTON_BASE} border border-amber-400/30 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20 active:bg-amber-500/30 focus-visible:ring-amber-400/50`}
                      >
                        Не пришёл
                      </button>
                    ) : null}
                    {renderDeleteButton(participant)}
                  </ParticipantCard>
                ))
              )}
            </div>
          </section>

          <section className="mt-5" aria-label="Лист ожидания">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-white/60">
              Лист ожидания{" "}
              <span data-testid="waitlist-count" className="text-white">
                {waitlistCount}
              </span>
            </h3>
            <div
              data-testid="waitlist-section"
              className="mt-2 divide-y divide-white/10 rounded-lg border border-white/10 bg-black/20"
            >
              {waitlistParticipants.length === 0 ? (
                <div className="px-3 py-4 text-sm text-white/60">Лист ожидания пуст</div>
              ) : (
                waitlistParticipants.map((participant) => (
                  <ParticipantCard
                    key={participant.registration_id}
                    participant={participant}
                    testId={`waitlist-row-${participant.registration_id}`}
                  >
                    {renderAdmitButton(participant)}
                    {renderDeleteButton(participant)}
                  </ParticipantCard>
                ))
              )}
            </div>
          </section>

          {/* Quarantined no-shows: waitlist rows carrying THIS tournament's
              "Не пришёл" mark. Not a normal waitlist -- never auto-promoted,
              not in the operational Google Sheet, not on the public roster.
              Only "Допустить в игру" (player physically here) brings one
              back; "Удалить" stays a penalty-free correction that keeps the
              no-show history. */}
          <section className="mt-5" aria-label="Не пришли">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-white/60">
              Не пришли{" "}
              <span data-testid="no-show-count" className="text-white">
                {noShowCount}
              </span>
            </h3>
            <div
              data-testid="no-show-section"
              className="mt-2 divide-y divide-white/10 rounded-lg border border-white/10 bg-black/20"
            >
              {noShowParticipants.length === 0 ? (
                <div className="px-3 py-4 text-sm text-white/60">Неявок нет</div>
              ) : (
                noShowParticipants.map((participant) => (
                  <ParticipantCard
                    key={participant.registration_id}
                    participant={participant}
                    testId={`no-show-row-${participant.registration_id}`}
                  >
                    {renderAdmitButton(participant)}
                    {renderDeleteButton(participant)}
                  </ParticipantCard>
                ))
              )}
            </div>
          </section>
        </div>
      </div>

      {noShowCandidate ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4"
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="no-show-dialog-title"
            className="w-full max-w-sm rounded-xl border border-white/10 bg-neutral-900 p-4"
          >
            <h2 id="no-show-dialog-title" className="text-base font-semibold text-white">
              Отметить {noShowCandidate.admin_nick} как «Не пришёл»?
            </h2>
            <p className="mt-3 text-sm text-white/70">
              Игрок будет перенесён в раздел «Не пришли» и не займёт место автоматически, а
              самостоятельная запись на следующие турниры будет доступна только через лист
              ожидания до личного визита.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNoShowCandidate(null)}
                disabled={rosterActionRegistrationId !== null}
                className="rounded-lg border border-white/15 px-3 py-2 text-sm text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-white/30 disabled:opacity-50"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={handleConfirmNoShow}
                disabled={rosterActionRegistrationId !== null}
                className="rounded-lg bg-amber-500 px-3 py-2 text-sm font-semibold text-black transition-colors hover:bg-amber-400 focus-visible:ring-2 focus-visible:ring-amber-400/60 disabled:opacity-50"
              >
                {rosterActionRegistrationId !== null ? "Сохраняем..." : "Не пришёл"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
