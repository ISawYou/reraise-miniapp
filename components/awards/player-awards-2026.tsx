"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { fetchAdminJson, getAdminHeaders } from "@/lib/client-request";

type PlayerAward = {
  id: string;
  awardKey: string;
  title: string;
  nomination: string;
  description: string;
  imageUrl: string;
  location: string | null;
  grantedAt: string;
  celebrationPending: boolean;
};

function awardDate(value: string) {
  return new Date(value).toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "long", year: "numeric" });
}

export function PlayerAwards2026({ playerId, isOwnProfile }: { playerId: string; isOwnProfile: boolean }) {
  const [awards, setAwards] = useState<PlayerAward[]>([]);
  const [celebration, setCelebration] = useState<PlayerAward[] | null>(null);
  const [error, setError] = useState("");
  const sectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const response = await fetch(`/api/players/${playerId}/awards/2026`, {
          headers: await getAdminHeaders(),
          credentials: "include",
          cache: "no-store",
        });
        if (!response.ok) return;
        const result = await response.json() as { awards: PlayerAward[] };
        if (!active) return;
        setAwards(result.awards);
        if (isOwnProfile) {
          const pending = result.awards.filter((award) => award.celebrationPending);
          if (pending.length) setCelebration(pending);
        }
      } catch {
        // Awards are an independent profile section; a read failure never
        // prevents the rest of the profile from rendering.
      }
    }
    void load();
    return () => { active = false; };
  }, [playerId, isOwnProfile]);

  async function acknowledgeAndView() {
    try {
      setError("");
      await fetchAdminJson(`/api/players/${playerId}/awards/2026`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "acknowledge" }),
      });
      setAwards((current) => current.map((award) => ({ ...award, celebrationPending: false })));
      setCelebration(null);
      window.setTimeout(() => sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 30);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось подтвердить просмотр награды");
    }
  }

  if (awards.length === 0) return null;
  return (
    <>
      <section ref={sectionRef} id="awards-2026" data-testid="profile-awards-2026" className="mt-4 rounded-3xl border border-[#d6b85f]/25 bg-[radial-gradient(ellipse_at_top,#193b2a,#0c120f_72%)] p-4 shadow-xl">
        <div className="flex items-center justify-between gap-3">
          <div><p className="text-[10px] font-semibold tracking-[.25em] text-[#d9c170]">РЕРЕЙЗ · 2026</p><h2 className="mt-1 text-lg font-semibold text-[#f4e4ae]">AWARDS 2026</h2></div>
          <span aria-hidden="true" className="text-2xl text-[#d9c170]">✦</span>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {awards.map((award) => <article key={award.id} className="flex min-w-0 items-center gap-3 rounded-2xl border border-white/10 bg-black/20 p-3">
            <Image src={award.imageUrl} alt="" width={76} height={76} unoptimized className="h-[76px] w-[76px] shrink-0 object-contain drop-shadow-[0_8px_14px_rgba(0,0,0,.4)]" />
            <div className="min-w-0">
              <p className="text-[10px] text-white/45">{award.title}</p>
              <h3 className="mt-1 text-sm font-semibold text-[#eed58e]">{award.nomination}</h3>
              <p className="mt-1 text-xs leading-5 text-white/70">{award.description}</p>
              {award.location ? <p className="mt-1 text-xs text-white/50">{award.location}</p> : null}
              <p className="mt-2 text-[10px] text-white/40">Вручена {awardDate(award.grantedAt)}</p>
            </div>
          </article>)}
        </div>
      </section>

      {celebration ? <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4 backdrop-blur-md" role="presentation">
        <section role="dialog" aria-modal="true" aria-labelledby="awards-celebration-title" className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-[30px] border border-[#ddc16e]/45 bg-[radial-gradient(ellipse_at_top,#244c35,#0b130e_70%)] p-5 text-center shadow-[0_24px_100px_rgba(0,0,0,.65)] sm:p-7">
          <p className="text-[10px] font-semibold tracking-[.32em] text-[#e2c978]">РЕРЕЙЗ AWARDS 2026</p>
          <h2 id="awards-celebration-title" className="mt-2 text-2xl font-semibold text-[#f5e7b6]">Тебе вручили награду!</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {celebration.map((award) => <article key={award.id} className="rounded-2xl border border-[#d7ba67]/25 bg-black/20 p-3">
              <Image src={award.imageUrl} alt="" width={160} height={160} unoptimized className="mx-auto h-36 w-36 object-contain drop-shadow-[0_12px_18px_rgba(0,0,0,.5)]" />
              <h3 className="mt-2 font-semibold text-[#f0d889]">{award.title}</h3>
              <p className="mt-1 text-sm text-white/75">{award.nomination}</p>
              <p className="mt-2 text-xs leading-5 text-white/60">{award.description}</p>
              {award.location ? <p className="mt-1 text-xs text-white/50">{award.location}</p> : null}
            </article>)}
          </div>
          {error ? <p role="alert" className="mt-3 text-xs text-rose-200">{error}</p> : null}
          <button type="button" onClick={() => void acknowledgeAndView()} className="mt-5 min-h-12 w-full rounded-full bg-gradient-to-r from-[#f0d889] to-[#b9943c] px-5 text-sm font-semibold text-[#10140e] shadow-lg">Посмотреть награду</button>
        </section>
      </div> : null}
    </>
  );
}
