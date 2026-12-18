import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { buildFloorTicketSvg, renderFloorTicketPng, ticketPixelSize } from "../../lib/floor-print-ticket-image.mjs";

const ticket = {
  tournamentName: "TEST · Тверской чемпионат по Progressive Knockout",
  tournamentStartsAt: "2026-12-17T09:00:00.000Z",
  nickname: "Йота TEST Player 001 с очень длинным ником",
  ticketNumber: "TEST-CONTINUOUS-001",
  startingStack: 50000,
  kind: "seat",
  tableNumber: 3,
  seatNumber: 8,
  testLabel: true,
  issuedAt: "2026-12-16T12:00:00.000Z",
};

test("continuous ticket v3 is compact, Cyrillic-safe, monochrome and matches the 203 dpi preview", async () => {
  const template = { widthMm: 80, heightMm: 70, mediaMode: "continuous" };
  const svg = await buildFloorTicketSvg(ticket, template);
  const png = await renderFloorTicketPng(ticket, template);
  const meta = await sharp(png).metadata();
  const expected = ticketPixelSize(template);
  assert.equal(meta.width, expected.width);
  assert.equal(meta.height, expected.height);
  assert.equal(meta.isPalette, true);
  assert.equal(meta.bitsPerSample, 1);
  assert.equal(meta.density, 203);
  assert.ok(expected.width >= 630 && expected.width <= 640);
  assert.ok(expected.height >= 550 && expected.height <= 565);
  for (const phrase of ["РЕРЕЙЗ", "TEST", "Тверской чемпионат", "Йота TEST Player", "СТОЛ", "МЕСТО", "TEST-CONTINUOUS-001", "ВЫДАН"]) assert.ok(svg.includes(phrase), phrase);
  for (const technical of ["Synthetic Floor", "DPI", "80×70", "MSK", "Носитель", "SHADOW", "Стартовый стек"]) assert.ok(!svg.includes(technical), technical);
  assert.ok(png.length > 1000);
});

test("long tournament title and nickname are capped to two readable lines instead of clipping", async () => {
  const svg = await buildFloorTicketSvg({ ...ticket, tournamentName: "Очень длинное название локального турнира по Progressive Knockout для тестирования переносов", nickname: "ЙЙЙЙЙЙЙЙЙЙ Player Nickname That Is Extremely Long" }, { widthMm: 80, heightMm: 70, mediaMode: "continuous" });
  assert.equal((svg.match(/<tspan/g) || []).length, 4);
  assert.ok(svg.includes("…"));
});

test("legacy label template keeps its 80 by 120 mm dimensions", async () => {
  const size = ticketPixelSize({ widthMm: 80, heightMm: 120, mediaMode: "label" });
  assert.equal(size.width, 639);
  assert.equal(size.height, 959);
});

test("unassigned owner preview has no invented seat or issued ticket", async () => {
  const svg = await buildFloorTicketSvg({ ...ticket, previewOnly: true, tableNumber: undefined, seatNumber: undefined, ticketNumber: "TEST-PREVIEW" }, { widthMm: 80, heightMm: 70, mediaMode: "continuous" });
  assert.match(svg, /ПРЕДПРОСМОТР · НЕ ВЫДАН/);
  assert.equal((svg.match(/>—</g) || []).length, 2);
  assert.ok(!svg.includes("БИЛЕТ TEST-PREVIEW"));
  assert.ok(!/ВЫДАН \d{2}:\d{2}/.test(svg));
});
