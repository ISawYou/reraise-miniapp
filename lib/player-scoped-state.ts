export type PlayerScopedValue<T> = {
  playerId: string;
  value: T;
};

/** Hide account-specific UI state immediately when the active player changes. */
export function selectPlayerScopedValue<T>(
  state: PlayerScopedValue<T> | null,
  playerId: string | null | undefined,
): T | null {
  return playerId && state?.playerId === playerId ? state.value : null;
}
