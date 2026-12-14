"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { BackButton } from "@/components/ui/back-button";
import { TrophyMedal } from "@/components/trophies/trophy-medal";
import { formatVictoryCount, type TournamentTrophy } from "@/features/tournament-trophies";

type CollectionResponse = {
  player: { id: string; display_name: string };
  totalVictories: number;
  trophies: TournamentTrophy[];
};

export default function TournamentTrophyCollectionPage() {
  const { id } = useParams<{ id: string }>();
  const [collection, setCollection] = useState<CollectionResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/players/${id}/trophies`, { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Не удалось загрузить коллекцию");
        return data as CollectionResponse;
      })
      .then((data) => { if (!cancelled) setCollection(data); })
      .catch((cause) => { if (!cancelled) setError(cause instanceof Error ? cause.message : "Ошибка загрузки"); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [id]);

  return (
    <main className="min-h-screen bg-[radial-gradient(ellipse_at_top,#14291f_0,#070a08_44%,#030403_100%)] px-4 py-6 pb-28 text-white">
      <div className="mx-auto max-w-md">
        <BackButton href={`/players/${id}`} />
        <header className="mt-5 border-b border-[#c6a551]/20 pb-5">
          <p className="text-[11px] font-semibold uppercase tracking-[.2em] text-[#c6a551]">Коллекция игрока</p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight">Трофеи турниров</h1>
          <p className="mt-1 text-sm text-white/55">{collection?.player.display_name ?? "Загрузка профиля"}</p>
          <p className="mt-4 text-sm text-white/70"><span className="font-semibold tabular-nums text-[#e1c477]">{collection ? formatVictoryCount(collection.totalVictories) : "—"}</span> · 14 форматов</p>
        </header>

        {loading ? <p className="mt-5 text-sm text-white/55">Загружаем коллекцию…</p> : null}
        {error ? <p role="alert" className="mt-5 rounded-xl border border-red-300/20 bg-red-400/5 p-3 text-sm text-red-200">{error}</p> : null}
        {collection ? (
          <section aria-label="Медали по форматам" className="mt-5 grid grid-cols-2 gap-3">
            {collection.trophies.map((trophy) => (
              <Link
                key={trophy.type}
                href={`/players/${id}/trophies/${trophy.slug}`}
                className={`min-w-0 rounded-2xl border p-3 text-center transition-colors ${trophy.earned ? "border-[#c6a551]/25 bg-[#142019]/75 hover:border-[#c6a551]/50" : "border-white/[.07] bg-white/[.025] hover:border-white/15"}`}
                data-testid={`trophy-${trophy.slug}`}
              >
                <TrophyMedal image={trophy.image} name={trophy.name} earned={trophy.earned} />
                <h2 className="mt-1 min-h-10 break-words text-[13px] font-semibold leading-snug text-white/90">{trophy.name}</h2>
                <p className="mt-1 text-xs tabular-nums text-white/55">{formatVictoryCount(trophy.count)}</p>
              </Link>
            ))}
          </section>
        ) : null}
        <p className="mt-6 text-center text-xs leading-relaxed text-white/35">Медали отражают первое место в завершённых турнирах. Достижения находятся отдельно.</p>
      </div>
    </main>
  );
}
