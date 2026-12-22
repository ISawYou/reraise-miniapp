import { WrappedStories } from "@/components/wrapped/wrapped-stories";
import { isWrappedOwnerPreviewAvailable, isWrappedPubliclyAvailable } from "@/lib/wrapped-campaign";
import Link from "next/link";

export const dynamic = "force-dynamic";

const demoPlayers = [
  { player: { id: "demo-ace", displayName: "Александр", username: "ace_reraise", avatarUrl: null }, hasHistory: true, tournaments: 42, wins: 9, topThree: 16, winRate: 21, ratingPoints: 1468, firstTournament: "12 января", favoriteFormat: { name: "Классика", count: 15 }, strongestFormat: { name: "Бомб-пот", wins: 4, played: 8, rate: 50 }, formatsPlayed: 7, formatsWon: 4, mostActiveMonth: { name: "июле", count: 7 }, formatWins: [{ format: "Классика", count: 5 }, { format: "Бомб-пот", count: 4 }], achievements: [{ code: "headhunter", name: "Headhunter", completedAt: "2026-03-20T12:00:00Z" }, { code: "first_win", name: "Первая победа", completedAt: "2026-08-14T12:00:00Z" }], comparisons: [{ key: "wins", title: "По победам", detail: "перцентиль 82% среди игроков с 5+ турнирами (группа: 40; равные делят место)" }, { key: "formatsWon", title: "По форматам", detail: "выиграл 4 разных формата" }], bestResults: [{ title: "Бомб-пот · Субботний турнир", date: "17 августа", place: 1 }, { title: "Классика · Клубный вечер", date: "9 июня", place: 1 }] },
  { player: { id: "demo-new", displayName: "Мария", username: "masha_cards", avatarUrl: null }, hasHistory: true, tournaments: 1, wins: 0, topThree: 1, winRate: 0, ratingPoints: 12, firstTournament: "8 декабря", favoriteFormat: { name: "Фриролл", count: 1 }, strongestFormat: null, formatsPlayed: 1, formatsWon: 0, mostActiveMonth: { name: "декабре", count: 1 }, formatWins: [], achievements: [], comparisons: [], bestResults: [{ title: "Вечерний фриролл", date: "8 декабря", place: 3 }] },
  { player: { id: "demo-empty", displayName: "Денис", username: "denis_deal", avatarUrl: null }, hasHistory: false, tournaments: 0, wins: 0, topThree: 0, winRate: null, ratingPoints: 0, firstTournament: null, favoriteFormat: null, strongestFormat: null, formatsPlayed: 0, formatsWon: 0, mostActiveMonth: null, formatWins: [], achievements: [], comparisons: [], bestResults: [] },
];

export default async function Wrapped2026Page({ searchParams }: { searchParams: Promise<{ preview?: string; profile?: string; slide?: string }> }) {
  const { preview, profile, slide } = await searchParams;
  if (preview === "owner" && isWrappedOwnerPreviewAvailable()) {
    const active = demoPlayers.find((item) => item.player.id === profile) ?? demoPlayers[0];
    return <WrappedStories initialPreview={active as never} previewProfiles={demoPlayers as never[]} initialFinal={slide === "final"} />;
  }
  if (!isWrappedPubliclyAvailable()) return <WrappedUnavailable />;
  return <WrappedStories />;
}

function WrappedUnavailable() {
  return <main className="min-h-screen bg-[#071410] px-7 pt-24 text-[#f3eddd]"><p className="text-[11px] uppercase tracking-[.34em] text-[#c8a960]">РЕРЕЙЗ · 2026</p><h1 className="mt-8 max-w-sm font-serif text-5xl leading-[1.05]">Твоя история скоро начнётся</h1><p className="mt-5 max-w-xs text-sm leading-6 text-white/60">Итоги откроются 23 декабря. Возвращайся за своей историей.</p><Link className="mt-10 inline-flex rounded-full border border-white/15 px-5 py-3 text-sm" href="/">На главную</Link></main>;
}
