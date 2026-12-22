import { ADVENT_2026_DAYS, DEFAULT_ADVENT_2026_CONFIG, type Advent2026Config, type Advent2026Day, type Advent2026Gift, type Advent2026GiftType } from "@/config/advent-2026";

/** Planning prices only. They are conservative budget caps and require owner approval. */
export const ADVENT_2026_PLANNING_COSTS = {
  free_tea: 100,
  free_coffee: 150,
  free_soft_drink: 100,
  bar_discount_10: 200,
  bar_discount_20: 300,
  bar_discount_30: 500,
} as const satisfies Partial<Record<Advent2026GiftType, number>>;

export const ADVENT_2026_DAILY_BUDGET_CAP = 1_350;
export const ADVENT_2026_CAMPAIGN_BUDGET_CAP = 10_800;

const tournamentBenefits: Array<Pick<Advent2026Gift, "type" | "title" | "description" | "imageUrl">> = [
  { type: "stack_5000", title: "+5 000 фишек к стартовому стеку", description: "Черновик турнирного бонуса. Не действует, пока владелец не утвердит регламент, точный tournament ID и порядок применения.", imageUrl: "/advent/gifts/stack-5000.svg" },
  { type: "stack_10000", title: "+10 000 фишек к стартовому стеку", description: "Черновик турнирного бонуса. Не действует, пока владелец не утвердит регламент, точный tournament ID и порядок применения.", imageUrl: "/advent/gifts/stack-10000.svg" },
  { type: "free_entry", title: "Бесплатный первый вход", description: "Не привязан к турниру. Не действует до отдельного согласования условий и конкретного tournament ID.", imageUrl: "/advent/gifts/entry.svg" },
  { type: "free_reentry", title: "Бесплатный повторный вход", description: "Не привязан к турниру. Не действует до отдельного согласования числа re-entry, tournament ID и срока.", imageUrl: "/advent/gifts/reentry.svg" },
  { type: "free_addon", title: "Бесплатный add-on", description: "Не привязан к турниру. Не действует до проверки регламента и отдельного согласования.", imageUrl: "/advent/gifts/addon.svg" },
];

const ordinaryGifts: Array<Pick<Advent2026Gift, "type" | "title" | "description" | "imageUrl" | "estimatedCost" | "maxDiscount" | "weight">> = [
  { type: "free_tea", title: "Чай RERAISE", description: "Один чай в баре клуба. Покажите персональный код сотруднику; один раз, срок — 30 дней с открытия.", imageUrl: "/advent/gifts/tea.svg", estimatedCost: ADVENT_2026_PLANNING_COSTS.free_tea, maxDiscount: null, weight: 28 },
  { type: "free_coffee", title: "Кофейная пауза", description: "Один кофе в баре клуба. Покажите персональный код сотруднику; один раз, срок — 30 дней с открытия.", imageUrl: "/advent/gifts/coffee.svg", estimatedCost: ADVENT_2026_PLANNING_COSTS.free_coffee, maxDiscount: null, weight: 18 },
  { type: "free_soft_drink", title: "Освежающий напиток", description: "Один безалкогольный напиток из доступного клубного меню. Покажите персональный код сотруднику; один раз, срок — 30 дней.", imageUrl: "/advent/gifts/soft-drink.svg", estimatedCost: ADVENT_2026_PLANNING_COSTS.free_soft_drink, maxDiscount: null, weight: 18 },
  { type: "bar_discount_10", title: "Золотые 10%", description: "Скидка 10% на один чек бара, максимум 200 ₽. Один раз; алкоголь и уже акционные позиции не включаются. Срок — 30 дней.", imageUrl: "/advent/gifts/discount-10.svg", estimatedCost: ADVENT_2026_PLANNING_COSTS.bar_discount_10, maxDiscount: 200, weight: 18 },
  { type: "bar_discount_20", title: "Изумрудные 20%", description: "Скидка 20% на один чек бара, максимум 300 ₽. Один раз; алкоголь и уже акционные позиции не включаются. Срок — 30 дней.", imageUrl: "/advent/gifts/discount-20.svg", estimatedCost: ADVENT_2026_PLANNING_COSTS.bar_discount_20, maxDiscount: 300, weight: 12 },
  { type: "bar_discount_30", title: "Праздничные 30%", description: "Скидка 30% на один чек бара, максимум 500 ₽. Один раз; алкоголь и уже акционные позиции не включаются. Срок — 30 дней.", imageUrl: "/advent/gifts/discount-30.svg", estimatedCost: ADVENT_2026_PLANNING_COSTS.bar_discount_30, maxDiscount: 500, weight: 6 },
];

const digitalSurprise: Pick<Advent2026Gift, "type" | "title" | "description" | "imageUrl"> = {
  type: "digital_surprise",
  title: "Тёплый сюрприз RERAISE",
  description: "Бесплатная цифровая открытка RERAISE. Выдаётся автоматически, если материальные подарки исчерпаны или достигнут бюджетный предел.",
  imageUrl: "/advent/gifts/digital-surprise.svg",
};

const dateCopy: Record<number, { title: string; description: string }> = {
  23: { title: "Классический праздник", description: "23 декабря, 19:00 — CLASSIC. Откройте дверь и получите персональный клубный подарок. Подарок не меняет условия турнира." },
  24: { title: "Тёплый Pineapple Eve", description: "24 декабря, 19:00 — CRAZY PINEAPPLE. Праздничный сюрприз дня; он не влияет на входы, стек или рейтинг." },
  25: { title: "Christmas Boss Bounty", description: "25 декабря, 19:00 — CHRISTMAS BOSS BOUNTY. В календаре — только обычный клубный подарок, без турнирного бонуса." },
  26: { title: "Праздничный Main Event", description: "26 декабря, 18:00 — RERAISE MAIN EVENT. Подарок Advent не изменяет стартовый стек, оплату или рейтинг." },
  27: { title: "Win the Button", description: "27 декабря, 17:00 — WIN THE BUTTON. Праздничный подарок действует отдельно от турнира." },
  28: { title: "Вечер клуба", description: "По опубликованному расписанию на 28 декабря турнира нет. Дверь содержит обычный клубный подарок и не обещает участие в событии." },
  29: { title: "Перед финалом года", description: "По опубликованному расписанию на 29 декабря турнира нет. Откройте подарок в удобное время; турнирных условий нет." },
  30: { title: "Новогодний финал RERAISE", description: "Финальная дверь календаря: праздничный подарок и памятная награда RERAISE 2026 для игроков, отвечающих условиям завершённого сезона." },
};

function gift(day: number, item: (typeof ordinaryGifts)[number]): Advent2026Gift {
  return {
    id: `advent26_${day}_${item.type}`,
    type: item.type,
    title: item.title,
    description: item.description,
    imageUrl: item.imageUrl,
    active: true,
    weight: item.weight,
    maxIssues: 1,
    estimatedCost: item.estimatedCost,
    maxDiscount: item.maxDiscount,
    validDays: 30,
    eventCode: "",
  };
}

function disabledGift(day: number, item: (typeof tournamentBenefits)[number]): Advent2026Gift {
  return { id: `advent26_${day}_${item.type}`, ...item, active: false, weight: 0, maxIssues: 1, estimatedCost: 0, maxDiscount: null, validDays: 30, eventCode: "" };
}

function preparedDay(day: number): Advent2026Day {
  if (day === 22) return {
    ...DEFAULT_ADVENT_2026_CONFIG.days[0],
    day: 22,
    published: true,
    title: "RERAISE WRAPPED 2026",
    description: "Личная история года в RERAISE. Откройте Wrapped и вспомните свои турниры, достижения и моменты за столом.",
    imageUrl: "/advent/gifts/digital-surprise.svg",
    contentType: "wrapped",
    targetUrl: "/wrapped/2026",
    gifts: [],
    dailyBudget: 0,
  };

  const copy = dateCopy[day];
  return {
    day: day as Advent2026Day["day"],
    published: true,
    title: copy.title,
    description: copy.description,
    imageUrl: day === 30 ? "/advent/gifts/memorial-trophy.svg" : "/advent/gifts/digital-surprise.svg",
    contentType: day === 30 ? "memorial_trophy" : "message",
    targetUrl: "",
    itemCode: day === 30 ? "reraise-2026-memorial" : "",
    message: day === 30 ? "Спасибо, что был с RERAISE в 2026 году. Памятный трофей — знак этого общего сезона." : copy.description,
    gifts: [
      ...ordinaryGifts.map((item) => gift(day, item)),
      ...tournamentBenefits.map((item) => disabledGift(day, item)),
      { id: `advent26_${day}_digital_surprise`, ...digitalSurprise, active: false, weight: 0, maxIssues: null, estimatedCost: 0, maxDiscount: null, validDays: 30, eventCode: "" },
    ],
    dailyBudget: ADVENT_2026_DAILY_BUDGET_CAP,
  };
}

/** Full owner-reviewable campaign. It is not applied until an admin explicitly approves it. */
export const ADVENT_2026_CAMPAIGN_PRESET: Advent2026Config = {
  enabled: true,
  days: ADVENT_2026_DAYS.map(preparedDay),
};

export const ADVENT_2026_PRESET_CATALOG = [
  ...ordinaryGifts.map((item) => ({ ...item, conditions: item.description })),
  ...tournamentBenefits.map((item) => ({ ...item, active: false, weight: 0, conditions: item.description })),
  { ...digitalSurprise, active: false, weight: 0, estimatedCost: 0, maxDiscount: null, conditions: digitalSurprise.description },
  { type: "memorial_trophy", title: "Памятный трофей RERAISE 2026", description: "Персональная памятная награда дня 30 для игроков с подтверждённым участием в завершённом турнире 2026 года.", imageUrl: "/advent/gifts/memorial-trophy.svg", active: true, weight: 0, estimatedCost: 0, maxDiscount: null, conditions: "Выдача только по существующему eligibility check; не является турнирным бонусом." },
] as const;

