export type ExactPlayerCandidate = {
  id: string;
  displayName: string;
};

export type AwardPreparationInput = {
  awardYear: 2026;
  recipientKey: string;
  recipientName: string;
  awardKey: string;
  title: string;
  nomination: string;
  description: string;
  location: string | null;
  matchedPlayerId: string | null;
  manualMatch: boolean;
};

export type AwardPreparationRow = AwardPreparationInput & {
  id: string;
  preparedAt: Date;
  preparedByPlayerId: string;
  matchedAt: Date | null;
  matchedByPlayerId: string | null;
};

export type PlayerAwardRow = {
  id: string;
  playerId: string;
  awardKey: string;
  recipientKey: string;
  title: string;
  nomination: string;
  description: string;
  location: string | null;
  grantedAt: Date;
  grantedByPlayerId: string;
  grantedByName: string;
  acknowledgedAt: Date | null;
};

export type PlayerAwardGrantInput = {
  playerId: string;
  awardKey: string;
  recipientKey: string;
  title: string;
  nomination: string;
  description: string;
  location: string | null;
};

export interface PlayerAwardRepository {
  resolveExactNames(names: string[]): Promise<Map<string, ExactPlayerCandidate[]>>;
  searchCanonicalPlayers(query: string): Promise<ExactPlayerCandidate[]>;
  findCanonicalPlayersByIds(playerIds: string[]): Promise<Array<ExactPlayerCandidate & { sourceId: string }>>;
  listPreparations(): Promise<AwardPreparationRow[]>;
  savePreparations(rows: AwardPreparationInput[], actorId: string): Promise<{ rows: AwardPreparationRow[]; insertedKeys: string[] }>;
  setManualPreparationMatch(recipientKey: string, playerId: string, actorId: string): Promise<AwardPreparationRow | null>;
  listByRecipientKeys(keys: string[]): Promise<PlayerAwardRow[]>;
  findForCanonicalPlayer(playerId: string): Promise<PlayerAwardRow[]>;
  grantMany(rows: PlayerAwardGrantInput[], actorId: string): Promise<{ rows: PlayerAwardRow[]; insertedRecipientKeys: string[] }>;
  acknowledgeForCanonicalPlayer(playerId: string): Promise<number>;
}
