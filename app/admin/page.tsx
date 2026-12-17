"use client";

import Link from "next/link";
import { BackButton } from "@/components/ui/back-button";
import { useEffect, useState } from "react";
import { resolveCurrentPlayer } from "@/lib/current-player";
import { fetchAdminJson } from "@/lib/client-request";
import { isOperator, isStaff, isSuperAdmin } from "@/lib/roles";
import { SupportUnreadBadge } from "@/components/support/support-inbox";
import { MyAdminShiftCard } from "@/components/admin/my-admin-shift-card";
import type { Player } from "@/types/domain";
import { OPERATOR_SECTIONS, SUPER_ADMIN_SECTIONS } from "@/app/admin/sections";

export default function AdminPage() {
  const [player, setPlayer] = useState<Player | null>(null);
  const [accessChecked, setAccessChecked] = useState(false);
  // Staff who ALSO happen to have a dealer profile (dealer is not an auth
  // role -- purely orthogonal). Only used for a small "Моя работа"
  // shortcut here; never affects access control.
  const [isDealer, setIsDealer] = useState(false);

  useEffect(() => {
    async function loadAdminData() {
      try {
        const ensuredPlayer = await resolveCurrentPlayer();
        setPlayer(ensuredPlayer);
        if (isStaff(ensuredPlayer?.role)) {
          const dealerMe = await fetchAdminJson<{ dealer: { isActive: boolean } | null }>(
            "/api/dealer/me"
          ).catch(() => null);
          setIsDealer(Boolean(dealerMe?.dealer));
        }
      } catch (error) {
        console.error("Admin access check error:", error);
      } finally {
        setAccessChecked(true);
      }
    }

    loadAdminData();
  }, []);

  if (!accessChecked) {
    return (
      <main className="min-h-screen bg-black px-4 py-6 text-white">
        <div className="mx-auto max-w-3xl">
          <p className="text-sm text-white/70">Проверяем доступ...</p>
        </div>
      </main>
    );
  }

  if (!isStaff(player?.role)) {
    return (
      <main className="min-h-screen bg-black px-4 py-6 text-white">
        <div className="mx-auto max-w-3xl">
          <BackButton href="/" className="mb-4" />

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

  const sections = isSuperAdmin(player?.role) ? SUPER_ADMIN_SECTIONS : OPERATOR_SECTIONS;

  return (
    <main className="min-h-screen bg-black px-4 py-6 text-white">
      <div className="mx-auto max-w-3xl">
        <BackButton href="/" className="mb-4" />

        <h1 className="text-2xl font-bold">Админ-панель</h1>

        {isDealer ? (
          <Link
            href="/dealer"
            className="mt-3 inline-flex items-center gap-1.5 text-sm text-yellow-400/90 underline decoration-yellow-400/30 underline-offset-2"
          >
            Моя работа (дилер) →
          </Link>
        ) : null}

        {/* Self-service "my shift" widget is a club-Administrator (DB role
            "operator") concept -- Super Admin is not automatically a club
            administrator and should not be prompted to clock a personal
            shift. Super Admin management (Смены администраторов) is
            unaffected, reached via SYSTEM_SECTION below. */}
        <Link className="mt-4 flex min-h-14 items-center rounded-xl border border-white/15 bg-white/5 p-4" href="/admin/support">Поддержка<SupportUnreadBadge/></Link>
        {isOperator(player?.role) ? <MyAdminShiftCard /> : null}

        <div className="mt-6 space-y-6">
          {sections.map((section) => (
            <div key={section.title}>
              <p className="mb-3 text-xs font-semibold tracking-widest text-white/40">
                {section.title}
              </p>
              <div className="grid grid-cols-2 gap-3">
                {section.items.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="flex min-h-26 flex-col justify-between rounded-xl border border-white/10 bg-white/5 p-4 transition hover:border-yellow-500/40 hover:bg-white/8"
                  >
                    <span className="text-yellow-400">{item.icon}</span>
                    <span className="mt-3 text-sm font-medium leading-tight">{item.title}</span>
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
