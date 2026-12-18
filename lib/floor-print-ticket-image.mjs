import sharp from "sharp";
import { formatMoscowDateTime } from "./floor-print-ticket.mjs";

const DPI = 203;

export function ticketPixelSize(template) {
  return {
    width: Math.round((Number(template.widthMm) / 25.4) * DPI),
    height: Math.round((Number(template.heightMm) / 25.4) * DPI),
  };
}

function escapeXml(value) {
  return String(value ?? "").replace(/[&<>\"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&apos;" })[char]);
}

function wrap(value, maxChars, maxLines = 2) {
  const words = String(value ?? "").trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length <= maxChars || !line) line = next;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
  }
  return lines.length ? lines : [""];
}

function tspans(lines, x, y, lineHeight) {
  return lines.map((line, index) => `<tspan x="${x}" dy="${index ? lineHeight : 0}">${escapeXml(line)}</tspan>`).join("");
}

export async function buildFloorTicketSvg(ticket, template) {
  const { width, height } = ticketPixelSize(template);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 240 || height < 300) throw new Error("Некорректный размер тестового билета");
  // The printed RERAISE wordmark is text, avoiding the roundel and reducing toner.
  const isSeat = ticket.kind === "seat";
  const primary = ticket.previewOnly ? "—" : isSeat ? String(ticket.tableNumber) : String(ticket.queueNumber);
  const secondary = ticket.previewOnly ? "—" : isSeat ? String(ticket.seatNumber) : "—";
  const primaryLabel = isSeat ? "СТОЛ" : "ОЧЕРЕДЬ";
  const secondaryLabel = isSeat ? "МЕСТО" : "НОМЕР";
  const margin = Math.round(width * 0.045);
  const gap = Math.round(width * 0.025);
  const blockWidth = Math.floor((width - margin * 2 - gap) / 2);
  const titleLines = wrap(ticket.tournamentName, 43, 2);
  const nameLines = wrap(ticket.nickname, 29, 2);
  const titleY = Math.round(height * 0.18);
  const titleSize = titleLines.length > 1 ? Math.round(height * 0.033) : Math.round(height * 0.039);
  const dateY = titleY + titleLines.length * Math.round(titleSize * 1.18) + Math.round(height * 0.022);
  const playerLabelY = dateY + Math.round(height * 0.066);
  const nicknameY = playerLabelY + Math.round(height * 0.057);
  const nameSize = Math.round(height * 0.052);
  const blockTop = nicknameY + nameLines.length * Math.round(nameSize * 1.02) + Math.round(height * 0.018);
  const detailsY = Math.round(height * 0.88);
  const blockHeight = Math.min(Math.round(height * 0.31), detailsY - blockTop - Math.round(height * 0.025));
  if (blockHeight < Math.round(height * 0.18)) throw new Error("Слишком длинные данные билета для выбранного носителя");
  const numberSize = Math.min(Math.round(blockHeight * 0.58), Math.round(blockWidth * 0.38));
  const test = ticket.testLabel || String(ticket.ticketNumber).startsWith("TEST-");
  const ticketNumber = escapeXml(ticket.ticketNumber);
  const startsAt = escapeXml(formatMoscowDateTime(ticket.tournamentStartsAt));
  const issued = escapeXml(formatMoscowDateTime(ticket.issuedAt));
  const ticketSize = Math.max(14, Math.round(width * 0.027));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect width="100%" height="100%" fill="#fff"/>
    <text x="${margin}" y="${Math.round(height * 0.09)}" font-family="Arial,sans-serif" font-size="${Math.round(width * 0.075)}" font-weight="900">РЕРЕЙЗ</text>
    ${test ? `<text x="${width - margin}" y="${Math.round(height * 0.085)}" text-anchor="end" font-family="Arial,sans-serif" font-size="${Math.round(width * 0.052)}" font-weight="900">TEST</text>` : ""}
    <line x1="${margin}" y1="${Math.round(height * 0.12)}" x2="${width - margin}" y2="${Math.round(height * 0.12)}" stroke="#000" stroke-width="3"/>
    <text x="${width / 2}" y="${titleY}" text-anchor="middle" font-family="Arial,DejaVu Sans,sans-serif" font-size="${titleSize}" font-weight="800">${tspans(titleLines, width / 2, 0, Math.round(titleSize * 1.18))}</text>
    <text x="${width / 2}" y="${dateY}" text-anchor="middle" font-family="Arial,DejaVu Sans,sans-serif" font-size="${Math.round(height * 0.031)}" font-weight="700">${startsAt === "не задано" ? "ДАТА И ВРЕМЯ НЕ УКАЗАНЫ" : startsAt}</text>
    <text x="${margin}" y="${playerLabelY}" font-family="Arial,DejaVu Sans,sans-serif" font-size="${Math.round(width * 0.029)}" font-weight="800">ИГРОК</text>
    <text x="${margin}" y="${nicknameY}" font-family="Arial,DejaVu Sans,sans-serif" font-size="${nameSize}" font-weight="900">${tspans(nameLines, margin, 0, Math.round(nameSize * 1.02))}</text>
    <rect x="${margin}" y="${blockTop}" width="${blockWidth}" height="${blockHeight}" rx="12" fill="#fff" stroke="#000" stroke-width="4"/>
    <rect x="${margin + blockWidth + gap}" y="${blockTop}" width="${blockWidth}" height="${blockHeight}" rx="12" fill="#fff" stroke="#000" stroke-width="4"/>
    <text x="${margin + blockWidth / 2}" y="${blockTop + Math.round(blockHeight * 0.28)}" text-anchor="middle" font-family="Arial,DejaVu Sans,sans-serif" font-size="${Math.round(height * 0.05)}" font-weight="800">${primaryLabel}</text>
    <text x="${margin + blockWidth / 2}" y="${blockTop + Math.round(blockHeight * 0.82)}" text-anchor="middle" font-family="Arial,DejaVu Sans,sans-serif" font-size="${numberSize}" font-weight="900">${escapeXml(primary)}</text>
    <text x="${margin + blockWidth + gap + blockWidth / 2}" y="${blockTop + Math.round(blockHeight * 0.28)}" text-anchor="middle" font-family="Arial,DejaVu Sans,sans-serif" font-size="${Math.round(height * 0.05)}" font-weight="800">${secondaryLabel}</text>
    <text x="${margin + blockWidth + gap + blockWidth / 2}" y="${blockTop + Math.round(blockHeight * 0.82)}" text-anchor="middle" font-family="Arial,DejaVu Sans,sans-serif" font-size="${numberSize}" font-weight="900">${escapeXml(secondary)}</text>
    <line x1="${margin}" y1="${detailsY}" x2="${width - margin}" y2="${detailsY}" stroke="#000" stroke-width="2"/>
    <text x="${margin}" y="${detailsY + Math.round(height * 0.048)}" font-family="Arial,DejaVu Sans,sans-serif" font-size="${ticketSize}" font-weight="800">${ticket.previewOnly ? "ПРЕДПРОСМОТР · НЕ ВЫДАН" : `БИЛЕТ ${ticketNumber}`}</text>
    ${ticket.previewOnly ? "" : `<text x="${width - margin}" y="${detailsY + Math.round(height * 0.048)}" text-anchor="end" font-family="Arial,DejaVu Sans,sans-serif" font-size="${ticketSize}" font-weight="700">ВЫДАН ${issued}</text>`}
  </svg>`;
}

export async function renderFloorTicketPng(ticket, template) {
  const svg = await buildFloorTicketSvg(ticket, template);
  return sharp(Buffer.from(svg)).greyscale().threshold(160).withMetadata({ density: DPI }).png({ palette: true, colors: 2, compressionLevel: 9 }).toBuffer();
}

export function floorTicketDataUrl(png) {
  return `data:image/png;base64,${Buffer.from(png).toString("base64")}`;
}
