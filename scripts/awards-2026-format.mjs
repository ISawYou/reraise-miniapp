#!/usr/bin/env node
import fs from "node:fs";

const input = process.argv[2];
if (!input) throw new Error("Usage: node scripts/awards-2026-format.mjs <report.json>");
const report = JSON.parse(fs.readFileSync(input, "utf8"));
const n = (value) => value == null ? "—" : new Intl.NumberFormat("ru-RU").format(value);
const safe = (value) => String(value ?? "—").replaceAll("|", "\\|").replaceAll("\n", " ");
const percent = (value) => value == null ? "—" : `${n(value)}%`;
const formatNames = {
  classic: "Classic", phoenix: "Phoenix", deep_stack: "Deep Stack", bounty: "Bounty",
  boss_bounty: "Boss Bounty", win_the_button: "Win The Button", mystery_bounty: "Mystery Bounty",
  progressive_knockout: "Progressive Knockout", qualification_final: "Финал квалификации",
  omaha_holdem_mix: "Omaha / Hold'em Mix", crazy_pineapple: "Crazy Pineapple",
  bomb_pot: "Bomb Pot", boost_rating: "Boost Rating", free_roll: "Free Roll",
};
const table = (headers, rows) => [
  `| ${headers.join(" | ")} |`,
  `| ${headers.map(() => "---").join(" | ")} |`,
  ...rows.map((row) => `| ${row.map(safe).join(" | ")} |`),
].join("\n");
const d = report.club ?? {};
const quality = report.dataQuality ?? {};
const nominationLabels = {
  champion: ["Чемпион года", "побед"],
  hunter: ["Охотник года", "подтверждённых KO-кредитов"],
  universal: ["Универсал года", "разных форматов с победой"],
  loyal: ["Самый преданный игрок", "фактических участий"],
  podiums: ["Король подиумов", "TOP-3"],
};
const out = [];
out.push("# RERAISE AWARDS 2026 — production read-only snapshot");
out.push("");
out.push(`**Точный срез:** ${report.snapshotMoscow} МСК. Границы периода: ${report.period?.start}–${report.period?.endExclusive} (правая граница не включается), ${report.period?.timezone}.`);
out.push("**Источник:** канонический production PostgreSQL; одна транзакция REPEATABLE READ, READ ONLY. Данные не изменялись.");
out.push("");
out.push("## Статистика клуба");
out.push("");
out.push(table(["Показатель", "Значение"], [
  ["Турниры завершены", n(d.completed_tournaments)],
  ["Финалы квалификаций (включены в число турниров)", n(d.qualification_finals)],
  ["Зарегистрированные account rows всего", n(d.account_rows_total)],
  ["Account rows, созданные в 2026", n(d.account_rows_created_2026)],
  ["Канонические аккаунты после разрешения merge", n(d.canonical_accounts)],
  ["Уникальные фактически игравшие", n(d.unique_players)],
  ["Участия игрок-турнир", n(d.factual_participations)],
  ["Записанные total entries (не равно числу уникальных игроков)", n(d.recorded_total_entries)],
  ["Записанные повторные входы (total entries минус первый вход)", n(d.recorded_reentries)],
  ["Записанные Add-on", n(d.recorded_addons)],
  ["Уникальные победители", n(d.unique_winners)],
  ["Подтверждённые KO: обычные + отдельные Boss KO + PKO non-void events", n(d.confirmed_ko_events)],
  ["  └ обычные KO result credits, без Boss KO и PKO", n(d.standard_recorded_ko_credits)],
  ["  └ отдельные Boss KO result credits", n(d.boss_recorded_ko_credits)],
  ["  └ PKO non-void knockout events (одно событие — один выбывший)", n(d.pko_nonvoid_ko_events)],
  ["  └ Boss counter отдельно также учтён в KO итого (не дублирует ordinary KO)", n(d.boss_specific_counter_separate)],
  ["Средняя посещаемость завершённого турнира", d.average_attendance ?? "—"],
]));
out.push("");
out.push("`Boss KO` — отдельный непересекающийся счётчик выбиваний и включён в общее число подтверждённых KO ровно один раз. Для PKO клубный итог считает каждый non-void ledger event (одно выбывшее место); персональный Hunter-показатель считает каждого уникального получателя события, включая участников split KO. Bounty points в KO-счётчик не входят.");
out.push("");
out.push("## Посещаемость по месяцам");
out.push("");
out.push(table(["Месяц (МСК)", "Турниров", "Участий", "Среднее на турнир"], (report.monthly ?? []).map((x) => [x.month, n(x.tournaments), n(x.participations), x.averageAttendance ?? "—"])));
out.push("");
out.push("## Форматы и самый массовый турнир");
out.push("");
out.push(table(["Формат", "Турниров", "Участий", "Среднее поле", "Максимальное поле"], (report.formats ?? []).map((x) => [x.format, n(x.tournaments), n(x.participations), x.averageAttendance ?? "—", n(x.largestField)])));
out.push("");
const largest = report.largestTournaments ?? [];
out.push(largest.length ? table(["Турнир", "Дата МСК", "Формат", "Фактических игроков"], largest.map((x) => [x.title, x.dateMoscow, x.format, n(x.players)])) : "Нет завершённых турниров в периоде.");
out.push("");
out.push("## Рекорды клуба");
out.push("");
const highestKos = report.records?.highestPlayerKos ?? [];
const highestEntries = report.records?.highestRecordedEntries ?? [];
out.push(table(["Рекорд", "Значение"], [
  ["Максимум KO-кредитов одного игрока за год", highestKos.length ? `${n(highestKos[0].kos)} — ${highestKos.map((x) => x.nickname).join(", ")}` : "—"],
  ["Максимум записанных total entries в турнире", highestEntries.length ? `${n(highestEntries[0].entries)} — ${highestEntries.map((x) => x.title).join(", ")}` : "—"],
]));
out.push("");
out.push("## Номинации");
out.push("");
for (const [key, [title, metricLabel]] of Object.entries(nominationLabels)) {
  out.push(`### ${title}`);
  out.push("");
  const rows = report.nominations?.[key] ?? [];
  out.push(rows.length
    ? table(["Ранг", "Ник", "Сыграно", "Победы", metricLabel, "Проверка аккаунта"], rows.map((x) => [x.rank, x.nickname, n(x.played), n(x.wins), n(x.metric), (x.reviewFlags ?? []).join("; ") || "—"]))
    : "Нет подтверждённых кандидатов с положительным показателем.");
  out.push("");
}
out.push("### Король финальных столов");
out.push("");
out.push(report.nominations?.finalTables?.available
  ? "Источник финальных столов подтверждён; данные включены в приложенную таблицу."
  : `**Недоступно:** ${report.nominations?.finalTables?.reason ?? "нет подтверждённого источника"}`);
out.push("");
out.push("## Эффективность игроков (не менее 20 турниров)");
out.push("");
const efficiency = report.efficiency ?? {};
out.push(`В порог вошли ${n(efficiency.eligiblePlayerCount ?? 0)} игроков без конфликтов дублирующихся результатов.`);
out.push("");
out.push("### TOP-15 по проценту побед");
out.push("");
out.push((efficiency.winRateTop15 ?? []).length
  ? table(["#", "Ник", "Турниров", "Побед", "TOP-3", "Win Rate", "Podium Rate"], efficiency.winRateTop15.map((x) => [x.rank, x.nickname, n(x.played), n(x.wins), n(x.podiums), percent(x.win_rate), percent(x.podium_rate)]))
  : "Нет игроков с 20 подтверждёнными участиями.");
out.push("");
out.push("### TOP-15 по проценту TOP-3");
out.push("");
out.push((efficiency.podiumRateTop15 ?? []).length
  ? table(["#", "Ник", "Турниров", "Побед", "TOP-3", "Win Rate", "Podium Rate"], efficiency.podiumRateTop15.map((x) => [x.rank, x.nickname, n(x.played), n(x.wins), n(x.podiums), percent(x.win_rate), percent(x.podium_rate)]))
  : "Нет игроков с 20 подтверждёнными участиями.");
out.push("");
out.push("## Победы выбранных игроков по форматам");
out.push("");
for (const player of report.namedPlayerWins ?? []) {
  out.push(`### ${safe(player.requestedNickname)}`);
  out.push("");
  if (!player.available) {
    out.push(`**Недоступно:** ${player.reason ?? "канонический аккаунт не подтверждён"}`);
  } else {
    const rows = (player.winningFormats ?? []).map((format) => [
      formatNames[format.format] ?? format.format,
      n(format.wins),
      (format.tournaments ?? []).map((tournament) => `${tournament.title} — ${tournament.dateMoscow}`).join("; "),
    ]);
    out.push(rows.length
      ? table(["Формат", "Побед", "Выигранные турниры (дата МСК)"], rows)
      : "Подтверждённых побед в периоде нет.");
  }
  out.push("");
}
out.push("## Финалы квалификаций и Main Event");
out.push("");
const specialEvents = report.specialEvents ?? {};
for (const [label, events] of [["Финалы квалификаций", specialEvents.qualificationFinals ?? []], ["Main Event", specialEvents.mainEvents ?? []]]) {
  out.push(`### ${label}`);
  out.push("");
  if (!events.length) out.push("В канонических завершённых турнирах 2026 года не найдено.");
  for (const event of events) {
    out.push(`**${safe(event.title)} — ${event.dateMoscow} МСК**`);
    out.push("");
    out.push(table(["Место", "Ник"], (event.results ?? []).map((x) => [x.place ?? "—", x.nickname])));
    out.push("");
  }
}
out.push("## TOP-30 активных игроков для голосования сообщества");
out.push("");
out.push(table(["#", "Ник", "Сыграно", "Победы", "Первое участие", "Последнее участие", "Проверка аккаунта"], (report.activeTop30 ?? []).map((x, i) => [i + 1, x.nickname, n(x.played), x.wins == null ? "спорные строки — победы не показаны" : n(x.wins), x.firstPlayedMoscow, x.lastPlayedMoscow, (x.reviewFlags ?? []).join("; ") || "—"])));
out.push("");
out.push("## Дилеры");
out.push("");
out.push((report.dealers ?? []).length
  ? table(["Дилер", "Профиль активен", "Смен в 2026", "Турниров по сохранённой связи", "Первая смена", "Последняя смена", "Записано часов", "Открытых смен", "Проверка"], report.dealers.map((x) => [x.nickname, x.currentlyActive ? "да" : "нет", n(x.shifts2026), n(x.linkedTournaments2026), x.firstShiftMoscow ?? "—", x.lastShiftMoscow ?? "—", x.recordedWorkedHours, n(x.openShifts2026), (x.reviewFlags ?? []).join("; ") || "—"]))
  : "Нет активных дилерских профилей с подтверждёнными данными.");
out.push("");
out.push("## Проверки достоверности и ограничения");
out.push("");
out.push(table(["Проверка", "Количество"], [
  ["Строк результатов, принятых как фактическое участие", n(quality.participation_result_rows)],
  ["Дубликатов canonical player × tournament после merge", n(quality.duplicate_canonical_player_tournaments)],
  ["Игроков с конфликтом дублей; исключены из номинаций", n(quality.players_with_duplicate_result_identity)],
  ["Завершённых турниров без строк results", n(d.completed_without_results)],
  ["Явно arrived=false result rows (неявки не засчитаны)", n(quality.arrived_false_result_rows)],
  ["Исторических строк с arrived=NULL, признанных по положительным rating_points", n(quality.legacy_participation_fallback_rows)],
  ["Неопределённых старых строк участия (NULL arrival, нулевой/отрицательный rating)", n(quality.unresolved_legacy_attendance_rows)],
  ["Неразрешённых/cyclic account merge chains", n(quality.unresolved_merge_chains)],
  ["Завершённых PKO без ledger", n(quality.completed_pko_without_ledger)],
  ["Завершённых PKO без активного finish event", n(quality.completed_pko_without_active_finish)],
  ["Не сопоставленных получателей PKO share с player", n(quality.pko_unresolved_recipient_rows)],
  ["Несовпадений solo KO в frozen result и ledger", n(quality.pko_solo_result_mismatches)],
  ["Участий у аккаунтов с ролью не player (нужна ручная проверка)", n(quality.staff_role_participation_rows)],
  ["Участий с test/demo-похожим ником (только флаг, не автоисключение)", n(quality.test_like_nickname_participation_rows)],
  ["Участий с записанным total entries < 1", n(d.participation_rows_with_entries_below_one)],
]));
out.push("");
if ((report.identityConflicts ?? []).length) out.push(`**Ники с дубликатами canonical-результатов для review:** ${report.identityConflicts.join(", ")}. Кандидатуры таких аккаунтов из номинаций исключены до разбирательства.`);
out.push("Финальный стол не выводится из места или предполагаемого размера стола. Контактные данные, внутренние UUID и платёжные данные в отчёт не включены.");
out.push("");
out.push("## Повторный запуск 30 декабря");
out.push("");
out.push("После последнего учитываемого турнира повторно запустить этот же workflow с `main`; период остаётся фиксированным за 2026 год. Сохранить artifact с точным `snapshotMoscow` из транзакции. Предыдущий artifact не считать окончательным после новых завершённых турниров.");
process.stdout.write(out.join("\n") + "\n");
