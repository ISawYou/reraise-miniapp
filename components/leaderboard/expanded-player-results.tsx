"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type PlayerPerformance = {
  summary: {
    tournament_count: number;
    wins: number;
    best_place: number | null;
  };
  results: Array<{
    tournament_id: string;
    tournament_title: string;
    tournament_start_at: string;
    place: number;
    participant_count: number;
    rating_points: number;
  }>;
};

function formatDate(value: string) {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Europe/Moscow",
  }).format(new Date(value));
}

export function ExpandedPlayerResults({ playerId, seasonId }: { playerId: string; seasonId?: string }) {
  const [data, setData] = useState<PlayerPerformance | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ limit: "7" });
    if (seasonId) query.set("seasonId", seasonId);
    fetch(`/api/players/${encodeURIComponent(playerId)}/performance?${query}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Не удалось загрузить результаты");
        return (await response.json()) as PlayerPerformance;
      })
      .then((value) => setData(value))
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [playerId, seasonId, retry]);

  return (
    <div id={`leaderboard-player-details-${playerId}`} className="border-t border-white/[0.07] bg-black/20 px-3.5 py-3.5 sm:px-4" data-testid={`leaderboard-player-details-${playerId}`}>
      {loading ? <p className="text-xs text-white/45">Загружаем результаты…</p> : null}
      {!loading && failed ? (
        <div className="flex items-center justify-between gap-3 text-xs text-white/55">
          <span>Не удалось загрузить результаты.</span>
          <button type="button" className="min-h-9 rounded-lg px-2 text-[#f0d38a]" onClick={() => { setData(null); setLoading(true); setFailed(false); setRetry((value) => value + 1); }}>Повторить</button>
        </div>
      ) : null}
      {!loading && !failed && data ? (
        <>
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-white/[0.06] bg-white/[0.025] px-2 py-2.5 text-center">
            <Summary label="Турниры" value={data.summary.tournament_count} />
            <Summary label="Победы" value={data.summary.wins} />
            <Summary label="Лучшее место" value={data.summary.best_place ?? "—"} />
          </div>
          <p className="mb-2 mt-3 text-[10px] font-semibold uppercase tracking-wide text-white/35">
            {seasonId ? "Последние турниры сезона" : "Последние турниры за всё время"}
          </p>
          {data.results.length === 0 ? (
            <p className="rounded-xl bg-white/[0.025] px-3 py-3 text-xs text-white/45">Нет завершённых турниров за этот период</p>
          ) : (
            <div className="space-y-1.5">
              {data.results.map((result) => (
                <div key={result.tournament_id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-xl bg-white/[0.025] px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="break-words text-xs font-medium text-white/85">{result.tournament_title}</p>
                    <p className="mt-0.5 text-[10px] text-white/40">{formatDate(result.tournament_start_at)}</p>
                  </div>
                  <div className="text-right text-[10px] tabular-nums text-white/60">
                    <p>Место: <span className="font-semibold text-white/85">{result.place}</span></p>
                    <p className="mt-0.5">Участники: {result.participant_count > 0 ? result.participant_count : "—"}</p>
                    <p className="mt-0.5 text-[#f0d38a]">Очки: {result.rating_points}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
          <Link href={`/players/${encodeURIComponent(playerId)}`} className="mt-3 inline-flex min-h-11 items-center rounded-xl border border-[#d5b867]/20 bg-[#d5b867]/[0.06] px-3 text-xs font-semibold text-[#f0d38a]">
            Открыть профиль игрока
          </Link>
        </>
      ) : null}
    </div>
  );
}

function Summary({ label, value }: { label: string; value: string | number }) {
  return <div className="min-w-0"><p className="truncate text-[10px] text-white/40">{label}</p><p className="mt-1 text-sm font-semibold tabular-nums text-white">{value}</p></div>;
}
