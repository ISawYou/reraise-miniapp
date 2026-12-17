export type PreparedSeat = { tableId: string; seatNumber: number };
export type PreparedTable = { id: string; tableNumber: number; state: string };

/** Least-loaded eligible prepared table; random tie-break and random seat are injectable for deterministic tests. */
export function chooseBalancedPreparedSeat(
  tables: readonly PreparedTable[],
  availableSeats: readonly PreparedSeat[],
  occupancy: ReadonlyMap<string, number>,
  randomIndex: (exclusiveMax: number) => number,
) {
  const prepared = tables.filter(table => table.state === "open" && availableSeats.some(seat => seat.tableId === table.id));
  if (!prepared.length) return null;
  const minimum = Math.min(...prepared.map(table => occupancy.get(table.id) ?? 0));
  const eligible = prepared.filter(table => (occupancy.get(table.id) ?? 0) === minimum);
  const table = eligible[randomIndex(eligible.length)];
  const seats = availableSeats.filter(seat => seat.tableId === table.id);
  if (!seats.length) return null;
  return { table, seat: seats[randomIndex(seats.length)] };
}
