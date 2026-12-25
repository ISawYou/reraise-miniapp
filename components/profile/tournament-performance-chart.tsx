"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { ContentCard } from "@/components/profile/profile-primitives";

type PerformanceResult = {
  tournament_id: string;
  tournament_title: string;
  tournament_start_at: string;
  place: number;
  participant_count: number;
  rating_points: number;
};

type PerformancePayload = {
  summary: {
    tournament_count: number;
    average_place: number | null;
    best_place: number | null;
    longest_top10_streak: number;
  };
  results: PerformanceResult[];
};

const PERIODS = [10, 30, 100] as const;
type Period = (typeof PERIODS)[number];

function formatDate(value: string) {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Europe/Moscow",
  }).format(new Date(value));
}

function markerColor(place: number) {
  if (place === 1) return "#f0d38a";
  if (place === 2) return "#cbd5e1";
  if (place === 3) return "#d89b6a";
  return "#5ec7a0";
}

function smoothPath(points: Array<{ x: number; y: number }>) {
  if (points.length < 2) return "";
  let path = `M ${points[0].x} ${points[0].y}`;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    const midX = (previous.x + current.x) / 2;
    path += ` C ${midX} ${previous.y} ${midX} ${current.y} ${current.x} ${current.y}`;
  }
  return path;
}

export function TournamentPerformanceChart({ playerId }: { playerId: string }) {
  const [payload, setPayload] = useState<PerformancePayload | null>(null);
  const [period, setPeriod] = useState<Period>(10);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/players/${encodeURIComponent(playerId)}/performance?limit=100`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Не удалось загрузить результаты");
        return (await response.json()) as PerformancePayload;
      })
      .then((data) => {
        if (!cancelled) setPayload(data);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [playerId]);

  const visibleResults = useMemo(
    () => (payload?.results ?? []).slice(0, period).reverse(),
    [payload, period]
  );
  const selected = visibleResults.find((result) => result.tournament_id === selectedId) ?? visibleResults.at(-1) ?? null;

  const graph = useMemo(() => {
    if (visibleResults.length === 0) return { points: [], path: "", max: 0, width: 400 };
    // Keep ten results compact. At larger ranges, give each result its own
    // horizontal space so a finger can scroll to and select any tournament.
    const width = visibleResults.length > 10 ? Math.max(400, visibleResults.length * 18 + 24) : 400;
    const displayedMax = Math.max(0, ...visibleResults.map((item) => item.rating_points));
    const scaleMax = Math.max(1, displayedMax);
    const xStart = 12;
    const xEnd = width - 12;
    const yTop = 12;
    const yBottom = 122;
    const points = visibleResults.map((item, index) => ({
      item,
      x: visibleResults.length === 1 ? width / 2 : xStart + ((xEnd - xStart) * index) / (visibleResults.length - 1),
      y: yBottom - ((yBottom - yTop) * item.rating_points) / scaleMax,
    }));
    return { points, path: smoothPath(points), max: displayedMax, width };
  }, [visibleResults]);

  const selectedPoint = graph.points.find((point) => point.item.tournament_id === selected?.tournament_id) ?? null;

  function selectNearestPoint(clientX: number, svg: SVGSVGElement) {
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || graph.points.length === 0) return;
    const x = ((clientX - rect.left) / rect.width) * graph.width;
    let nearest = graph.points[0];
    for (const point of graph.points.slice(1)) {
      if (Math.abs(point.x - x) < Math.abs(nearest.x - x)) nearest = point;
    }
    setSelectedId(nearest.item.tournament_id);
  }

  function handleGraphPointerUp(event: PointerEvent<SVGSVGElement>) {
    selectNearestPoint(event.clientX, event.currentTarget);
  }

  function handleGraphKeyDown(event: KeyboardEvent<SVGSVGElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const currentIndex = graph.points.findIndex((point) => point.item.tournament_id === selected?.tournament_id);
    const nextIndex = Math.max(0, Math.min(graph.points.length - 1, (currentIndex < 0 ? graph.points.length - 1 : currentIndex) + (event.key === "ArrowRight" ? 1 : -1)));
    const next = graph.points[nextIndex];
    if (!next) return;
    setSelectedId(next.item.tournament_id);
    const scroller = scrollContainerRef.current;
    if (scroller && graph.width > scroller.clientWidth && typeof scroller.scrollTo === "function") {
      const maxScroll = scroller.scrollWidth - scroller.clientWidth;
      scroller.scrollTo({ left: Math.max(0, Math.min(maxScroll, next.x - scroller.clientWidth / 2)), behavior: "smooth" });
    }
  }

  return (
    <ContentCard className="overflow-hidden p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-white">Результаты по турнирам</h2>
          <p className="mt-1 text-xs text-white/45">Точные рейтинговые очки · за всё время</p>
        </div>
        <div className="flex shrink-0 rounded-full border border-white/10 bg-black/20 p-0.5" aria-label="Период графика">
          {PERIODS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={period === value}
              onClick={() => { setSelectedId(null); setPeriod(value); }}
              className={`min-h-8 min-w-9 rounded-full px-2 text-[11px] font-semibold transition ${
                period === value ? "bg-[#d5b867] text-[#11140f]" : "text-white/55 hover:text-white"
              }`}
            >
              {value}
            </button>
          ))}
        </div>
      </div>

      {loading ? <p className="py-10 text-center text-sm text-white/45">Загружаем результаты…</p> : null}
      {!loading && error ? <p className="py-8 text-center text-sm text-white/50">Не удалось загрузить результаты</p> : null}
      {!loading && !error && visibleResults.length === 0 ? (
        <p className="py-8 text-center text-sm text-white/50">Пока нет завершённых турниров</p>
      ) : null}

      {!loading && !error && visibleResults.length > 0 ? (
        <>
          <div className="mt-4 w-full overflow-hidden rounded-xl border border-white/[0.06] bg-[#07100c]/65 pt-2">
            <div
              ref={scrollContainerRef}
              data-testid="performance-chart-scroll"
              className="w-full overflow-x-auto overscroll-x-contain touch-pan-x"
            >
            <svg
              viewBox={`0 0 ${graph.width} 148`}
              role="listbox"
              tabIndex={0}
              aria-label={`Рейтинговые очки за последние ${visibleResults.length} турниров. Выбран: ${selected?.tournament_title ?? "нет"}. Используйте стрелки влево и вправо, чтобы выбрать результат.`}
              aria-activedescendant={selected ? `performance-result-${selected.tournament_id}` : undefined}
              onPointerUp={handleGraphPointerUp}
              onClick={(event) => selectNearestPoint(event.clientX, event.currentTarget)}
              onKeyDown={handleGraphKeyDown}
              style={{ width: graph.width > 400 ? `${graph.width}px` : "100%", minWidth: graph.width > 400 ? `${graph.width}px` : "100%" }}
              className="block h-[142px] overflow-visible outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#f0d38a]"
            >
              <line x1="10" y1="122" x2={graph.width - 10} y2="122" stroke="rgba(255,255,255,.16)" strokeWidth="1" />
              <text x="10" y="139" fill="rgba(255,255,255,.38)" fontSize="10">0</text>
              <text x={graph.width - 10} y="139" textAnchor="end" fill="rgba(255,255,255,.38)" fontSize="10">{graph.max} очков</text>
              {graph.path ? <path d={graph.path} fill="none" stroke="#75b89b" strokeOpacity=".72" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /> : null}
              {selectedPoint ? <line x1={selectedPoint.x} x2={selectedPoint.x} y1="12" y2="122" stroke="#f0d38a" strokeOpacity=".38" strokeWidth="1" strokeDasharray="3 4" /> : null}
              {graph.points.map(({ item, x, y }) => (
                <g
                  key={item.tournament_id}
                  id={`performance-result-${item.tournament_id}`}
                  role="option"
                  aria-label={`${item.tournament_title}, ${formatDate(item.tournament_start_at)}, место ${item.place}, ${item.rating_points} очков`}
                  aria-selected={selected?.tournament_id === item.tournament_id}
                >
                  <circle cx={x} cy={y} r={selected?.tournament_id === item.tournament_id ? "6" : "3.4"} fill={markerColor(item.place)} stroke={selected?.tournament_id === item.tournament_id ? "#f0d38a" : "#07100c"} strokeWidth={selected?.tournament_id === item.tournament_id ? "2" : "1.2"} />
                </g>
              ))}
            </svg>
            </div>
          </div>
          {visibleResults.length > 10 ? <p className="mt-1 px-2 text-[10px] text-white/30">Прокрутите график и коснитесь точки, чтобы выбрать турнир</p> : null}

          {selected ? (
            <div className="mt-3 rounded-xl border border-[#d5b867]/15 bg-[#d5b867]/[0.045] p-3" data-testid="selected-tournament-result">
              <p className="break-words text-sm font-semibold text-white">{selected.tournament_title}</p>
              <p className="mt-0.5 text-xs text-white/45">{formatDate(selected.tournament_start_at)}</p>
              <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                <div><p className="text-white/40">Место</p><p className="mt-0.5 font-semibold text-white">{selected.place}</p></div>
                <div><p className="text-white/40">Участники</p><p className="mt-0.5 font-semibold text-white">{selected.participant_count > 0 ? selected.participant_count : "—"}</p></div>
                <div><p className="text-white/40">Очки</p><p className="mt-0.5 font-semibold text-[#f0d38a]">{selected.rating_points}</p></div>
              </div>
            </div>
          ) : null}

          <div className="mt-3 grid grid-cols-3 gap-2 border-t border-white/[0.06] pt-3" aria-label="Показатели по всей истории">
            <Metric label="Среднее место" value={payload?.summary.average_place == null ? "—" : String(payload.summary.average_place)} />
            <Metric label="Лучшее место" value={payload?.summary.best_place == null ? "—" : String(payload.summary.best_place)} />
            <Metric label="Серия TOP-10" value={payload?.summary.tournament_count ? String(payload.summary.longest_top10_streak) : "—"} />
          </div>
          <p className="mt-2 text-[10px] text-white/30">Показатели ниже рассчитаны по всем завершённым турнирам.</p>
        </>
      ) : null}
    </ContentCard>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 text-center">
      <p className="truncate text-[10px] leading-4 text-white/40">{label}</p>
      <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#f0d38a]">{value}</p>
    </div>
  );
}
