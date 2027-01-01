import { PostgresPlayerAwardRepository } from "./PostgresPlayerAwardRepository";

export type {
  AwardPreparationInput,
  AwardPreparationRow,
  ExactPlayerCandidate,
  PlayerAwardGrantInput,
  PlayerAwardRepository,
  PlayerAwardRow,
} from "./PlayerAwardRepository";

export const playerAwardRepository = new PostgresPlayerAwardRepository();
