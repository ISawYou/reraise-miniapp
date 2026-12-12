import { PostgresAchievementRepository } from "./PostgresAchievementRepository";
import type { AchievementRepository } from "./AchievementRepository";

export type {
  AchievementRepository,
  AchievementSummary,
  AchievementUpsert,
} from "./AchievementRepository";

export const achievementRepository: AchievementRepository = new PostgresAchievementRepository();
