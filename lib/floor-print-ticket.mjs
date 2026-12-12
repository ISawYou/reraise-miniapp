export function ticketFromShadowEvent(event, kind) {
  const result = event?.payload?.result;
  if (!result || typeof result !== "object") return null;
  const number = Number(result.participantNumber);
  const displayName = result.displayName;
  const ticketNumber = result.ticketNumber;
  if (!Number.isInteger(number) || number < 1 || typeof displayName !== "string" || !displayName.trim() || typeof ticketNumber !== "string") return null;
  const startingStack = Number(result.startingStack);
  const tournamentName = result.tournamentName;
  if (!Number.isSafeInteger(startingStack) || startingStack < 1 || typeof tournamentName !== "string" || !tournamentName.trim()) return null;
  const ticket = { tournamentName, nickname: displayName, ticketNumber, startingStack, kind };
  if (kind === "waitlist") {
    const queueNumber = Number(result.queueNumber);
    if (!Number.isInteger(queueNumber) || queueNumber < 1) return null;
    ticket.queueNumber = queueNumber;
  } else if (kind === "seat") {
    const tableNumber = Number(result.tableNumber);
    const seatNumber = Number(result.seatNumber);
    if (!Number.isInteger(tableNumber) || tableNumber < 1 || !Number.isInteger(seatNumber) || seatNumber < 1) return null;
    ticket.tableNumber = tableNumber;
    ticket.seatNumber = seatNumber;
  } else return null;
  return ticket;
}

export function formatFloorTicket(ticket) {
  const place = ticket.kind === "seat"
    ? `Стол ${ticket.tableNumber}  ·  Место ${ticket.seatNumber}`
    : `Лист ожидания  ·  № ${ticket.queueNumber}`;
  return [
    "RERAISE  ·  ТЕСТОВЫЙ ЗАЛ",
    "СИНТЕТИЧЕСКИЙ БИЛЕТ — НЕ ДЕЙСТВИТЕЛЕН",
    "────────────────────────",
    ticket.tournamentName,
    "",
    ticket.nickname,
    place,
    `Билет № ${ticket.ticketNumber}`,
    `Стартовый стек: ${ticket.startingStack.toLocaleString("ru-RU")}`,
    "────────────────────────",
    "Только для локальной учебной сессии",
  ].join("\n");
}
