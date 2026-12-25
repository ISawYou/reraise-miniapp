export function toggleExpandedLeaderboardPlayer(currentPlayerId: string | null, tappedPlayerId: string): string | null {
  return currentPlayerId === tappedPlayerId ? null : tappedPlayerId;
}
