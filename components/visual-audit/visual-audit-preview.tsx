"use client";

import { useState } from "react";
import styles from "./visual-audit-preview.module.css";

type Direction = "club" | "competitive" | "minimal";

const directionCopy: Record<Direction, { name: string; note: string; accent: string }> = {
  club: { name: "Premium dark sports club", note: "Тёмный клубный холл, тёплый металл, зелёный сукно", accent: "Клуб" },
  competitive: { name: "Modern competitive profile", note: "Спортивный профиль, крупные цифры, статус и форма", accent: "Матч" },
  minimal: { name: "Minimal clean dark", note: "Тихая иерархия, больше воздуха, один акцент", accent: "Фокус" },
};

function Avatar({ hat }: { hat: boolean }) {
  return (
    <div className={styles.avatarWrap}>
      {hat ? <span className={styles.santaHat} aria-hidden="true"><i /></span> : null}
      <div className={styles.avatar} aria-label="Синтетический аватар игрока">ЛК</div>
    </div>
  );
}

function BottomNav() {
  return <nav className={styles.bottomNav} aria-label="Основная навигация">
    <span className={styles.navActive}>⌂<small>Главная</small></span>
    <span>♠<small>Турниры</small></span>
    <span>▣<small>Академия</small></span>
    <span>◯<small>Профиль</small></span>
  </nav>;
}

function PreviewScreen({ direction, winter }: { direction: Direction; winter: boolean }) {
  const copy = directionCopy[direction];
  return <div className={`${styles.phone} ${styles[direction]} ${winter ? styles.winter : ""}`}>
    <div className={styles.phoneTop}><span>09:41</span><span>▮▮▮ ◉</span></div>
    {winter ? <div className={styles.winterGlow} aria-hidden="true" /> : null}
    <main className={styles.screenContent}>
      {winter ? <div className={styles.winterBanner}><span aria-hidden="true">✦</span><div><b>Зимний рейд</b><small>Тёплый стол. Холодная голова.</small></div><span aria-hidden="true">❄</span></div> : null}
      <header className={styles.profileHeader}>
        <Avatar hat={winter} />
        <div className={styles.profileName}><small>RERAISE · {copy.accent}</small><h2>Лев Кузнецов</h2><p>Рейтинг сезона <strong>1 842</strong></p></div>
        <span className={styles.rank}>#7</span>
      </header>

      <section className={styles.heroCard}>
        <div><small>БЛИЖАЙШИЙ ТУРНИР</small><h1>Winter Knockout</h1><p>Сегодня · 19:00 · 42 игрока</p></div>
        <div className={styles.heroArt}><img src="/tournament-assets/pineapple.png" alt="" /></div>
        <button type="button">Зарегистрироваться <span>→</span></button>
      </section>

      <section className={styles.statsGrid} aria-label="Статистика игрока">
        <div><b>28</b><small>турниров</small></div><div><b>6</b><small>побед</small></div><div><b>71%</b><small>форма</small></div>
      </section>

      <section className={styles.section}><div className={styles.sectionTitle}><h3>Последний результат</h3><span>Все →</span></div>
        <div className={styles.resultRow}><span className={`${styles.medal} ${styles.gold}`}>1</span><div><b>Friday Phoenix</b><small>28 игроков · 06 декабря</small></div><strong>+320</strong></div>
      </section>

      <section className={styles.section}><div className={styles.sectionTitle}><h3>Достижения</h3><span>4 / 8 →</span></div>
        <div className={styles.achievementRow}><img src="/achievement-assets/medium/gold.png" alt="" /><img src="/achievement-assets/medium/silver.png" alt="" /><img src="/achievement-assets/medium/bronze.png" alt="" /><div className={styles.achievementProgress}><b>Путь игрока</b><small>740 / 1 000 очков</small><i><em /></i></div></div>
      </section>
    </main>
    <BottomNav />
  </div>;
}

export function VisualAuditPreview() {
  const [direction, setDirection] = useState<Direction>("club");
  const [winter, setWinter] = useState(true);

  return <main className={styles.audit}>
    <div className={styles.auditHeader}>
      <div><p className={styles.eyebrow}>RERAISE VISUAL 2.0 · LOCAL PREVIEW</p><h1>Три направления одной системы</h1><p className={styles.lead}>Синтетический игрок и турнир. Переключатель зимнего слоя не меняет avatar source и не влияет на layout.</p></div>
      <label className={styles.toggle}><input type="checkbox" checked={winter} onChange={(event) => setWinter(event.target.checked)} /><span />Зимняя редакция</label>
    </div>
    <div className={styles.directionTabs} role="tablist" aria-label="Визуальные направления">
      {(Object.keys(directionCopy) as Direction[]).map((key) => <button key={key} type="button" className={direction === key ? styles.selected : ""} onClick={() => setDirection(key)} role="tab" aria-selected={direction === key}><b>0{Object.keys(directionCopy).indexOf(key) + 1}</b><span>{directionCopy[key].name}</span><small>{directionCopy[key].note}</small></button>)}
    </div>
    <div className={styles.stage}><PreviewScreen direction={direction} winter={winter} /><aside><p className={styles.eyebrow}>OWNER REVIEW</p><h2>{directionCopy[direction].name}</h2><p>Опорные решения: единый hero, читаемая форма игрока, медали в результатах, один primary action и компактная bottom navigation.</p><dl><div><dt>Зимний слой</dt><dd>{winter ? "включён" : "выключен"}</dd></div><div><dt>Avatar source</dt><dd>не изменяется</dd></div><div><dt>Motion</dt><dd>reduced-motion ready</dd></div></dl><p className={styles.disclaimer}>Это preview-стенд: он не подключён к данным, не вызывает API и не заменяет проверку реальных экранов.</p></aside></div>
  </main>;
}
