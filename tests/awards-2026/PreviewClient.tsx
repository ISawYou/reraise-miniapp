"use client";

import { useLayoutEffect, useSyncExternalStore } from "react";
import Image from "next/image";
import { Awards2026Manager } from "@/components/admin/awards-2026-manager";
import { PlayerAwards2026 } from "@/components/awards/player-awards-2026";
import { AchievementVisual } from "@/components/achievements/achievement-visual";
import { ACHIEVEMENT_VISUAL_KEY } from "@/config/achievements";
import { getDefaultAchievementVisual } from "@/config/achievement-visuals";

const profileAwards = [
  {
    id: "synthetic-award-champion",
    awardKey: "awards_2026_champion",
    title: "Чемпион года 2026",
    nomination: "Синтетическая номинация чемпиона",
    description: "Синтетический preview: за выдающийся сезон и победы в финалах.",
    imageUrl: "/awards/2026/champion.webp",
    location: null,
    grantedAt: "2026-12-30T12:00:00.000Z",
    celebrationPending: true,
  },
  {
    id: "synthetic-award-laureate",
    awardKey: "awards_2026_laureate",
    title: "Лауреат РЕРЕЙЗ AWARDS 2026",
    nomination: "Синтетическая номинация лауреата",
    description: "Синтетический preview: одна медаль с двумя персональными номинациями.",
    imageUrl: "/awards/2026/laureate.webp",
    location: null,
    grantedAt: "2026-12-30T12:00:00.000Z",
    celebrationPending: true,
  },
  {
    id: "synthetic-award-ambassador",
    awardKey: "awards_2026_ambassador",
    title: "РЕРЕЙЗ без границ 2026",
    nomination: "Синтетическая номинация представителя клуба",
    description: "Синтетический preview: одна медаль за представление клуба в нескольких городах.",
    imageUrl: "/awards/2026/ambassador.webp",
    location: "Синтетические города",
    grantedAt: "2026-12-30T12:00:00.000Z",
    celebrationPending: true,
  },
];

const adminItems = [
  ...profileAwards.map((award, index) => ({
    recipientKey: `synthetic:recipient:${index}`,
    recipientName: ["Synthetic Champion", "Synthetic Laureate", "Synthetic Ambassador"][index],
    awardKey: award.awardKey,
    title: award.title,
    nomination: award.nomination,
    description: award.description,
    imageUrl: award.imageUrl,
    location: award.location,
    status: index === 0 ? "granted" : "prepared",
    resolution: "exact",
    candidates: [{ id: `synthetic-player-${index}`, displayName: `Synthetic Player ${index + 1}` }],
    grantedAt: "2026-12-30T12:00:00.000Z",
    grantedByName: "Synthetic Super Admin",
  })),
  {
    recipientKey: "synthetic:recipient:unresolved",
    recipientName: "Unmatched Synthetic Candidate",
    awardKey: "awards_2026_team",
    title: "За вклад в развитие РЕРЕЙЗ",
    nomination: "Synthetic award preview",
    description: "Синтетический preview: exact-match protection.",
    imageUrl: "/awards/2026/team.webp",
    location: null,
    status: "unresolved",
    resolution: "ambiguous",
    candidates: [
      { id: "synthetic-candidate-a", displayName: "Synthetic Candidate A" },
      { id: "synthetic-candidate-b", displayName: "Synthetic Candidate B" },
    ],
    grantedAt: null,
    grantedByName: null,
  },
];

const visuals = {
  [ACHIEVEMENT_VISUAL_KEY.AWARDS_2026_CHAMPION]: getDefaultAchievementVisual(ACHIEVEMENT_VISUAL_KEY.AWARDS_2026_CHAMPION),
  [ACHIEVEMENT_VISUAL_KEY.AWARDS_2026_LAUREATE]: getDefaultAchievementVisual(ACHIEVEMENT_VISUAL_KEY.AWARDS_2026_LAUREATE),
  [ACHIEVEMENT_VISUAL_KEY.AWARDS_2026_AMBASSADOR]: getDefaultAchievementVisual(ACHIEVEMENT_VISUAL_KEY.AWARDS_2026_AMBASSADOR),
  [ACHIEVEMENT_VISUAL_KEY.AWARDS_2026_TEAM]: getDefaultAchievementVisual(ACHIEVEMENT_VISUAL_KEY.AWARDS_2026_TEAM),
};
const showcaseKeys = [
  ACHIEVEMENT_VISUAL_KEY.AWARDS_2026_CHAMPION,
  ACHIEVEMENT_VISUAL_KEY.AWARDS_2026_LAUREATE,
  ACHIEVEMENT_VISUAL_KEY.AWARDS_2026_AMBASSADOR,
  ACHIEVEMENT_VISUAL_KEY.AWARDS_2026_TEAM,
];
const artworkPreview = [
  { title: "Чемпион года 2026", url: "/awards/2026/champion.webp" },
  { title: "Лауреат РЕРЕЙЗ AWARDS 2026", url: "/awards/2026/laureate.webp" },
  { title: "РЕРЕЙЗ без границ 2026", url: "/awards/2026/ambassador.webp" },
  { title: "За вклад в развитие РЕРЕЙЗ", url: "/awards/2026/team.webp" },
];
const subscribeToPreview = () => () => undefined;
const readPreviewView = () => new URL(window.location.href).searchParams.get("view") ?? "profile";
const serverPreviewView = () => "profile";

function PreviewFetchBridge() {
  useLayoutEffect(() => {
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const path = typeof input === "string" ? input : input instanceof URL ? input.pathname : new URL(input.url).pathname;
      if (path === "/api/auth/me") {
        return Response.json({ player: { id: "synthetic-super-admin", display_name: "Synthetic Super Admin", role: "admin" } });
      }
      if (path === "/api/admin/awards/2026") {
        const body = typeof init?.body === "string" ? JSON.parse(init.body) as { action?: string } : {};
        if (body.action === "preview") {
          return Response.json({ preview: [{
            recipientKey: "awards_2026:team:synthetic-import",
            recipientName: "Synthetic Import Candidate",
            awardYear: 2026,
            awardKey: "awards_2026_team",
            title: "За вклад в развитие РЕРЕЙЗ",
            nomination: "Синтетическая номинация",
            description: "Синтетический текст для визуальной проверки импорта.",
            imageUrl: "/awards/2026/team.webp",
            location: null,
            resolution: "not_found",
            candidates: [],
          }] });
        }
        if (body.action === "import") return Response.json({ ok: true, importedCount: 1, alreadyPreparedCount: 0, unresolvedCount: 1 });
        return Response.json({ awards: adminItems });
      }
      if (path === "/api/players/synthetic-profile/awards/2026" && init?.method === "POST") {
        return Response.json({ ok: true, acknowledged: profileAwards.length });
      }
      if (path === "/api/players/synthetic-profile/awards/2026") {
        const celebration = new URL(window.location.href).searchParams.get("view") === "celebration";
        return Response.json({ awards: profileAwards.map((award) => ({ ...award, celebrationPending: celebration && award.celebrationPending })) });
      }
      return originalFetch(input, init);
    };
    return () => { window.fetch = originalFetch; };
  }, []);
  return null;
}

export function Awards2026PreviewClient() {
  const view = useSyncExternalStore(
    subscribeToPreview,
    readPreviewView,
    serverPreviewView,
  );
  return (
    <main className="min-h-screen bg-[#07100b] p-3 pb-[calc(env(safe-area-inset-bottom)+128px)] text-white sm:p-6" data-testid="awards-preview">
      <PreviewFetchBridge />
      <p className="mx-auto mb-4 max-w-5xl rounded-full border border-amber-300/30 bg-amber-950/25 px-4 py-2 text-center text-xs text-amber-100">Синтетический визуальный preview · production данные и награды не используются</p>
      {view === "admin" ? <div className="mx-auto max-w-5xl"><Awards2026Manager /></div> : view === "artwork" ? <section aria-label="Коллекция медалей" className="mx-auto max-w-4xl rounded-3xl border border-[#d6b85f]/25 bg-[#111a14] p-5"><h1 className="text-2xl font-semibold text-[#f0d889]">Коллекция РЕРЕЙЗ AWARDS 2026</h1><p className="mt-1 text-sm text-white/55">Синтетический preview · оригинальные прозрачные WebP</p><div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">{artworkPreview.map((item) => <article key={item.url} className="min-w-0 rounded-2xl border border-white/10 bg-black/20 p-3 text-center"><Image src={item.url} alt={item.title} width={120} height={120} unoptimized className="mx-auto h-28 w-28 object-contain" /><h2 className="mt-2 min-h-10 text-xs font-medium text-[#ead18b]">{item.title}</h2><div className="mt-3 flex items-center justify-center gap-3 rounded-xl border border-white/10 bg-[#07100b] p-2"><Image src={item.url} alt="" width={48} height={48} unoptimized className="h-12 w-12 object-contain" /><Image src={item.url} alt="" width={36} height={36} unoptimized className="h-9 w-9 object-contain" /></div><p className="mt-1 text-[10px] text-white/40">48 px · 36 px</p></article>)}</div></section> : <div className="mx-auto max-w-3xl">
        <header className="mb-4 rounded-3xl border border-white/10 bg-white/[.04] p-4"><p className="text-xs uppercase tracking-[.2em] text-[#d9c170]">Профиль игрока</p><h1 className="mt-1 text-2xl font-semibold">Synthetic Awards Preview</h1></header>
        <section aria-label="Витрина достижений" className="mb-4 rounded-3xl border border-[#d6b85f]/25 bg-[#111a14] p-4">
          <p className="text-xs font-semibold uppercase tracking-[.18em] text-[#d9c170]">Витрина наград</p>
          <div className="mt-3 flex flex-wrap gap-3">
            {showcaseKeys.map((visualKey) => <div key={visualKey} className="grid h-14 w-14 place-items-center rounded-xl border border-white/10 bg-black/20"><AchievementVisual visualKey={visualKey} configs={visuals} className="h-12 w-12" assetVariant="thumbnail" /></div>)}
          </div>
        </section>
        <PlayerAwards2026 playerId="synthetic-profile" isOwnProfile={view !== "visitor"} />
      </div>}
    </main>
  );
}
