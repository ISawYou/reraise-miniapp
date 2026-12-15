import { PostgresAcademyAccessRepository } from "./PostgresAcademyAccessRepository";
import type { AcademyAccessRepository } from "./AcademyAccessRepository";

export type { AcademyAccessRepository } from "./AcademyAccessRepository";

export const academyAccessRepository: AcademyAccessRepository = new PostgresAcademyAccessRepository();
