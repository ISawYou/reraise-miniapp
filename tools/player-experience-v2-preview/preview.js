const app = document.querySelector("#app");
const preview = document.querySelector("#preview");
const formats = ["classic", "bounty", "phoenix", "deep-stack", "boss-bounty", "win-the-button", "mystery-bounty", "crazy-pineapple", "bomb-pot", "boost-rating", "free-roll", "omaha-holdem-mix", "progressive-knockout"];
const labels = { classic: "Classic", bounty: "Bounty", phoenix: "Phoenix", "deep-stack": "Deep Stack", "boss-bounty": "Boss Bounty", "win-the-button": "Win The Button", "mystery-bounty": "Mystery Bounty", "crazy-pineapple": "Crazy Pineapple", "bomb-pot": "Bomb Pot", "boost-rating": "Main Event", "free-roll": "Free-roll", "omaha-holdem-mix": "Omaha / Hold’em Mix", "progressive-knockout": "Progressive Knockout" };
const stateData = {
  empty: { name: "Alex Newcomer", rating: "—", wins: 0, tournaments: 2, knockouts: 0, earned: [], achievements: [], rank: "Новый игрок" },
  newbie: { name: "Mira Ace", rating: "1 240", wins: 1, tournaments: 9, knockouts: 4, earned: ["classic"], achievements: ["in-game"], rank: "#86 клуба" },
  veteran: { name: "Viktor River", rating: "2 860", wins: 47, tournaments: 213, knockouts: 126, earned: ["classic", "bounty", "phoenix", "boost-rating", "progressive-knockout", "bomb-pot"], achievements: ["triumphator", "headhunter", "streak"], rank: "#4 клуба" },
};
let state = "veteran";
let concept = "card";
let screen = "home";
let selectedTrophies = [];
let selectedAchievements = [];
let selectedFormat = null;

const img = (slug, earned = true, extra = "") => `<span class="medal ${earned ? "earned" : "locked"} ${extra}"><img src="/assets/trophies/formats/${slug}.png" alt="${labels[slug] ?? slug}" loading="lazy">${earned ? "" : '<span class="lock" aria-label="Закрытая награда">⌑</span>'}</span>`;
const ach = (slug) => `<span class="achievement"><img src="/assets/achievement-assets/thumb/${slug}.png" alt="${slug}" loading="lazy"></span>`;
const getPlayer = () => stateData[state];
function featured() {
  const player = getPlayer();
  if (!player.earned.length && !player.achievements.length) return "<span class='quiet-empty'>Витрина наград появится после первых достижений</span>";
  const automatic = [...player.earned].sort((a, b) => {
    const victories = { classic: 12, bounty: 9, phoenix: 6, "boost-rating": 5, "progressive-knockout": 4, "bomb-pot": 3 };
    return (victories[b] ?? 0) - (victories[a] ?? 0) || formats.indexOf(a) - formats.indexOf(b);
  });
  const trophies = (selectedTrophies.length ? selectedTrophies : automatic).slice(0, 3);
  const achievements = (selectedAchievements.length ? selectedAchievements : player.achievements).slice(0, 2);
  return trophies.map((slug) => img(slug, true, "featured-medal")).join("") + achievements.slice(0, 3).map(ach).join("");
}
function identity(editable) {
  const player = getPlayer();
  return `<div class="identity"><div class="avatar" aria-label="Synthetic player avatar">${player.name.slice(0, 1)}</div><div class="identity-copy"><p class="eyebrow">${player.rank}</p><h1>${player.name}</h1><p class="handle">@${player.name.toLowerCase().replaceAll(" ", "_")}</p>${editable ? '<button class="text-action" data-action="edit-name">Изменить профиль</button>' : ""}</div></div>`;
}
function stat(label, value, highlight = false) { return `<div class="stat ${highlight ? "highlight" : ""}"><span>${label}</span><strong>${value}</strong></div>`; }
function trophyList() {
  const player = getPlayer();
  const unlocked = [...player.earned].sort((a, b) => {
    const winsA = a === "classic" ? 12 : a === "bounty" ? 9 : 6;
    const winsB = b === "classic" ? 12 : b === "bounty" ? 9 : 6;
    return winsB - winsA || formats.indexOf(a) - formats.indexOf(b);
  });
  return formats.map((slug) => ({ slug, earned: unlocked.includes(slug), count: unlocked.includes(slug) ? (slug === "classic" ? 12 : slug === "bounty" ? 9 : 6) : 0 })).sort((a, b) => Number(b.earned) - Number(a.earned) || (b.earned ? b.count - a.count : 0) || formats.indexOf(a.slug) - formats.indexOf(b.slug));
}
function home() {
  const player = getPlayer();
  const welcome = `<section class="welcome"><div><p class="eyebrow">ВАШ СЕЗОН В RERAISE</p><h2>Добро пожаловать, ${player.name.split(" ")[0]}</h2><p>${player.rank} · ${player.rating} рейтинга</p></div><div class="welcome-mark">♠</div><div class="mini-showcase">${featured()}</div></section>`;
  const tournament = `<section class="tournament-card"><div><p class="eyebrow">СЛЕДУЮЩИЙ ТУРНИР</p><h2>Texas Classic · сегодня, 19:00</h2><p>Регистрация открыта · 12 / 36 мест</p><button class="gold-button">Открыть турнир</button></div>${img("classic", true, "home-medal")}</section>`;
  return `<div class="phone-page home-page"><div class="phone-top"><span class="brand-mark">R</span><span>КЛУБНЫЙ СЕЗОН</span><button aria-label="Уведомления" class="icon-button">♧</button></div>${welcome}${tournament}<section class="quick-stats"><h2>Ваш результат</h2><div class="stat-grid">${stat("Рейтинг", player.rating, true)}${stat("Победы", player.wins)}${stat("Турниры", player.tournaments)}</div></section><section class="home-links"><a href="#collection" data-screen="collection">Коллекция трофеев <span>→</span></a><a href="#own" data-screen="own">Ваш профиль <span>→</span></a></section><nav class="bottom-nav"><span class="current">Главная</span><span>Турниры</span><span>Академия</span><span>Профиль</span></nav></div>`;
}
function profile(publicView) {
  const player = getPlayer();
  const futureProgression = concept === "combined" ? '<section class="progression-slot" aria-label="Будущее место для прогрессии"><span class="eyebrow">ВОЗМОЖНОЕ РАЗВИТИЕ</span><p>Свободное место для уровня, если правила прогрессии будут утверждены.</p><span class="progression-empty" aria-hidden="true"></span></section>' : "";
  return `<div class="phone-page profile-page ${publicView ? "public-view" : "own-view"}"><div class="page-heading"><span>Профиль игрока</span>${publicView ? '<button class="icon-button" aria-label="Подписаться">＋</button>' : '<button class="exit-button">Выйти</button>'}</div><section class="profile-hero">${identity(!publicView)}<div class="hero-rule"></div><div class="stat-grid profile-stats">${stat("Рейтинг", player.rating, true)}${stat("Победы", player.wins)}${stat("Турниры", player.tournaments)}${stat("Нокауты", player.knockouts)}</div></section>${futureProgression}<section class="showcase-panel"><div class="section-title"><div><p class="eyebrow">ПЕРСОНАЛЬНАЯ ВИТРИНА</p><h2>Награды игрока</h2></div>${publicView ? "" : '<button class="text-action" data-screen="editor">Настроить</button>'}</div><div class="award-row">${featured()}</div></section><a class="collection-link" href="#collection" data-screen="collection"><span>Полная коллекция трофеев</span><span>13 форматов →</span></a><section class="profile-content"><article><span class="content-icon">✧</span><div><h2>Достижения</h2><p>${player.achievements.length} отмечено · ${state === "empty" ? "начните путь" : "все уровни отдельно"}</p></div><span>→</span></article><article><span class="content-icon">♜</span><div><h2>Последняя форма</h2><p>${player.tournaments} завершённых турниров</p></div><span>→</span></article></section>${!publicView ? '<nav class="bottom-nav"><span>Главная</span><span>Турниры</span><span>Академия</span><span class="current">Профиль</span></nav>' : ""}</div>`;
}
function collection() {
  const medals = trophyList();
  return `<div class="phone-page collection-page"><button class="back-button" data-screen="own">← Профиль</button><header class="collection-heading"><p class="eyebrow">КОЛЛЕКЦИЯ ИГРОКА</p><h1>Трофеи турниров</h1><p>${getPlayer().name}</p><strong>${getPlayer().wins} побед · 13 форматов</strong></header><div class="medal-grid">${medals.map(({ slug, earned, count }) => `<button class="medal-card ${earned ? "is-earned" : "is-locked"}" data-format="${slug}">${img(slug, earned)}<strong>${labels[slug]}</strong><span>${count} побед · ${earned ? `#${Math.max(1, formats.indexOf(slug) + 1)} в клубе` : "ещё не получена"}</span></button>`).join("")}</div></div>`;
}
function detail() {
  const medal = trophyList().find((item) => item.slug === selectedFormat) ?? trophyList().find((item) => item.earned) ?? { slug: "classic", earned: false, count: 0 };
  const leaders = [{ name: "Viktor River", wins: 12, id: "synthetic-viktor" }, { name: "Mira Ace", wins: 7, id: "synthetic-mira" }, { name: "Alex Newcomer", wins: 4, id: "synthetic-alex" }];
  return `<div class="phone-page detail-page"><button class="back-button" data-screen="collection">← Коллекция</button><section class="detail-hero"><p class="eyebrow">ТУРНИРНЫЙ ФОРМАТ</p>${img(medal.slug, medal.earned, "detail-medal")}<h1>${labels[medal.slug]}</h1><p>${medal.count} побед игрока · ${medal.earned ? "1-е место" : "закрыта"}</p></section><section class="detail-stats"><h2>Статистика формата</h2><div class="stat-grid">${stat("Место", medal.earned ? "#2" : "—", true)}${stat("Владельцы", "37")}${stat("Ваши победы", medal.count)}</div></section><section class="leader-list"><h2>Лидеры формата</h2>${leaders.map((leader, index) => `<a href="#profile" data-screen="public" data-state="${index === 0 ? "veteran" : index === 1 ? "newbie" : "empty"}"><span class="leader-rank">${index + 1}</span><span>${leader.name}</span><b>${leader.wins} побед</b><span>→</span></a>`).join("")}</section><section class="victory-history"><h2>Ваши победы</h2>${medal.earned ? '<a href="#event"><span>Texas Classic · клубный финал</span><time>14 декабря 2026</time><b>#1</b></a>' : '<p>Победы появятся здесь после завершённых турниров.</p>'}</section></div>`;
}
function editor() {
  const player = getPlayer();
  const availableMedals = player.earned;
  const availableAchievements = player.achievements;
  const achievementItems = availableAchievements.length
    ? `<div class="editor-grid">${availableAchievements.map((slug) => `<button class="editor-item ${selectedAchievements.includes(slug) ? "selected" : ""}" data-choice="achievement:${slug}" aria-pressed="${selectedAchievements.includes(slug)}">${ach(slug)}<span>${slug.replaceAll("-", " ")}</span><i>${selectedAchievements.includes(slug) ? "✓" : "+"}</i></button>`).join("")}</div>`
    : '<p class="quiet-empty">Полученных достижений пока нет.</p>';
  const trophyItems = availableMedals.length
    ? `<div class="editor-grid">${availableMedals.map((slug) => `<button class="editor-item ${selectedTrophies.includes(slug) ? "selected" : ""}" data-choice="trophy:${slug}" aria-pressed="${selectedTrophies.includes(slug)}">${img(slug, true)}<span>${labels[slug]}</span><i>${selectedTrophies.includes(slug) ? "✓" : "+"}</i></button>`).join("")}</div>`
    : '<p class="quiet-empty">Полученных трофеев пока нет.</p>';
  return `<div class="phone-page editor-page"><button class="back-button" data-screen="own">← Профиль</button><header><p class="eyebrow">НАСТРОЙКА ПРОФИЛЯ</p><h1>Ваша витрина</h1><p>Выберите до 3 достижений и до 3 трофеев.</p></header><section><div class="section-title"><h2>Достижения <span>${selectedAchievements.length}/3</span></h2><span>Ваш выбор сохранится в прототипе</span></div>${achievementItems}</section><section><div class="section-title"><h2>Трофеи <span>${selectedTrophies.length}/3</span></h2><span>Только полученные</span></div>${trophyItems}</section><p class="fallback-note"><b>Автоматическая витрина:</b> если трофеи не выбраны, покажем до трёх форматов с наибольшим количеством побед. При равенстве порядок фиксирован каталогом форматов.</p><button class="gold-button save-preview">Сохранить в прототипе</button></div>`;
}
function render() {
  app.dataset.concept = concept;
  app.dataset.state = state;
  const template = screen === "home" ? home() : screen === "own" ? profile(false) : screen === "public" ? profile(true) : screen === "collection" ? collection() : screen === "detail" ? detail() : editor();
  const direction = { card: "A · Premium Player Card", showcase: "B · Player Showcase", combined: "C · Combined" }[concept];
  const note = {
    card: ["Compact club identity", "A compact Home and profile card keeps player identity, rating and selected awards in a quick scan."],
    showcase: ["Personal player story", "A more expressive profile gives identity and earned collection a larger stage, with sports stats summarized separately."],
    combined: ["Compact Home · expressive profile", "Home uses the compact Premium Player Card. The profile uses a more expressive Player Showcase. Emerald, gold, typography and medal treatment stay shared."],
  }[concept];
  preview.innerHTML = `<div class="concept-caption"><span>${direction}</span><span>${screen.toUpperCase()} · ${state.toUpperCase()}</span></div><div class="concept-layout">${template}<aside class="desktop-notes"><p class="eyebrow">DESIGN NOTES</p><h2>${note[0]}</h2><p>${note[1]}</p><ul><li>One shared RERAISE emerald-and-gold visual system.</li><li>Personal trophy and achievement showcase remains selectable in prototype.</li><li>Future progression space has no level or XP value.</li><li>Existing production routes are untouched.</li></ul></aside></div>`;
  document.querySelectorAll("[data-concept]").forEach((button) => { if (button instanceof HTMLButtonElement) button.setAttribute("aria-pressed", String(button.dataset.concept === concept)); });
  document.querySelectorAll("[data-state]").forEach((button) => { if (button instanceof HTMLButtonElement) button.setAttribute("aria-pressed", String(button.dataset.state === state)); });
  document.querySelectorAll("[data-screen]").forEach((button) => { if (button instanceof HTMLButtonElement) button.setAttribute("aria-current", String(button.dataset.screen === screen ? "page" : "false")); });
}
document.addEventListener("click", (event) => {
  const target = event.target.closest("button, a");
  if (!target) return;
  if (target.dataset.concept) concept = target.dataset.concept;
  if (target.dataset.state) state = target.dataset.state;
  if (target.dataset.screen) screen = target.dataset.screen;
  if (target.dataset.format) { selectedFormat = target.dataset.format; screen = "detail"; }
  if (target.dataset.choice) {
    const [kind, slug] = target.dataset.choice.split(":");
    const list = kind === "trophy" ? selectedTrophies : selectedAchievements;
    const index = list.indexOf(slug);
    if (index >= 0) list.splice(index, 1);
    else if (list.length < 3) list.push(slug);
    else return;
  }
  if (target.classList.contains("save-preview")) screen = "own";
  if (target.dataset.action === "edit-name") screen = "editor";
  render();
});
render();
