"use client";

import { useState, type ReactNode } from "react";
import type { TournamentType } from "@/types/domain";
import { DEFAULT_PROFILE_GEOMETRY, type TournamentVisualConfig } from "@/config/tournament-visuals";
import { getTournamentTypeLabel } from "@/lib/tournament-helpers";
import Link from "next/link";

export const PROFILE_SURFACE = {
  card: "rounded-2xl border border-white/10 bg-white/[0.045]",
  highlighted: "rounded-2xl border border-[#d5b867]/25 bg-[linear-gradient(145deg,#17271d_0%,#0d1511_100%)]",
  muted: "rounded-xl border border-white/10 bg-black/20",
  identity: "rounded-[26px] border border-[#c6a551]/25 bg-[linear-gradient(145deg,#17271d_0%,#0d1511_58%,#090d0b_100%)]",
  panel: "overflow-hidden rounded-[22px] border border-white/[.09] bg-[linear-gradient(145deg,rgba(18,27,21,.9),rgba(9,13,10,.94))] divide-y divide-white/[.08]",
  navIcon: "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[.08] bg-white/[.035] text-[#d8bd78]",
  navTitle: "block truncate text-sm font-semibold text-white",
  navSecondary: "mt-0.5 block truncate text-xs leading-4 text-white/55",
  sectionTitle: "text-base font-semibold tracking-tight text-white",
  sectionEyebrow: "text-[10px] font-semibold uppercase tracking-[.15em] text-[#d4b768]",
  secondaryText: "text-xs leading-relaxed text-white/55",
  editControl: "relative inline-flex h-7 w-7 shrink-0 after:absolute after:-inset-2 after:rounded-full appearance-none items-center justify-center rounded-full border-0 bg-black/60 text-white outline-none ring-0",
  sectionSpacing: "space-y-3",
  gold: "#d5b867",
} as const;

export function ProfileArrowIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-white/55" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 12h15M13 6l6 6-6 6" />
    </svg>
  );
}

export function ProfileNavigationRow({
  href,
  icon,
  title,
  subtitle,
  action,
  testId,
}: {
  href: string;
  icon: ReactNode;
  title: string;
  subtitle: string;
  action?: ReactNode;
  testId?: string;
}) {
  return (
    <div data-testid={testId} className="flex min-h-[68px] items-center gap-2 px-3 py-2">
      <Link href={href} className="flex min-w-0 flex-1 items-center gap-3 py-1.5">
        <span className={PROFILE_SURFACE.navIcon}>{icon}</span>
        <span className="min-w-0 flex-1">
          <span className={PROFILE_SURFACE.navTitle}>{title}</span>
          <span className={PROFILE_SURFACE.navSecondary}>{subtitle}</span>
        </span>
        <ProfileArrowIcon />
      </Link>
      {action}
    </div>
  );
}

export function ContentCard({
  children,
  className = "",
  variant = "card",
}: {
  children: ReactNode;
  className?: string;
  variant?: keyof typeof PROFILE_SURFACE;
}) {
  return <div className={`${PROFILE_SURFACE[variant]} ${className}`}>{children}</div>;
}

export function ProfileKpiCell({ label, value, tone = "default" }: { label: string; value: ReactNode; tone?: "default" | "gold" }) {
  return (
    <div className="min-w-0 px-2 py-1 text-center">
      <p className={`truncate text-xl font-semibold tabular-nums ${tone === "gold" ? "text-[#f0d38a]" : "text-white"}`}>{value}</p>
      <p className="mt-1 text-[11px] text-white/60">{label}</p>
    </div>
  );
}

export function StatusPill({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "gold" | "green" }) {
  const toneClass = tone === "gold"
    ? "border-[#d5b867]/35 bg-[#d5b867]/10 text-[#f0d38a]"
    : tone === "green"
      ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-200"
      : "border-white/10 bg-white/[0.06] text-white/65";
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-medium ${toneClass}`}>{children}</span>;
}

export function CompactListRow({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`flex min-w-0 items-center gap-3 rounded-xl border border-white/8 bg-white/[0.025] px-3 py-3 ${className}`}>{children}</div>;
}

export function TournamentArtworkIcon({
  tournamentType,
  configs,
}: {
  tournamentType: TournamentType;
  configs: Record<string, TournamentVisualConfig>;
}) {
  const config = configs[tournamentType];
  return <CompactArtwork key={`${tournamentType}|${config?.assetUrl}|${config?.cardAssetUrl}`} tournamentType={tournamentType} configs={configs} />;
}

const TYPE_MARKS: Record<TournamentType, string> = {
  classic: "♠", phoenix: "PH", deep_stack: "DS", bounty: "KO",
  boss_bounty: "BOSS", win_the_button: "BTN", mystery_bounty: "?",
  qualification_final: "ОТБОР", crazy_pineapple: "CP", bomb_pot: "BP", boost_rating: "↑", free_roll: "FR", omaha_holdem_mix: "MIX", progressive_knockout: "PKO",
};

function CompactArtwork({ tournamentType, configs }: { tournamentType: TournamentType; configs: Record<string, TournamentVisualConfig> }) {
  const [loaded, setLoaded] = useState(false);
  const [useOriginal, setUseOriginal] = useState(false);
  const [failed, setFailed] = useState(false);
  const config = configs[tournamentType];
  const geometry = config?.profile ?? DEFAULT_PROFILE_GEOMETRY;
  const hasDerivative = !!config?.cardAssetUrl && config.cardAssetUrl !== config.assetUrl;
  const src = hasDerivative && !useOriginal ? config.cardAssetUrl : config?.assetUrl;
  return (
    <div data-profile-artwork={tournamentType} title={getTournamentTypeLabel(tournamentType)} className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-[#101b15]">
      {!loaded && (!src || failed) ? <span data-artwork-fallback={tournamentType} className="text-[11px] font-semibold tracking-wide text-[#d5b867]/75">{TYPE_MARKS[tournamentType]}</span> : null}
      {src && !failed ? <div aria-hidden="true" className="pointer-events-none absolute inset-1" style={{ opacity: geometry.opacity / 100, transform: `translate(${geometry.offsetX}%, ${geometry.offsetY}%) scale(${geometry.scale / 100})` }}>
        {/* Same configured PNG/derivative as Home, with a centered, unfaded
            compact stage. The tile clips even large transparent-pad tuning. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img data-profile-artwork-img="" src={src} alt="" loading="lazy" className="h-full w-full object-contain" onLoad={() => setLoaded(true)} onError={() => {
          setLoaded(false);
          if (hasDerivative && !useOriginal) setUseOriginal(true);
          else setFailed(true);
        }} />
      </div> : null}
    </div>
  );
}
