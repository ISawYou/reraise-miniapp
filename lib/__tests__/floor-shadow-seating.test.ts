import { describe, expect, it } from "vitest";
import { chooseBalancedPreparedSeat } from "@/lib/floor-shadow-seating";

describe("pre-start Shadow seating policy", () => {
  it("fills the least-loaded prepared tables, excludes closed tables and randomly resolves ties/seats", () => {
    const tables = [{ id: "a", tableNumber: 1, state: "open" }, { id: "b", tableNumber: 2, state: "open" }, { id: "c", tableNumber: 3, state: "closed" }];
    const seats = [{ tableId: "a", seatNumber: 1 }, { tableId: "a", seatNumber: 2 }, { tableId: "b", seatNumber: 1 }, { tableId: "c", seatNumber: 1 }];
    const occupancy = new Map([["a", 1], ["b", 1], ["c", 0]]);
    const calls: number[] = [];
    const selected = chooseBalancedPreparedSeat(tables, seats, occupancy, max => { calls.push(max); return max - 1; });
    expect(selected).toEqual({ table: tables[1], seat: seats[2] });
    expect(calls).toEqual([2, 1]);
  });

  it("keeps prepared-table occupancy within one when capacity permits across 1–50 arrivals", () => {
    for (let count = 1; count <= 50; count += 1) {
      const tables = Array.from({ length: 5 }, (_, index) => ({ id: `t${index}`, tableNumber: index + 1, state: index < (count <= 18 ? 2 : count <= 28 ? 4 : 5) ? "open" : "closed" }));
      const seats = tables.flatMap(table => Array.from({ length: table.tableNumber === 1 ? 10 : 9 }, (_, i) => ({ tableId: table.id, seatNumber: i + 1 })));
      const occupancy = new Map(tables.map(table => [table.id, 0]));
      const occupied = new Set<string>();
      let step = count;
      for (let arrival = 0; arrival < count; arrival += 1) {
        const available = seats.filter(seat => tables.some(table => table.id === seat.tableId && table.state === "open") && (occupancy.get(seat.tableId) ?? 0) < (seat.tableId === "t0" ? 10 : 9) && !occupied.has(`${seat.tableId}:${seat.seatNumber}`));
        const pick = chooseBalancedPreparedSeat(tables, available, occupancy, max => (step++ % max));
        if (!pick) break;
        occupied.add(`${pick.seat.tableId}:${pick.seat.seatNumber}`);
        occupancy.set(pick.table.id, (occupancy.get(pick.table.id) ?? 0) + 1);
      }
      const loads = tables.filter(table => table.state === "open").map(table => occupancy.get(table.id) ?? 0);
      const seated = loads.reduce((sum, load) => sum + load, 0);
      const preparedCapacity = seats.filter(seat => tables.some(table => table.id === seat.tableId && table.state === "open")).length;
      expect(seated).toBe(Math.min(count, preparedCapacity));
      if (seated === count) expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(1);
    }
  });
});
