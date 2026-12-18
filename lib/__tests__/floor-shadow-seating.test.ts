import { describe, expect, it } from "vitest";
import { chooseSequentialPreparedSeat } from "@/lib/floor-shadow-seating";

describe("pre-start Shadow seating policy", () => {
  it("chooses the lowest numbered prepared table and randomizes only its free seats", () => {
    const tables = [
      { id: "table-3", tableNumber: 3, state: "open" },
      { id: "closed", tableNumber: 1, state: "closed" },
      { id: "table-2", tableNumber: 2, state: "open" },
      { id: "table-1", tableNumber: 1, state: "open" },
    ];
    // These are only seats enabled and currently free; table 1 has a custom 3-seat capacity.
    const seats = [
      { tableId: "table-3", seatNumber: 1 },
      { tableId: "table-1", seatNumber: 2 },
      { tableId: "table-2", seatNumber: 1 },
      { tableId: "table-1", seatNumber: 3 },
    ];
    const calls: number[] = [];
    const selected = chooseSequentialPreparedSeat(tables, seats, max => { calls.push(max); return max - 1; });
    expect(selected).toEqual({ table: tables[3], seat: seats[3] });
    expect(calls).toEqual([2]);
  });

  it("fills prepared tables in order without spreading early arrivals across them", () => {
    const tables = Array.from({ length: 6 }, (_, index) => ({ id: `t${index + 1}`, tableNumber: index + 1, state: "open" }));
    const seats = tables.flatMap(table => Array.from({ length: table.tableNumber === 1 ? 10 : 9 }, (_, i) => ({ tableId: table.id, seatNumber: i + 1 })));
    const free = new Set(seats.map(seat => `${seat.tableId}:${seat.seatNumber}`));
    const counts = new Map(tables.map(table => [table.id, 0]));
    for (let arrival = 0; arrival < 50; arrival += 1) {
      const available = seats.filter(seat => free.has(`${seat.tableId}:${seat.seatNumber}`));
      const selected = chooseSequentialPreparedSeat(tables, available, max => Math.floor(arrival % max));
      expect(selected).not.toBeNull();
      free.delete(`${selected!.seat.tableId}:${selected!.seat.seatNumber}`);
      counts.set(selected!.table.id, (counts.get(selected!.table.id) ?? 0) + 1);
      const tableNumber = selected!.table.tableNumber;
      const capacity = (number: number) => number === 1 ? 10 : 9;
      const before = tables.filter(table => table.tableNumber < tableNumber);
      const priorCapacity = before.reduce((sum, table) => sum + capacity(table.tableNumber), 0);
      expect(counts.get(selected!.table.id)).toBe(Math.min(arrival + 1 - priorCapacity, capacity(tableNumber)));
      for (const prior of before) expect(counts.get(prior.id)).toBe(capacity(prior.tableNumber));
      for (const later of tables.filter(table => table.tableNumber > tableNumber)) expect(counts.get(later.id)).toBe(0);
    }
    expect([...counts.values()]).toEqual([10, 9, 9, 9, 9, 4]);
  });

  it("skips closed and full tables and returns null when no enabled seat remains", () => {
    const tables = [{ id: "full", tableNumber: 1, state: "open" }, { id: "closed", tableNumber: 2, state: "closed" }, { id: "available", tableNumber: 3, state: "open" }];
    const selected = chooseSequentialPreparedSeat(tables, [{ tableId: "available", seatNumber: 7 }], () => 0);
    expect(selected).toEqual({ table: tables[2], seat: { tableId: "available", seatNumber: 7 } });
    expect(chooseSequentialPreparedSeat(tables, [], () => 0)).toBeNull();
  });
});
