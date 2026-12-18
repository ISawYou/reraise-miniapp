export type PreparedSeat = { tableId: string; seatNumber: number };
export type PreparedTable = { id: string; tableNumber: number; state: string };

/** Fill the first eligible prepared table by table number; randomize only among its enabled free seats. */
export function chooseSequentialPreparedSeat(
  tables: readonly PreparedTable[],
  availableSeats: readonly PreparedSeat[],
  randomIndex: (exclusiveMax: number) => number,
) {
  const prepared = tables.filter(table => table.state === "open" && availableSeats.some(seat => seat.tableId === table.id))
    .slice().sort((a, b) => a.tableNumber - b.tableNumber || a.id.localeCompare(b.id));
  if (!prepared.length) return null;
  const table = prepared[0];
  const seats = availableSeats.filter(seat => seat.tableId === table.id);
  if (!seats.length) return null;
  return { table, seat: seats[randomIndex(seats.length)] };
}
