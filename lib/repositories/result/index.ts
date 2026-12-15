import { PostgresResultRepository } from "./PostgresResultRepository";
import type { ResultRepository } from "./ResultRepository";

export type {
  ResultRepository,
  ResultInsert,
  RatingPointsRow,
  KnockoutsRow,
  ResultAttendanceRow,
  ResultHistoryRow,
} from "./ResultRepository";

export const resultRepository: ResultRepository = new PostgresResultRepository();
