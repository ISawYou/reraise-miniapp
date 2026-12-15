"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { BackButton } from "@/components/ui/back-button";
import { TrophyMedal } from "@/components/trophies/trophy-medal";
import { formatVictoryCount, type TournamentTrophy } from "@/features/tournament-trophies";

type CollectionResponse = {
  player: { id: string; display_name: string };
  trophies: TournamentTrophy[];
  stats: {
    playerVictories: number;
    playerRank: number | null;
    holderCount: number;
    leaders: Array<{ player_id: string; display_name: string; count: number }>;
  };
};

function formatMoscowDate(isoDate: string): string {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Moscow",
  }).format(new Date(isoDate));
}

export default function TournamentTrophyHistoryPage() {
  const { id, format } = useParams<{ id: string; format: string }>();
  const [collection, setCollection] = useState<CollectionResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/players/${id}/trophies?format=${encodeURIComponent(format)}`, { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Не удалось загрузить историю");
        return data as CollectionResponse;
      })
      .then((data) => { if (!cancelled) setCollection(data); })
      .catch((cause) => { if (!cancelled) setError(cause instanceof Error ? cause.message : "Ошибка загрузки"); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [format, id]);

  const trophy = collection?.trophies.find((item) => item.slug === format);
  const stats = collection?.stats;

  return (
    <main className="min-h-screen bg-[radial-gradient(ellipse_at_top,#14291f_0,#070a08_44%,#030403_100%)] px-4 py-6 pb-28 text-white">
      <div className="mx-auto max-w-md">
        <BackButton href={`/players/${id}/trophies`} />
        {loading ? <p className="mt-6 text-sm text-white/55">Загружаем историю…</p> : null}
        {error ? <p role="alert" className="mt-6 rounded-xl border border-red-300/20 bg-red-400/5 p-3 text-sm text-red-200">{error}</p> : null}
        {trophy ? (
          <>
            <header className="mt-5 rounded-3xl border border-[#c6a551]/20 bg-[linear-gradient(145deg,#17231d,#0a0e0b)] p-5 text-center">
              <p className="text-[11px] font-semibold uppercase tracking-[.2em] text-[#c6a551]">{collection?.player.display_name}</p>
              <TrophyMedal image={trophy.image} name={trophy.name} earned={trophy.earned} size="detail" />
              <h1 className="mt-2 text-xl font-bold">{trophy.name}</h1>
              <p className="mt-1 text-sm text-white/60">{formatVictoryCount(trophy.count)}</p>
            </header>
            <section className="mt-6" aria-label={`Победы в формате ${trophy.name}`}>
              {stats ? (
                <section aria-label="Статистика формата" className="mb-6 rounded-2xl border border-[#c6a551]/20 bg-[#101813]/80 p-4">
                  <h2 className="text-sm font-semibold text-white/85">Статистика формата</h2>
                  <dl className="mt-3 grid grid-cols-3 gap-3 text-center">
                    <div className="min-w-0">
                      <dt className="text-[10px] leading-snug text-white/45">Победы игрока</dt>
                      <dd className="mt-1 text-lg font-semibold tabular-nums text-[#e1c477]">{stats.playerVictories}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-[10px] leading-snug text-white/45">Место в клубе</dt>
                      <dd className="mt-1 text-lg font-semibold tabular-nums text-white/85">
                        {stats.playerRank === null ? "—" : `#${stats.playerRank}`}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-[10px] leading-snug text-white/45">Владельцы медали</dt>
                      <dd className="mt-1 text-lg font-semibold tabular-nums text-white/85">{stats.holderCount}</dd>
                    </div>
                  </dl>
                  {stats.playerRank === null ? (
                    <p className="mt-3 text-center text-xs text-white/45">Место появится после первой победы в этом формате.</p>
                  ) : null}
                  <div className="mt-4 border-t border-white/[.08] pt-3">
                    <h3 className="text-[11px] font-semibold uppercase tracking-[.12em] text-white/45">Лидеры формата</h3>
                    {stats.leaders.length ? (
                      <ol className="mt-2 space-y-1">
                        {stats.leaders.map((leader) => (
                          <li key={leader.player_id}>
                            <Link
                              href={`/players/${leader.player_id}`}
                              className="flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm text-white/80 hover:bg-white/[.04]"
                            >
                              <span className="w-5 shrink-0 text-xs tabular-nums text-[#c6a551]">
                                {stats.leaders.findIndex((item) => item.count === leader.count) + 1}
                              </span>
                              <span className="min-w-0 flex-1 truncate">{leader.display_name}</span>
                              <span className="shrink-0 text-xs tabular-nums text-white/50">{formatVictoryCount(leader.count)}</span>
                              <span aria-hidden="true" className="text-white/30">→</span>
                            </Link>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <p className="mt-2 text-xs text-white/45">В этом формате пока нет побед.</p>
                    )}
                  </div>
                </section>
              ) : null}
              <h2 className="mb-3 text-sm font-semibold uppercase tracking-[.14em] text-white/50">История побед</h2>
              {trophy.victories.length === 0 ? (
                <p className="rounded-2xl border border-white/[.08] bg-white/[.025] p-4 text-sm text-white/55">Пока нет побед в этом формате.</p>
              ) : (
                <ol className="space-y-2">
                  {trophy.victories.map((victory) => (
                    <li key={victory.tournamentId}>
                      <Link href={`/tournaments/${victory.tournamentId}`} className="flex min-h-16 items-center gap-3 rounded-2xl border border-white/10 bg-white/[.035] p-3 hover:border-[#c6a551]/35">
                        <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#c6a551]/25 text-sm text-[#e1c477]">1</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-white/90">{victory.title}</span>
                          <time className="mt-1 block text-xs text-white/45" dateTime={victory.startAt}>{formatMoscowDate(victory.startAt)}</time>
                        </span>
                        <span aria-hidden="true" className="shrink-0 text-white/35">→</span>
                      </Link>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </>
        ) : !loading && !error ? <p role="alert" className="mt-6 text-sm text-white/55">Формат не найден.</p> : null}
      </div>
    </main>
  );
}
