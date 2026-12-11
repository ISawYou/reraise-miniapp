"use client";

import { useState } from "react";
import styles from "./visual-audit-preview.module.css";

export type PreviewScreenName = "home" | "profile" | "trophies" | "achievements";
type Direction = "club" | "competitive" | "minimal";

const directionCopy: Record<Direction, { name: string; note: string; accent: string }> = {
  club: { name: "Premium dark sports club", note: "Сукно, металл, клубная глубина", accent: "Клуб" },
  competitive: { name: "Modern competitive profile", note: "Ранг, форма, матчевый ритм", accent: "Матч" },
  minimal: { name: "Minimal clean dark", note: "Тихая иерархия и воздух", accent: "Фокус" },
};

const screenCopy: Record<PreviewScreenName, { label: string; title: string }> = {
  home: { label: "A", title: "Главная" },
  profile: { label: "B", title: "Профиль" },
  trophies: { label: "C", title: "Трофеи" },
  achievements: { label: "D", title: "Достижения" },
};

const trophyFixtures = [
  { key: "pineapple", name: "Crazy Pineapple", asset: "/tournament-assets/pineapple.png", wins: 3, meta: "3 победы" },
  { key: "bomb-pot", name: "Bomb Pot", asset: "/tournament-assets/bomb-pot.png", wins: 1, meta: "1 победа" },
  { key: "omaha", name: "Omaha Mix", asset: "/tournament-assets/omaha-holdem-mix.png", wins: 2, meta: "2 победы" },
  { key: "pko", name: "Progressive KO", asset: "/tournament-assets/progressive-knockout.png", wins: 4, meta: "4 победы" },
  { key: "main", name: "Main Event", asset: "/tournament-assets/free-roll.png", wins: 1, meta: "Особый трофей", special: "MAIN EVENT" },
  { key: "championship", name: "Winter Championship", asset: "/tournament-assets/boost-rating.png", wins: 1, meta: "Сезонный финал", special: "CHAMPIONSHIP" },
];

function Icon({ name }: { name: "home" | "cards" | "academy" | "profile" | "arrow" | "lock" | "spark" }) {
  const paths = {
    home: <><path d="m3 11 9-8 9 8" /><path d="M5.5 9.5V21h13V9.5" /><path d="M9.5 21v-6h5v6" /></>,
    cards: <><rect x="4" y="4" width="11" height="15" rx="2" /><path d="m9 7 6 3" /><path d="m9 17 10-5a2 2 0 0 0 1-2.6l-2-4" /></>,
    academy: <><path d="M3 8.5 12 4l9 4.5-9 4.5Z" /><path d="M6 11.5V17c3 2 9 2 12 0v-5.5" /></>,
    profile: <><circle cx="12" cy="8" r="3.5" /><path d="M5 21a7 7 0 0 1 14 0" /></>,
    arrow: <><path d="M4 12h15" /><path d="m14 7 5 5-5 5" /></>,
    lock: <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></>,
    spark: <><path d="m12 2 1.8 7.2L21 11l-7.2 1.8L12 20l-1.8-7.2L3 11l7.2-1.8Z" /></>,
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

function Avatar({ hat }: { hat: boolean }) {
  return <div className={styles.avatarWrap} data-testid="visual-audit-avatar">
    <div className={styles.avatar}>ЛК</div>
    {hat ? <span className={styles.santaHat} aria-hidden="true" data-testid="visual-audit-santa-hat"><i className={styles.hatTrim} /><i className={styles.hatPompom} /></span> : null}
  </div>;
}

function BottomNav({ active = "home" }: { active?: "home" | "profile" }) {
  return <nav className={styles.bottomNav} aria-label="Основная навигация">
    <span className={active === "home" ? styles.navActive : ""}><Icon name="home" /><small>Главная</small></span>
    <span><Icon name="cards" /><small>Турниры</small></span>
    <span><Icon name="academy" /><small>Академия</small></span>
    <span className={active === "profile" ? styles.navActive : ""}><Icon name="profile" /><small>Профиль</small></span>
  </nav>;
}

function Header({ title, eyebrow, hat, direction }: { title: string; eyebrow: string; hat: boolean; direction: Direction }) {
  return <header className={styles.profileHeader}>
    <Avatar hat={hat} />
    <div className={styles.profileName}><small>RERAISE · {directionCopy[direction].accent}</small><h2>{title}</h2><p>{eyebrow}</p></div>
    <span className={styles.rank}>#7</span>
  </header>;
}

function TrophyMiniRow() {
  return <div className={styles.trophyMiniRow} aria-label="Последние трофеи">
    {trophyFixtures.slice(0, 3).map((trophy) => <div key={trophy.key} className={styles.trophyMini}><img src={trophy.asset} alt="" /><span>{trophy.wins}</span></div>)}
    <div className={styles.trophyMiniMore}>+4</div>
  </div>;
}

function HomeScreen({ direction, winter }: { direction: Direction; winter: boolean }) {
  return <div className={styles.screenBody}>
    {winter ? <div className={styles.winterBanner} data-testid="winter-banner"><span><Icon name="spark" /></span><div><b>Зимний рейд</b><small>Тёплый стол. Холодная голова.</small></div><strong>06—31 ДЕК</strong></div> : null}
    <Header title="Лев Кузнецов" eyebrow="Рейтинг сезона · 1 842" hat={winter} direction={direction} />
    <section className={styles.homeHero}><div className={styles.heroCopy}><small>БЛИЖАЙШИЙ ТУРНИР · CRAZY PINEAPPLE</small><h1>Ананасовый вечер</h1><p>Сегодня · 19:00 · 42 игрока</p><button type="button">Зарегистрироваться <Icon name="arrow" /></button></div><img className={styles.heroArtwork} src="/tournament-assets/pineapple.png" alt="" data-asset="pineapple" /></section>
    <div className={styles.statRibbon}><div><b>28</b><small>турниров</small></div><div><b>6</b><small>побед</small></div><div><b>71%</b><small>форма</small></div><div><b>1 842</b><small>рейтинг</small></div></div>
    <section className={styles.contentSection}><div className={styles.sectionTitle}><h3>Последний результат</h3><span>Все <Icon name="arrow" /></span></div><div className={styles.resultRow}><span className={`${styles.medal} ${styles.gold}`}>1</span><div><b>Friday Phoenix</b><small>28 игроков · 06 декабря</small></div><strong>+320</strong></div></section>
    <section className={styles.contentSection}><div className={styles.sectionTitle}><h3>Коллекция трофеев</h3><span>Открыть <Icon name="arrow" /></span></div><TrophyMiniRow /></section><BottomNav />
  </div>;
}

function ProfileScreen({ direction, winter }: { direction: Direction; winter: boolean }) {
  return <div className={styles.screenBody}>
    <div className={styles.profileTopLine}><span>ПРОФИЛЬ ИГРОКА</span><button type="button">Подписаться</button></div><Header title="Лев Кузнецов" eyebrow="В клубе с 2024 года · Москва" hat={winter} direction={direction} />
    <div className={styles.profileRankCard}><div><small>ТЕКУЩАЯ ФОРМА</small><b>Серия из 4 ITM</b><p>Лучший результат за 30 дней</p></div><strong>+18%</strong></div>
    <div className={styles.statRibbon}><div><b>#7</b><small>место сезона</small></div><div><b>1 842</b><small>очки</small></div><div><b>6</b><small>побед</small></div></div>
    <section className={styles.contentSection}><div className={styles.sectionTitle}><h3>Трофеи форматов</h3><span>Все 7 <Icon name="arrow" /></span></div><TrophyMiniRow /></section><section className={styles.contentSection}><div className={styles.sectionTitle}><h3>Последняя форма</h3><span>Результаты <Icon name="arrow" /></span></div><div className={styles.resultStack}><div className={styles.resultRow}><span className={`${styles.medal} ${styles.gold}`}>1</span><div><b>Friday Phoenix</b><small>06 дек · Crazy Pineapple</small></div><strong>+320</strong></div><div className={styles.resultRow}><span className={`${styles.medal} ${styles.silver}`}>3</span><div><b>Night Bomb Pot</b><small>29 ноя · Bomb Pot</small></div><strong>+110</strong></div></div></section><BottomNav active="profile" />
  </div>;
}

function TrophyCollectionScreen() {
  return <div className={styles.screenBody}><div className={styles.backLine}>← <span>Профиль</span></div><div className={styles.pageTitle}><small>КОЛЛЕКЦИЯ ИГРОКА</small><h1>Трофеи форматов</h1><p>Каждый формат — отдельная история побед.</p></div><div className={styles.trophyGrid}>{trophyFixtures.map((trophy) => <button type="button" className={`${styles.trophyCard} ${trophy.special ? styles.specialTrophy : ""}`} key={trophy.key}><div className={styles.trophyArt}><img src={trophy.asset} alt="" data-asset={trophy.asset} /></div><div className={styles.trophyCardCopy}>{trophy.special ? <span className={styles.specialLabel}>{trophy.special}</span> : null}<b>{trophy.name}</b><small>{trophy.meta}</small></div><span className={styles.trophyCount}>{trophy.wins}</span></button>)}</div><section className={styles.detailCallout}><span className={styles.calloutIcon}>♛</span><div><b>Выберите трофей</b><p>Внутри — даты, названия турниров и путь к каждой победе.</p></div><Icon name="arrow" /></section><BottomNav active="profile" /></div>;
}

function AchievementsScreen() {
  return <div className={styles.screenBody}><div className={styles.backLine}>← <span>Профиль</span></div><div className={styles.pageTitle}><small>ПУТЬ ИГРОКА</small><h1>Достижения</h1><p>4 из 8 получено · прогресс сохраняется в истории клуба.</p></div><section className={styles.featuredAchievement}><div className={styles.achievementArt}><img src="/achievement-assets/medium/player-path.png" alt="" data-asset="player-path" /><img src="/achievement-assets/medium/gold.png" alt="" /></div><div><span className={styles.earnedLabel}>ПОЛУЧЕНО · GOLD</span><h2>Путь игрока</h2><p>740 / 1 000 рейтинговых очков</p><div className={styles.progress}><i /></div></div><Icon name="arrow" /></section><div className={styles.achievementGrid}><article className={styles.achievementCard}><div className={styles.achievementArtSmall}><img src="/achievement-assets/medium/terminator.png" alt="" /><img src="/achievement-assets/medium/silver.png" alt="" /></div><b>Терминатор</b><small>Серебро · 50 нокаутов</small><div className={styles.tierDots}><i /><i /><i className={styles.current} /><i /></div></article><article className={`${styles.achievementCard} ${styles.lockedAchievement}`}><div className={styles.lockedArt}><Icon name="lock" /></div><b>Флеш Рояль</b><small>Секретное достижение</small><div className={styles.lockedNote}>Откроется после подтверждения</div></article></div><section className={styles.detailCallout}><span className={styles.calloutIcon}><Icon name="spark" /></span><div><b>Как устроены уровни</b><p>Бронза → серебро → золото → алмаз. Пороговые правила не меняются.</p></div><Icon name="arrow" /></section><BottomNav active="profile" /></div>;
}

function PreviewPhone({ screen, direction, winter }: { screen: PreviewScreenName; direction: Direction; winter: boolean }) {
  return <div className={`${styles.phone} ${styles[direction]} ${styles[`screen-${screen}`]} ${winter ? styles.winter : ""}`} data-testid="visual-audit-screen"><div className={styles.phoneTop}><span>09:41</span><span>▮▮▮ ◉</span></div>{screen === "home" ? <HomeScreen direction={direction} winter={winter} /> : null}{screen === "profile" ? <ProfileScreen direction={direction} winter={winter} /> : null}{screen === "trophies" ? <TrophyCollectionScreen /> : null}{screen === "achievements" ? <AchievementsScreen /> : null}</div>;
}

export function VisualAuditPreview({ initialScreen = "home", initialWinter = true }: { initialScreen?: PreviewScreenName; initialWinter?: boolean }) {
  const [direction, setDirection] = useState<Direction>("club");
  const [screen, setScreen] = useState<PreviewScreenName>(initialScreen);
  const [winter, setWinter] = useState(initialWinter);
  const copy = directionCopy[direction];
  return <main className={styles.audit} data-testid="visual-audit-root"><div className={styles.auditHeader}><div><p className={styles.eyebrow}>RERAISE VISUAL 2.0 · LOCAL PREVIEW</p><h1>RERAISE player identity.</h1><p className={styles.lead}>Четыре независимых экрана на одной визуальной системе: клубная глубина, спортивная иерархия и чистая информация.</p></div><label className={styles.toggle}><input type="checkbox" checked={winter} onChange={(event) => setWinter(event.target.checked)} /><span />Зимняя редакция</label></div><div className={styles.screenTabs} role="tablist" aria-label="Preview screens" data-testid="visual-audit-screen-nav">{(Object.keys(screenCopy) as PreviewScreenName[]).map((key) => <button key={key} type="button" role="tab" aria-selected={screen === key} className={screen === key ? styles.selected : ""} onClick={() => setScreen(key)}><b>{screenCopy[key].label}</b><span>{screenCopy[key].title}</span></button>)}</div><div className={styles.directionTabs} role="tablist" aria-label="Visual directions">{(Object.keys(directionCopy) as Direction[]).map((key) => <button key={key} type="button" className={direction === key ? styles.selected : ""} onClick={() => setDirection(key)} role="tab" aria-selected={direction === key}><b>0{Object.keys(directionCopy).indexOf(key) + 1}</b><span>{directionCopy[key].name}</span><small>{directionCopy[key].note}</small></button>)}</div><div className={styles.stage}><PreviewPhone screen={screen} direction={direction} winter={winter} /><aside><p className={styles.eyebrow}>OWNER REVIEW · {screenCopy[screen].label}</p><h2>{screenCopy[screen].title}</h2><p>{copy.name}: {copy.note}. Трофейная система использует format-specific artwork и сохраняет смысл результата без generic currency.</p><dl><div><dt>Зимний слой</dt><dd>{winter ? "включён" : "выключен"}</dd></div><div><dt>Avatar source</dt><dd>не изменяется</dd></div><div><dt>Режим</dt><dd>synthetic fixture</dd></div></dl><p className={styles.disclaimer}>Preview-only route: не вызывает API, не пишет данные и закрыт в production build. Переключите экран и winter toggle для before/after review.</p></aside></div></main>;
}
