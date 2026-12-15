import type { TournamentLateRegistrationRepository } from "./TournamentLateRegistrationRepository";
import { PostgresTournamentLateRegistrationRepository } from "./PostgresTournamentLateRegistrationRepository";

export type {
  TournamentLateRegistrationInsert,
  TournamentLateRegistrationRepository,
  TournamentLateRegistrationRow,
} from "./TournamentLateRegistrationRepository";

export const tournamentLateRegistrationRepository: TournamentLateRegistrationRepository = new PostgresTournamentLateRegistrationRepository();
