import { PostgresAcademyProgressRepository } from "./PostgresAcademyProgressRepository";
import type { AcademyProgressRepository } from "./AcademyProgressRepository";

export type {
  AcademyProgressRepository,
  AcademyProgressRow,
  AcademyAdminProgressRow,
  RecordAcademyAttemptInput,
  RecordAcademyAttemptResult,
} from "./AcademyProgressRepository";

export const academyProgressRepository: AcademyProgressRepository = new PostgresAcademyProgressRepository();
