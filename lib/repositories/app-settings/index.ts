import { PostgresAppSettingsRepository } from "./PostgresAppSettingsRepository";
import type { AppSettingsRepository } from "./AppSettingsRepository";

export type { AppSettingsRepository } from "./AppSettingsRepository";

export const appSettingsRepository: AppSettingsRepository = new PostgresAppSettingsRepository();
