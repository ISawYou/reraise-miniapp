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
  const ticket = {
    tournamentName,
    tournamentStartsAt: typeof result.tournamentStartsAt === "string" ? result.tournamentStartsAt : null,
    issuedAt: typeof result.issuedAt === "string" ? result.issuedAt : null,
    nickname: displayName,
    ticketNumber,
    startingStack,
    kind,
    testLabel: true,
  };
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
    ? `СТОЛ ${ticket.tableNumber}  ·  МЕСТО ${ticket.seatNumber}`
    : `Лист ожидания  ·  № ${ticket.queueNumber}`;
  return [
    `РЕРЕЙЗ${ticket.testLabel || String(ticket.ticketNumber).startsWith("TEST-") ? " · TEST" : ""}`,
    ticket.tournamentName,
    `Дата и время: ${formatMoscowDateTime(ticket.tournamentStartsAt)}`,
    `ИГРОК: ${ticket.nickname}`,
    place,
    ...(Number.isSafeInteger(Number(ticket.startingStack)) && Number(ticket.startingStack) > 0 ? [`Стартовый стек: ${new Intl.NumberFormat("ru-RU").format(Number(ticket.startingStack))}`] : []),
    `Билет № ${ticket.ticketNumber}`,
    `Выдан: ${formatMoscowDateTime(ticket.issuedAt)}`,
  ].join("\n");
}

export function formatMoscowDateTime(value) {
  if (!value) return "не задано";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "не задано";
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Europe/Moscow", day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(date);
}
