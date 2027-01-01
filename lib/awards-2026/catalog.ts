export const AWARDS_2026_TYPES = [
  {
    awardKey: "awards_2026_champion",
    title: "Чемпион года 2026",
    imageUrl: "/awards/2026/champion.webp",
  },
  {
    awardKey: "awards_2026_laureate",
    title: "Лауреат РЕРЕЙЗ AWARDS 2026",
    imageUrl: "/awards/2026/laureate.webp",
  },
  {
    awardKey: "awards_2026_ambassador",
    title: "РЕРЕЙЗ без границ 2026",
    imageUrl: "/awards/2026/ambassador.webp",
  },
  {
    awardKey: "awards_2026_team",
    title: "За вклад в развитие РЕРЕЙЗ",
    imageUrl: "/awards/2026/team.webp",
  },
] as const;

export type Awards2026Key = typeof AWARDS_2026_TYPES[number]["awardKey"];
export type Awards2026Type = typeof AWARDS_2026_TYPES[number];

export function getAwards2026Type(awardKey: string): Awards2026Type | undefined {
  return AWARDS_2026_TYPES.find((item) => item.awardKey === awardKey);
}
