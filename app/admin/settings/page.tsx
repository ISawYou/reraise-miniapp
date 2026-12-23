"use client";

import { BackButton } from "@/components/ui/back-button";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { resolveCurrentPlayer } from "@/lib/current-player";
import { getTelegramInitData } from "@/lib/telegram";
import {
  TG_DEBUG_STORAGE_KEY,
  TG_DEBUG_TOGGLE_EVENT,
  TG_DEBUG_VISUAL_STORAGE_KEY,
} from "@/components/telegram-debug-overlay";
import type { Player } from "@/types/domain";
import { DEFAULT_SEASONAL_APPEARANCE, type SeasonalAppearance } from "@/config/seasonal-appearance";

export default function AdminSettingsPage() {
  const [player, setPlayer] = useState<Player | null>(null);
  const [accessChecked, setAccessChecked] = useState(false);
  const [emailLinkPromptEnabled, setEmailLinkPromptEnabled] = useState<boolean | null>(null);
  const [includeAdminActivity, setIncludeAdminActivity] = useState<boolean | null>(null);
  const [automaticAchievementsEnabled, setAutomaticAchievementsEnabled] = useState<boolean | null>(
    null
  );
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [tgDebugEnabled, setTgDebugEnabled] = useState(false);
  const [tgDebugVisualEnabled, setTgDebugVisualEnabled] = useState(false);
  const [seasonal, setSeasonal] = useState<SeasonalAppearance>(DEFAULT_SEASONAL_APPEARANCE);
  const [seasonalEffective, setSeasonalEffective] = useState(false);
  const [seasonalForcedOff, setSeasonalForcedOff] = useState(false);
  const [seasonalLoaded, setSeasonalLoaded] = useState(false);
  const [seasonalLoading, setSeasonalLoading] = useState(true);
  const [seasonalError, setSeasonalError] = useState<string | null>(null);
  const [seasonalSaved, setSeasonalSaved] = useState(false);

  useEffect(() => {
    try {
      setTgDebugEnabled(localStorage.getItem(TG_DEBUG_STORAGE_KEY) === "true");
      setTgDebugVisualEnabled(localStorage.getItem(TG_DEBUG_VISUAL_STORAGE_KEY) === "true");
    } catch {
      // localStorage unavailable
    }
  }, []);

  const fetchSeasonalSettings = useCallback(async () => {
    const initData = await getTelegramInitData();
    const response = await fetch("/api/admin/settings", {
      cache: "no-store",
      headers: initData ? { "x-telegram-init-data": initData } : undefined,
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? "Не удалось загрузить оформление");
    return body as { settings?: SeasonalAppearance; enabled?: boolean; forcedOff?: boolean };
  }, []);

  const applySeasonalSettings = useCallback((data: { settings?: SeasonalAppearance; enabled?: boolean; forcedOff?: boolean }) => {
    setSeasonal(data.settings ?? DEFAULT_SEASONAL_APPEARANCE);
    setSeasonalEffective(data.enabled === true);
    setSeasonalForcedOff(data.forcedOff === true);
    setSeasonalLoaded(true);
    setSeasonalError(null);
  }, []);

  const loadSeasonalSettings = useCallback(async () => {
    setSeasonalLoading(true);
    setSeasonalError(null);
    setSeasonalLoaded(false);
    try { applySeasonalSettings(await fetchSeasonalSettings()); }
    catch (error) { setSeasonalError(error instanceof Error ? error.message : "Не удалось загрузить оформление"); }
    finally { setSeasonalLoading(false); }
  }, [applySeasonalSettings, fetchSeasonalSettings]);

  useEffect(() => {
    async function load() {
      try {
        const ensuredPlayer = await resolveCurrentPlayer();
        setPlayer(ensuredPlayer);

        if (ensuredPlayer.role === "admin") {
          const [res] = await Promise.all([fetch("/api/settings")]);
          if (res.ok) {
            const data = (await res.json()) as {
              show_email_link_prompt?: boolean;
              include_admin_activity?: boolean;
              automatic_achievements_enabled?: boolean;
            };
            setEmailLinkPromptEnabled(data.show_email_link_prompt === true);
            setIncludeAdminActivity(data.include_admin_activity === true);
            setAutomaticAchievementsEnabled(data.automatic_achievements_enabled === true);
          }
          await loadSeasonalSettings();
        }
      } catch (error) {
        console.error("Settings load error:", error);
      } finally {
        setAccessChecked(true);
      }
    }

    load();
  }, [loadSeasonalSettings]);

  function handleToggleTgDebug() {
    const next = !tgDebugEnabled;
    setTgDebugEnabled(next);
    try {
      if (next) {
        localStorage.setItem(TG_DEBUG_STORAGE_KEY, "true");
      } else {
        localStorage.removeItem(TG_DEBUG_STORAGE_KEY);
      }
      window.dispatchEvent(new Event(TG_DEBUG_TOGGLE_EVENT));
    } catch {
      // localStorage unavailable
    }
  }

  function handleToggleTgDebugVisual() {
    const next = !tgDebugVisualEnabled;
    setTgDebugVisualEnabled(next);
    try {
      if (next) {
        localStorage.setItem(TG_DEBUG_VISUAL_STORAGE_KEY, "true");
      } else {
        localStorage.removeItem(TG_DEBUG_VISUAL_STORAGE_KEY);
      }
      window.dispatchEvent(new Event(TG_DEBUG_TOGGLE_EVENT));
    } catch {
      // localStorage unavailable
    }
  }

  async function handleToggleIncludeAdminActivity() {
    if (includeAdminActivity === null || settingsLoading) return;
    const next = !includeAdminActivity;
    setSettingsLoading(true);
    try {
      const initData = await getTelegramInitData();
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-telegram-init-data": initData,
        },
        body: JSON.stringify({ include_admin_activity: next }),
      });
      if (res.ok) setIncludeAdminActivity(next);
    } catch (error) {
      console.error("Settings update error:", error);
    } finally {
      setSettingsLoading(false);
    }
  }

  async function handleToggleAutomaticAchievements() {
    if (automaticAchievementsEnabled === null || settingsLoading) return;
    const next = !automaticAchievementsEnabled;
    setSettingsLoading(true);
    try {
      const initData = await getTelegramInitData();
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-telegram-init-data": initData,
        },
        body: JSON.stringify({ automatic_achievements_enabled: next }),
      });
      if (res.ok) setAutomaticAchievementsEnabled(next);
    } catch (error) {
      console.error("Settings update error:", error);
    } finally {
      setSettingsLoading(false);
    }
  }

  async function handleToggleEmailLinkPrompt() {
    if (emailLinkPromptEnabled === null || settingsLoading) return;
    const next = !emailLinkPromptEnabled;
    setSettingsLoading(true);
    try {
      const initData = await getTelegramInitData();
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-telegram-init-data": initData,
        },
        body: JSON.stringify({ show_email_link_prompt: next }),
      });
      if (res.ok) setEmailLinkPromptEnabled(next);
    } catch (error) {
      console.error("Settings update error:", error);
    } finally {
      setSettingsLoading(false);
    }
  }

  async function saveSeasonal(next: SeasonalAppearance) {
    if (!seasonalLoaded || seasonalLoading) return;
    setSettingsLoading(true); setSeasonalError(null); setSeasonalSaved(false);
    try {
      const initData = await getTelegramInitData();
      const res = await fetch("/api/admin/settings", { method: "PATCH", headers: { "Content-Type": "application/json", "x-telegram-init-data": initData }, body: JSON.stringify({ seasonal_appearance: next }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Не удалось сохранить настройки");
      setSeasonalLoading(true);
      applySeasonalSettings(await fetchSeasonalSettings());
      setSeasonalSaved(true);
    } catch (error) { setSeasonalLoaded(false); setSeasonalError(error instanceof Error ? error.message : "Ошибка сохранения"); }
    finally { setSeasonalLoading(false); setSettingsLoading(false); }
  }

  if (!accessChecked) {
    return (
      <main className="min-h-screen bg-black px-4 py-6 text-white">
        <div className="mx-auto max-w-3xl">
          <p className="text-sm text-white/70">Проверяем доступ...</p>
        </div>
      </main>
    );
  }

  if (player?.role !== "admin") {
    return (
      <main className="min-h-screen bg-black px-4 py-6 text-white">
        <div className="mx-auto max-w-3xl">
          <BackButton href="/admin" className="mb-4" />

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

  return (
    <main className="min-h-screen bg-black px-4 py-6 text-white">
      <div className="mx-auto max-w-3xl">
        <BackButton href="/admin" className="mb-4" />

        <h1 className="text-2xl font-bold">Настройки</h1>
        <p className="mt-2 text-sm text-white/70">
          Параметры отладки и пользовательского опыта.
        </p>

        <section aria-labelledby="seasonal-heading" className="mt-6 rounded-xl border border-[#c9a84c]/20 bg-[#10130f] p-4">
          <h2 id="seasonal-heading" className="text-lg font-semibold">Оформление приложения</h2>
          <p className="mt-1 text-xs text-white/55">{seasonalLoaded ? <>Эффективное состояние: {seasonalEffective ? "праздничное оформление активно" : "обычное оформление"}. Дата окончания действует до конца дня по Москве.</> : "Сохранённые настройки не загружены — редактирование отключено."}</p>
          {seasonalLoading ? <p role="status" className="mt-3 text-sm text-white/60">Загружаем сохранённые настройки…</p> : null}
          {seasonalError ? <div role="alert" className="mt-3 rounded-lg border border-red-400/25 bg-red-400/5 p-3 text-sm text-red-200"><p>{seasonalError}</p><button type="button" className="mt-2 underline" onClick={() => void loadSeasonalSettings()}>Повторить загрузку</button></div> : null}
          {seasonalForcedOff ? <p role="status" className="mt-3 rounded-lg border border-amber-400/25 bg-amber-400/5 p-3 text-sm text-amber-100">Праздничное оформление принудительно отключено системным аварийным ограничением.</p> : null}
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {([["enabled","Новогодний режим"],["avatarHats","Шапочки на аватарках"],["animatedSnow","Анимированный снег"],["garlands","Праздничные гирлянды"],["holidayBanner","Декоративный акцент на главной"]] as const).map(([key,label]) => <label key={key} className="flex min-h-11 items-center justify-between gap-3 rounded-lg border border-white/10 px-3 py-2 text-sm"><span>{label}</span><input aria-label={label} type="checkbox" checked={seasonal[key]} disabled={!seasonalLoaded || seasonalLoading || settingsLoading} onChange={(event) => setSeasonal({ ...seasonal, [key]: event.target.checked })} className="h-4 w-4 accent-[#c9a84c]" /></label>)}
          </div>
          <label className="mt-4 block text-sm">Дата автоматического отключения
            <input aria-label="Дата автоматического отключения" type="date" value={seasonal.expiresOn} disabled={!seasonalLoaded || seasonalLoading || settingsLoading} onChange={(event) => setSeasonal({ ...seasonal, expiresOn: event.target.value })} className="mt-1 block min-h-11 rounded-lg border border-white/15 bg-black px-3 text-white disabled:opacity-50" />
          </label>
          <div className="mt-4 flex flex-wrap items-center gap-3"><button type="button" disabled={!seasonalLoaded || seasonalLoading || settingsLoading} onClick={() => void saveSeasonal(seasonal)} className="min-h-11 rounded-lg bg-[#c9a84c] px-4 font-semibold text-black disabled:opacity-50">Сохранить оформление</button>{seasonalSaved ? <span role="status" className="text-sm text-emerald-300">Сохранено · эффективное состояние обновлено</span> : null}</div>
          <Link href="/admin/advent/2026" className="mt-4 inline-flex min-h-11 items-center rounded-xl border border-[#d6bc70]/30 px-4 text-sm text-[#e1cc84]">Управление календарём «Адвент РЕРЕЙЗ · 2026» →</Link>
        </section>

        <section className="mt-6 rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-medium">Предложение привязать Email</p>
              <p className="mt-1 text-xs text-white/60">
                Telegram-пользователям без email показывается модалка привязки при каждом новом заходе
              </p>
            </div>

            {emailLinkPromptEnabled === null ? (
              <span className="shrink-0 text-xs text-white/40">Загрузка...</span>
            ) : (
              <button
                type="button"
                onClick={handleToggleEmailLinkPrompt}
                disabled={settingsLoading}
                aria-label={emailLinkPromptEnabled ? "Выключить" : "Включить"}
                className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:opacity-50 ${
                  emailLinkPromptEnabled ? "bg-yellow-500" : "bg-white/20"
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                    emailLinkPromptEnabled ? "translate-x-6" : "translate-x-1"
                  }`}
                />
              </button>
            )}
          </div>

          <div className="mt-4 flex items-start justify-between gap-4 border-t border-white/5 pt-4">
            <div>
              <p className="text-sm font-medium">Включать активность администраторов</p>
              <p className="mt-1 text-xs text-white/60">
                Логировать действия администраторов в аналитику активности
              </p>
            </div>

            {includeAdminActivity === null ? (
              <span className="shrink-0 text-xs text-white/40">Загрузка...</span>
            ) : (
              <button
                type="button"
                onClick={handleToggleIncludeAdminActivity}
                disabled={settingsLoading}
                aria-label={includeAdminActivity ? "Выключить" : "Включить"}
                className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:opacity-50 ${
                  includeAdminActivity ? "bg-yellow-500" : "bg-white/20"
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                    includeAdminActivity ? "translate-x-6" : "translate-x-1"
                  }`}
                />
              </button>
            )}
          </div>

          <div className="mt-4 flex items-start justify-between gap-4 border-t border-white/5 pt-4">
            <div>
              <p className="text-sm font-medium">Автоматическое начисление достижений</p>
              <p className="mt-1 text-xs text-white/60">
                Если выключено, Achievement Engine не начисляет и не пересчитывает автоматические
                достижения при завершении турниров
              </p>
            </div>

            {automaticAchievementsEnabled === null ? (
              <span className="shrink-0 text-xs text-white/40">Загрузка...</span>
            ) : (
              <button
                type="button"
                onClick={handleToggleAutomaticAchievements}
                disabled={settingsLoading}
                aria-label={automaticAchievementsEnabled ? "Выключить" : "Включить"}
                className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:opacity-50 ${
                  automaticAchievementsEnabled ? "bg-yellow-500" : "bg-white/20"
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                    automaticAchievementsEnabled ? "translate-x-6" : "translate-x-1"
                  }`}
                />
              </button>
            )}
          </div>

          <div className="mt-4 flex items-start justify-between gap-4 border-t border-white/5 pt-4">
            <div>
              <p className="text-sm font-medium">Telegram debug overlay</p>
              <p className="mt-1 text-xs text-white/60">
                Показывает safe area, viewport и события прямо поверх интерфейса в Mini App
              </p>
            </div>
            <button
              type="button"
              onClick={handleToggleTgDebug}
              aria-label={tgDebugEnabled ? "Выключить" : "Включить"}
              className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                tgDebugEnabled ? "bg-yellow-500" : "bg-white/20"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                  tgDebugEnabled ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
          </div>

          <div className="mt-4 flex items-start justify-between gap-4 border-t border-white/5 pt-4">
            <div>
              <p className="text-sm font-medium">TournamentVisual геометрия</p>
              <p className="mt-1 text-xs text-white/60">
                Добавляет в TG debug overlay блок с геометрией артворка турнира
                (card/box/img rects, natural size, computed transform) — для
                сравнения рендера на разных устройствах
              </p>
            </div>
            <button
              type="button"
              onClick={handleToggleTgDebugVisual}
              aria-label={tgDebugVisualEnabled ? "Выключить" : "Включить"}
              className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                tgDebugVisualEnabled ? "bg-yellow-500" : "bg-white/20"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                  tgDebugVisualEnabled ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}
