export type FloorPrintTicket = {
  tournamentName: string;
  nickname: string;
  ticketNumber: string;
  startingStack: number;
  kind: "seat" | "waitlist";
  tableNumber?: number;
  seatNumber?: number;
  queueNumber?: number;
};
export function formatFloorTicket(ticket: FloorPrintTicket): string;
export function ticketFromShadowEvent(event: { payload?: { result?: Record<string, unknown> } }, kind: "seat" | "waitlist"): FloorPrintTicket | null;
