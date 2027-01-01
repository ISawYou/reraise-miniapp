"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchAdminJson } from "@/lib/client-request";
import { resolveCurrentPlayer } from "@/lib/current-player";
import { isSuperAdmin } from "@/lib/roles";
import type { Player } from "@/types/domain";

type Candidate = { id: string; displayName: string };
type AwardItem = {
  recipientKey: string;
  recipientName: string;
  awardKey: string;
  title: string;
  nomination: string;
  description: string;
  imageUrl: string;
  location: string | null;
  status: "prepared" | "granted" | "unresolved";
  resolution: "exact" | "not_found" | "ambiguous";
  candidates: Candidate[];
  matchedPlayerId: string | null;
  manualMatch: boolean;
  grantedAt: string | null;
  grantedByName: string | null;
};
type ImportPreviewItem = Omit<AwardItem, "status" | "matchedPlayerId" | "manualMatch" | "grantedAt" | "grantedByName">;

const TITLES: Record<string, string> = {
  awards_2026_champion: "Чемпион года 2026",
  awards_2026_laureate: "Лауреаты AWARDS 2026",
  awards_2026_ambassador: "РЕРЕЙЗ без границ 2026",
  awards_2026_team: "За вклад в развитие РЕРЕЙЗ",
};

function moscowDate(value: string) {
  return new Date(value).toLocaleString("ru-RU", { timeZone: "Europe/Moscow", dateStyle: "medium", timeStyle: "short" });
}

function candidateLabel(candidate: Candidate) {
  return `${candidate.displayName} · •••${candidate.id.slice(-6)}`;
}

export function Awards2026Manager() {
  const [player, setPlayer] = useState<Player | null>(null);
  const [checked, setChecked] = useState(false);
  const [awards, setAwards] = useState<AwardItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [confirming, setConfirming] = useState<AwardItem | "all" | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [importText, setImportText] = useState("");
  const [importPreview, setImportPreview] = useState<ImportPreviewItem[]>([]);
  const [manualMappings, setManualMappings] = useState<Record<string, string>>({});
  const [selectedMatches, setSelectedMatches] = useState<Record<string, string>>({});
  const [searchQueries, setSearchQueries] = useState<Record<string, string>>({});
  const [searchResults, setSearchResults] = useState<Record<string, Candidate[]>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetchAdminJson<{ awards: AwardItem[] }>("/api/admin/awards/2026", { cache: "no-store" });
      setAwards(response.awards);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось загрузить список наград");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    resolveCurrentPlayer().then((current) => {
      if (!active) return;
      setPlayer(current);
      setChecked(true);
      if (isSuperAdmin(current?.role)) void load();
    }).catch(() => {
      if (active) setChecked(true);
    });
    return () => { active = false; };
  }, [load]);

  const summary = useMemo(() => ({
    prepared: awards.filter((item) => item.status === "prepared").length,
    granted: awards.filter((item) => item.status === "granted").length,
    unresolved: awards.filter((item) => item.status === "unresolved").length,
  }), [awards]);

  async function previewImport() {
    setError("");
    setMessage("");
    try {
      const items = JSON.parse(importText) as unknown;
      const response = await fetchAdminJson<{ preview: ImportPreviewItem[] }>("/api/admin/awards/2026", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "preview", items }),
      }, { retries: 0 });
      setImportPreview(response.preview);
      setManualMappings({});
      setSelectedMatches({});
      setMessage(`Предпросмотр готов: ${response.preview.length} записей. Награды не вручались.`);
    } catch (caught) {
      setImportPreview([]);
      setError(caught instanceof Error ? caught.message : "Не удалось проверить JSON");
    }
  }

  async function savePreparation() {
    if (importPreview.length === 0) return;
    setSubmitting(true);
    setError("");
    setMessage("");
    try {
      const response = await fetchAdminJson<{ importedCount: number; alreadyPreparedCount: number; unresolvedCount: number }>("/api/admin/awards/2026", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "import", items: importPreview, manualMappings }),
      }, { retries: 0 });
      setMessage(`Подготовлено: ${response.importedCount}; уже было: ${response.alreadyPreparedCount}; отложено для сопоставления: ${response.unresolvedCount}. Ничего не вручено.`);
      setImportPreview([]);
      setImportText("");
      setManualMappings({});
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось сохранить подготовку наград");
    } finally {
      setSubmitting(false);
    }
  }

  async function searchExisting(recipientKey: string) {
    const query = searchQueries[recipientKey]?.trim() ?? "";
    setError("");
    try {
      const response = await fetchAdminJson<{ candidates: Candidate[] }>("/api/admin/awards/2026", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "search", query }),
      }, { retries: 0 });
      setSearchResults((current) => ({ ...current, [recipientKey]: response.candidates }));
      setSelectedMatches((current) => ({ ...current, [recipientKey]: "" }));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось найти аккаунт");
    }
  }

  async function mapExisting(recipientKey: string, searchTerm: string) {
    const playerId = selectedMatches[recipientKey];
    if (!playerId) return;
    setSubmitting(true);
    setError("");
    setMessage("");
    try {
      await fetchAdminJson("/api/admin/awards/2026", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "map", recipientKey, playerId, searchTerm }),
      }, { retries: 0 });
      setMessage("Аккаунт сопоставлен. Награда всё ещё не вручена.");
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось сопоставить аккаунт");
    } finally {
      setSubmitting(false);
    }
  }

  async function submitGrant() {
    if (!confirming || confirmation !== "RERAISE AWARDS 2026") return;
    setSubmitting(true);
    setError("");
    setMessage("");
    try {
      const result = await fetchAdminJson<{ grantedCount: number; unresolvedCount: number; alreadyGrantedCount: number }>(
        "/api/admin/awards/2026",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "grant", recipientKey: confirming === "all" ? undefined : confirming.recipientKey, allResolved: confirming === "all", confirmation }),
        },
        { retries: 0 },
      );
      setMessage(`Вручено: ${result.grantedCount}. Уже вручено ранее: ${result.alreadyGrantedCount}. Не сопоставлено: ${result.unresolvedCount}.`);
      setConfirming(null);
      setConfirmation("");
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось вручить награду");
    } finally {
      setSubmitting(false);
    }
  }

  if (!checked) return <p className="text-sm text-white/60">Проверяем доступ…</p>;
  if (!isSuperAdmin(player?.role)) {
    return <section className="rounded-3xl border border-white/10 bg-white/[.04] p-5"><h1 className="text-2xl font-semibold">Доступ только Супер-администратору</h1></section>;
  }

  const renderCandidatePicker = (candidates: Candidate[], value: string, onChange: (id: string) => void, buttonText?: string, onSave?: () => void) => (
    <div className="mt-3 flex flex-wrap gap-2">
      <select aria-label="Выбрать точный аккаунт" value={value} onChange={(event) => onChange(event.target.value)} className="min-h-10 min-w-0 flex-1 rounded-xl border border-white/15 bg-[#111912] px-3 text-xs text-white">
        <option value="">Выберите аккаунт</option>
        {candidates.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidateLabel(candidate)}</option>)}
      </select>
      {onSave ? <button type="button" disabled={!value || submitting} onClick={onSave} className="min-h-10 rounded-full border border-[#e1c777]/45 px-3 text-xs text-[#f0d889] disabled:opacity-40">{buttonText}</button> : null}
    </div>
  );

  return (
    <>
      <header className="mb-6 rounded-[28px] border border-[#d6b85f]/30 bg-[radial-gradient(ellipse_at_top,#234b35,#0b1710_62%)] p-5 shadow-2xl sm:p-7">
        <p className="text-xs font-semibold tracking-[.28em] text-[#e1c777]">RERAISE · 2026</p>
        <h1 className="mt-2 text-3xl font-semibold">AWARDS 2026</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-white/70">Публичный каталог содержит только четыре типа наград. Персональный список загружается сюда и доступен только Супер-администратору. Импорт и сопоставление не вручают награды.</p>
        <div className="mt-5 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-2xl border border-white/10 bg-black/20 p-3"><b className="block text-xl text-[#efd27c]">{summary.prepared}</b><span className="text-xs text-white/60">подготовлены</span></div>
          <div className="rounded-2xl border border-white/10 bg-black/20 p-3"><b className="block text-xl text-emerald-200">{summary.granted}</b><span className="text-xs text-white/60">вручены</span></div>
          <div className="rounded-2xl border border-white/10 bg-black/20 p-3"><b className="block text-xl text-rose-200">{summary.unresolved}</b><span className="text-xs text-white/60">отложены</span></div>
        </div>
      </header>

      {error ? <p role="alert" className="mb-4 rounded-xl border border-rose-400/30 bg-rose-950/30 p-3 text-sm text-rose-100">{error}</p> : null}
      {message ? <p role="status" className="mb-4 rounded-xl border border-emerald-300/25 bg-emerald-950/25 p-3 text-sm text-emerald-100">{message}</p> : null}

      <section className="mb-6 rounded-3xl border border-[#d6b85f]/25 bg-[#111912] p-4 sm:p-5">
        <h2 className="text-lg font-semibold text-[#ead18b]">Приватный импорт списка</h2>
        <p className="mt-1 text-xs leading-5 text-white/55">Выберите локальный JSON или вставьте его содержимое. Сначала появится закрытый предпросмотр; сохранение только подготавливает список и не вручает награды.</p>
        <label className="mt-3 block text-xs text-white/60">Загрузить JSON-файл
          <input type="file" accept="application/json,.json" onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (file) void file.text().then(setImportText).catch(() => setError("Не удалось прочитать локальный JSON-файл"));
          }} className="mt-2 block w-full text-xs text-white/60 file:mr-3 file:min-h-9 file:rounded-full file:border file:border-white/15 file:bg-white/5 file:px-3 file:text-white" />
        </label>
        <label className="mt-3 block text-xs text-white/60">Или вставьте JSON
          <textarea value={importText} onChange={(event) => setImportText(event.target.value)} rows={5} spellCheck={false} autoComplete="off" placeholder={'[ { "awardYear": 2026, ... } ]'} className="mt-2 w-full rounded-2xl border border-white/15 bg-black/30 p-3 font-mono text-xs text-white outline-none focus:border-[#d6b85f]/60" />
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" disabled={!importText.trim() || submitting} onClick={() => void previewImport()} className="min-h-10 rounded-full border border-[#e1c777]/55 px-4 text-sm font-semibold text-[#f0d889] disabled:opacity-40">Проверить и показать предпросмотр</button>
          <span className="self-center text-xs text-white/45">{importPreview.length ? `В предпросмотре ${importPreview.length} записей` : "Импорт ещё не запускался"}</span>
        </div>
        {importPreview.length ? <div className="mt-4 space-y-3 border-t border-white/10 pt-4">
          <p className="text-sm font-semibold text-[#ead18b]">Предпросмотр · награды не вручены</p>
          {importPreview.map((item) => <article key={item.recipientKey} className="rounded-2xl border border-white/10 bg-black/20 p-3">
            <div className="flex gap-3"><Image src={item.imageUrl} alt="" width={48} height={48} unoptimized className="h-12 w-12 shrink-0 object-contain" /><div className="min-w-0"><p className="text-sm font-semibold">{item.recipientName}</p><p className="text-xs text-[#e6cb81]">{item.title} · {item.nomination}</p><p className="mt-1 text-[11px] text-white/55">{item.resolution === "exact" ? `Точное совпадение: ${item.candidates[0]?.displayName}` : item.resolution === "ambiguous" ? "Найдено несколько точных аккаунтов" : "Аккаунт пока не найден; запись можно отложить"}</p></div></div>
            {item.resolution === "ambiguous" ? renderCandidatePicker(item.candidates, manualMappings[item.recipientKey] ?? "", (id) => setManualMappings((current) => ({ ...current, [item.recipientKey]: id }))) : null}
          </article>)}
          <button type="button" disabled={submitting} onClick={() => void savePreparation()} className="min-h-11 rounded-full bg-[#d7b76c] px-5 text-sm font-semibold text-[#11150d] disabled:opacity-40">{submitting ? "Сохраняем подготовку…" : "Сохранить подготовку · без вручения"}</button>
        </div> : null}
      </section>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-white/55">{loading ? "Обновляем статусы…" : `${awards.length} подготовленных наград`}</p>
        <button type="button" disabled={summary.prepared === 0 || submitting} onClick={() => { setConfirming("all"); setConfirmation(""); }} className="min-h-11 rounded-full border border-[#e1c777]/60 bg-[#d7b76c]/12 px-4 text-sm font-semibold text-[#f0d889] disabled:opacity-40">Вручить все сопоставленные ({summary.prepared})</button>
      </div>

      <div className="space-y-6">
        {Object.keys(TITLES).map((awardKey) => {
          const items = awards.filter((item) => item.awardKey === awardKey);
          if (!items.length) return null;
          return <section key={awardKey} aria-label={TITLES[awardKey]}>
            <h2 className="mb-3 text-lg font-semibold text-[#ead18b]">{TITLES[awardKey]}</h2>
            <div className="grid gap-3 md:grid-cols-2">
              {items.map((item) => <article key={item.recipientKey} data-award-status={item.status} className="rounded-3xl border border-[#d6b85f]/20 bg-gradient-to-br from-[#11251a] to-[#0b100d] p-4 shadow-lg">
                <div className="flex gap-3"><Image src={item.imageUrl} alt="" width={84} height={84} unoptimized className="h-[84px] w-[84px] shrink-0 object-contain" /><div className="min-w-0 flex-1"><p className="text-xs text-white/45">{item.title}</p><h3 className="mt-1 break-words text-base font-semibold">{item.recipientName}</h3><p className="mt-1 text-sm text-[#e6cb81]">{item.nomination}</p><p className="mt-2 text-xs leading-5 text-white/65">{item.description}</p>{item.location ? <p className="mt-1 text-xs text-white/45">{item.location}</p> : null}</div></div>
                <div className="mt-3 border-t border-white/10 pt-3 text-xs">
                  {item.status === "granted" ? <p className="text-emerald-200">Вручена {item.grantedAt ? moscowDate(item.grantedAt) : ""}{item.grantedByName ? ` · ${item.grantedByName}` : ""}</p> : item.status === "prepared" ? <p className="text-[#e7d28f]">Подготовлена · точный аккаунт: {item.candidates[0]?.displayName ?? "сопоставлен вручную"}</p> : <div className="text-rose-100"><p>{item.resolution === "ambiguous" ? "Несколько точных совпадений; выберите аккаунт." : "Точный аккаунт не найден; запись отложена без создания аккаунта."}</p>{item.candidates.length ? <ul className="mt-1 list-disc pl-5">{item.candidates.map((candidate) => <li key={candidate.id}>{candidateLabel(candidate)}</li>)}</ul> : <p className="mt-1 text-white/45">Можно сопоставить позже, когда появится подходящий аккаунт.</p>}{item.resolution === "ambiguous" ? renderCandidatePicker(item.candidates, selectedMatches[item.recipientKey] ?? "", (id) => setSelectedMatches((current) => ({ ...current, [item.recipientKey]: id })), "Сопоставить", () => void mapExisting(item.recipientKey, item.recipientName)) : <div className="mt-3"><label className="block text-[11px] text-white/55">Позднее сопоставление по имени, нику или username<input value={searchQueries[item.recipientKey] ?? ""} onChange={(event) => setSearchQueries((current) => ({ ...current, [item.recipientKey]: event.target.value }))} className="mt-1 min-h-10 w-full rounded-xl border border-white/15 bg-black/30 px-3 text-xs text-white" /></label><button type="button" disabled={(searchQueries[item.recipientKey]?.trim().length ?? 0) < 2 || submitting} onClick={() => void searchExisting(item.recipientKey)} className="mt-2 min-h-9 rounded-full border border-white/15 px-3 text-xs disabled:opacity-40">Найти аккаунты</button>{searchResults[item.recipientKey]?.length ? renderCandidatePicker(searchResults[item.recipientKey], selectedMatches[item.recipientKey] ?? "", (id) => setSelectedMatches((current) => ({ ...current, [item.recipientKey]: id })), "Сопоставить", () => void mapExisting(item.recipientKey, searchQueries[item.recipientKey] ?? "")) : null}</div>}</div>}
                </div>
                {item.status === "prepared" ? <button type="button" disabled={submitting} onClick={() => { setConfirming(item); setConfirmation(""); }} className="mt-3 min-h-10 rounded-full border border-[#e1c777]/45 px-4 text-sm text-[#f0d889] disabled:opacity-40">Вручить эту награду</button> : null}
              </article>)}
            </div>
          </section>;
        })}
      </div>

      {confirming ? <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-3 sm:items-center" role="presentation" onClick={() => !submitting && setConfirming(null)}>
        <section role="dialog" aria-modal="true" aria-labelledby="award-confirm-title" className="w-full max-w-md rounded-3xl border border-[#d6b85f]/30 bg-[#101912] p-5 shadow-2xl" onClick={(event) => event.stopPropagation()}>
          <h2 id="award-confirm-title" className="text-xl font-semibold">Подтвердить фактическое вручение?</h2>
          <p className="mt-3 text-sm leading-6 text-white/65">{confirming === "all" ? `Будут вручены ${summary.prepared} наград, у которых выбран один канонический аккаунт. ${summary.unresolved} записей останутся отложенными.` : `${confirming.recipientName} · ${confirming.title} · ${confirming.nomination}. После подтверждения награда появится в профиле и останется там навсегда.`}</p>
          <label className="mt-4 block text-xs text-white/55">Введите RERAISE AWARDS 2026 для подтверждения<input value={confirmation} onChange={(event) => setConfirmation(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-white/15 bg-black/30 px-3 text-sm text-white outline-none focus:border-[#d6b85f]/60" autoComplete="off" /></label>
          <div className="mt-4 flex justify-end gap-2"><button type="button" disabled={submitting} onClick={() => setConfirming(null)} className="min-h-11 rounded-full px-4 text-sm text-white/65">Отмена</button><button type="button" disabled={confirmation !== "RERAISE AWARDS 2026" || submitting} onClick={() => void submitGrant()} className="min-h-11 rounded-full bg-[#d7b76c] px-4 text-sm font-semibold text-[#11150d] disabled:opacity-40">{submitting ? "Сохраняем…" : "Подтвердить вручение"}</button></div>
        </section>
      </div> : null}
    </>
  );
}
