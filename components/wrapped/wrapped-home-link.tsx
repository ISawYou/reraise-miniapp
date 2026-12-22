"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

export function WrappedHomeLink() {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    let active = true;
    void fetch("/api/settings", { cache: "no-store" })
      .then((response) => response.ok ? response.json() as Promise<{ wrapped_2026_available?: boolean }> : null)
      .then((settings) => { if (active) setAvailable(settings?.wrapped_2026_available === true); })
      .catch(() => { if (active) setAvailable(false); });
    return () => { active = false; };
  }, []);
  if (!available) return null;
  return <Link href="/wrapped/2026" data-testid="home-wrapped-promo" className="mb-3 flex min-h-[68px] items-center justify-between rounded-2xl border border-[#cdb66c]/25 bg-[linear-gradient(115deg,#101d17,#0b1510)] px-4 py-3">
    <span><span className="block text-[10px] font-semibold tracking-[.18em] text-[#d8c47e]">РЕРЕЙЗ · ИТОГИ ГОДА 2026</span><span className="mt-1 block text-sm font-medium text-white">Твои итоги 2026</span><span className="mt-1 block text-xs text-[#e3cc79]">Посмотреть итоги года →</span></span>
    <span aria-hidden="true" className="ml-3 text-xl text-[#e3cc79]">✦</span>
  </Link>;
}
