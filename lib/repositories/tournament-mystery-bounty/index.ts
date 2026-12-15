import { PostgresTournamentMysteryBountyRepository } from "./PostgresTournamentMysteryBountyRepository";
import type { TournamentMysteryBountyRepository } from "./TournamentMysteryBountyRepository";

export type {
  TournamentMysteryBountyRepository,
  MysteryBountyRow,
  MysteryBountyInsert,
  MysteryBountyPatch,
  MysteryBountyStatusRow,
} from "./TournamentMysteryBountyRepository";

export const tournamentMysteryBountyRepository: TournamentMysteryBountyRepository = new PostgresTournamentMysteryBountyRepository();
