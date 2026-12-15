import { PostgresSeasonRepository } from "./PostgresSeasonRepository";
import type { SeasonRepository } from "./SeasonRepository";

export type { SeasonRepository, SeasonRow } from "./SeasonRepository";

export const seasonRepository: SeasonRepository = new PostgresSeasonRepository();
