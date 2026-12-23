import { ADVENT_2026_DAYS, DEFAULT_ADVENT_2026_CONFIG, type Advent2026Config, type Advent2026Day, type Advent2026Gift, type Advent2026GiftType } from "@/config/advent-2026";

type GiftTemplate = Pick<Advent2026Gift, "type" | "title" | "description" | "imageUrl" | "weight" | "maxDiscount"> & {
  tournamentOnly: boolean;
};

const giftTemplates: GiftTemplate[] = [
  { type: "stack_5000", title: "+5 000 фишек к стартовому стеку", description: "Турнирный бонус. Применяется сотрудником клуба только к указанному турниру и не меняет стек автоматически.", imageUrl: "/advent/gifts/stack-5000.svg", weight: 40, maxDiscount: null, tournamentOnly: true },
  { type: "stack_10000", title: "+10 000 фишек к стартовому стеку", description: "Турнирный бонус. Применяется сотрудником клуба только к указанному турниру и не меняет стек автоматически.", imageUrl: "/advent/gifts/stack-10000.svg", weight: 25, maxDiscount: null, tournamentOnly: true },
  { type: "free_tea", title: "Праздничный чай", description: "Один чай в баре клуба. Предъявите персональный код сотруднику; однократно, срок действия — 30 дней.", imageUrl: "/advent/gifts/tea.svg", weight: 8, maxDiscount: null, tournamentOnly: false },
  { type: "free_coffee", title: "Кофейная пауза", description: "Один кофе в баре клуба. Предъявите персональный код сотруднику; однократно, срок действия — 30 дней.", imageUrl: "/advent/gifts/coffee.svg", weight: 6, maxDiscount: null, tournamentOnly: false },
  { type: "free_soft_drink", title: "Безалкогольный напиток", description: "Один безалкогольный напиток из меню клуба. Предъявите персональный код сотруднику; однократно, срок действия — 30 дней.", imageUrl: "/advent/gifts/soft-drink.svg", weight: 5, maxDiscount: null, tournamentOnly: false },
  { type: "bar_discount_10", title: "Скидка 10% на бар", description: "Скидка 10% на один чек бара. Предъявите персональный код сотруднику; однократно, срок действия — 30 дней.", imageUrl: "/advent/gifts/discount-10.svg", weight: 5, maxDiscount: null, tournamentOnly: false },
  { type: "bar_discount_20", title: "Скидка 20% на бар", description: "Скидка 20% на один чек бара. Предъявите персональный код сотруднику; однократно, срок действия — 30 дней.", imageUrl: "/advent/gifts/discount-20.svg", weight: 4, maxDiscount: null, tournamentOnly: false },
  { type: "bar_discount_30", title: "Скидка 30% на бар", description: "Скидка 30% на один чек бара. Предъявите персональный код сотруднику; однократно, срок действия — 30 дней.", imageUrl: "/advent/gifts/discount-30.svg", weight: 2, maxDiscount: null, tournamentOnly: false },
  { type: "free_addon", title: "Бесплатный add-on", description: "Турнирный бонус для совместимого формата. Только к турниру, указанному в карточке; применяет сотрудник клуба.", imageUrl: "/advent/gifts/addon.svg", weight: 2, maxDiscount: null, tournamentOnly: true },
  { type: "free_reentry", title: "Бесплатный re-entry", description: "Один re-entry в указанном турнире, только если его регламент допускает повторный вход. Применяет сотрудник клуба.", imageUrl: "/advent/gifts/reentry.svg", weight: 2, maxDiscount: null, tournamentOnly: true },
  { type: "free_entry", title: "Бесплатный первый вход", description: "Один первый вход в указанный турнир. Применяет сотрудник клуба; турнирный Ledger и рейтинг автоматически не меняются.", imageUrl: "/advent/gifts/entry.svg", weight: 1, maxDiscount: null, tournamentOnly: true },
];

function makeGift(day: number, template: GiftTemplate): Advent2026Gift {
  return {
    id: `advent26_${day}_${template.type}`,
    type: template.type,
    title: template.title,
    description: template.description,
    imageUrl: template.imageUrl,
    // Tournament types stay enabled in the campaign pool even before a
    // matching schedule row exists; the draw resolver excludes them until an
    // exact-day compatible event is available.
    active: true,
    weight: template.weight,
    maxIssues: null,
    estimatedCost: 0,
    maxDiscount: template.maxDiscount,
    validDays: 30,
    eventCode: "",
  };
}

function preparedDay(day: number): Advent2026Day {
  if (day === 22) return {
    ...DEFAULT_ADVENT_2026_CONFIG.days[0],
    day: 22,
    published: true,
    title: "Итоги года 2026",
    description: "Персональные итоги года в РЕРЕЙЗ: турниры, достижения и яркие моменты за столом.",
    imageUrl: "",
    contentType: "wrapped",
    targetUrl: "/wrapped/2026",
    gifts: [],
    dailyBudget: null,
  };

  const date = ` ${day} декабря`;
  return {
    ...DEFAULT_ADVENT_2026_CONFIG.days.find((item) => item.day === day)!,
    published: true,
    title: `Праздничный подарок ·${date}`,
    description: "Открой дверь и получи один случайный клубный подарок. Покупка или оплата участия не требуется.",
    imageUrl: "",
    contentType: "message",
    targetUrl: "",
    itemCode: "",
    message: "Твой подарок уже закреплён за этой дверью. Предъяви код сотруднику клуба, если он предусмотрен.",
    gifts: giftTemplates.map((template) => makeGift(day, template)),
    dailyBudget: null,
  };
}

/** Weights total 100. Invalid/unavailable tournament targets are filtered at draw time and the remaining weights are normalized. */
export const ADVENT_2026_CAMPAIGN_PRESET: Advent2026Config = {
  enabled: true,
  distributionVersion: 2,
  tournamentBindingVersion: 1,
  days: ADVENT_2026_DAYS.map(preparedDay),
};

export const ADVENT_2026_PRESET_CATALOG = giftTemplates.map((item) => ({
  ...item,
  conditions: item.description,
}));

export type Advent2026GiftTemplate = Advent2026GiftType;
