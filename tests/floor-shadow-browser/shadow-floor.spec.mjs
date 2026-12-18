import { expect, test } from "@playwright/test";

const sessionId = "00000000-0000-4000-8000-000000000101";
const tableIds = Array.from({ length: 5 }, (_, i) => `00000000-0000-4000-8000-${String(i + 201).padStart(12, "0")}`);
const playerId = i => `00000000-0000-4000-8000-${String(i + 501).padStart(12, "0")}`;

test.afterEach(async ({ page }, testInfo) => {
  if (!page.isClosed()) await page.screenshot({ path: testInfo.outputPath("final-state.png"), fullPage: true }).catch(() => undefined);
});

function makeFixture({ status = "active" } = {}) {
  let revision = 1;
  const tableStates = Array(5).fill("open");
  const participants = Array.from({ length: 45 }, (_, i) => ({
    id: playerId(i + 1), number: i + 1,
    name: i === 44 ? "TEST Player 045 — Очень длинный никнейм для проверки адаптивной сетки" : `TEST Player ${String(i + 1).padStart(3, "0")}`,
    arrivedAt: i < 2 ? new Date().toISOString() : null,
    state: "unseated", tableId: null, seatNumber: null, queueNumber: null,
    arrivalSequence: i + 1,
  }));
  let queue = [];
  const events = [{ sequence: 1, command: "create_session", payload: {}, createdAt: new Date().toISOString() }];
  const receipts = new Map();
  const snapshot = () => ({
    session: { id: sessionId, status, revision, permanentTenTableNumber: 1, createdAt: new Date().toISOString() },
    tables: tableIds.map((id, i) => ({
      id, tableNumber: i + 1, state: tableStates[i], isPermanentTen: i === 0,
      seats: Array.from({ length: i === 0 ? 10 : 9 }, (_, j) => {
        const participant = participants.find(p => p.tableId === id && p.seatNumber === j + 1);
        return { number: j + 1, enabled: true, participant: participant ? { id: participant.id, number: participant.number, name: participant.name } : null };
      }),
    })),
    participants: participants.map(p => ({ id: p.id, number: p.number, name: p.name, arrivedAt: p.arrivedAt, state: p.state, tableId: p.tableId, seatNumber: p.seatNumber, queueNumber: p.queueNumber })),
    queue: queue.map((participant, i) => ({ participantId: participant.id, participantNumber: participant.number, displayName: participant.name, queueNumber: participant.queueNumber, position: i + 1 })),
    events: events.slice(),
  });
  return {
    snapshot,
    participants,
    queue: () => queue,
    revision: () => revision,
    apply(body) {
      if (body.command === "add_participant") {
        const id = playerId(participants.length + 1);
        participants.push({ id, number: participants.length + 1, name: `TEST Player ${String(participants.length + 1).padStart(3, "0")}`, arrivedAt: null, state: "unseated", tableId: null, seatNumber: null, queueNumber: null, arrivalSequence: null });
        revision += 1;
        const result = { participantId: id, participantNumber: participants.length, displayName: participants.at(-1).name };
        events.push({ sequence: revision, command: "participant_created", payload: { result }, createdAt: new Date().toISOString() });
        return { ...result, revision };
      }
      const participant = participants.find(p => p.id === body.participantId) ?? participants[0];
      if (body.command === "simulate_arrival") participant.arrivedAt = new Date().toISOString();
      if (body.command === "queue_participant") {
        participant.state = "queued";
        participant.queueNumber = participant.arrivalSequence;
        queue = [...queue.filter(p => p.id !== participant.id), participant].sort((a, b) => a.queueNumber - b.queueNumber);
      }
      if (["seat_participant", "seat_next"].includes(body.command)) {
        const target = body.command === "seat_next" ? queue[0] : participant;
        const [tableId, seatNumber] = body.command === "seat_next" ? [body.tableId, body.seatNumber] : [body.tableId, body.seatNumber];
        target.state = "seated"; target.tableId = tableId; target.seatNumber = seatNumber; target.queueNumber = null;
        queue = queue.filter(p => p.id !== target.id);
      }
      if (body.command === "move_participant") {
        participant.state = "seated"; participant.tableId = body.tableId; participant.seatNumber = body.seatNumber; participant.queueNumber = null;
      }
      if (body.command === "set_table_state") {
        const index = tableIds.indexOf(body.tableId);
        if (index >= 0) tableStates[index] = body.state;
      }
      revision += 1;
      const result = { participantId: participant.id, tableId: body.tableId, seatNumber: body.seatNumber, queueNumber: participant.queueNumber };
      const command = ({ simulate_arrival: "arrival_simulated", queue_participant: "participant_queued", seat_participant: "participant_seated", seat_next: "queue_head_seated", move_participant: "participant_moved", swap_participants: "participants_swapped", release_seat: "seat_released", set_table_state: "table_state_changed", add_table: "table_added", set_tenth_seat: "tenth_seat_changed", archive_session: "session_archived" })[body.command] ?? body.command;
      events.push({ sequence: revision, command, payload: { ...body, result }, createdAt: new Date().toISOString() });
      return { ...result, revision };
    },
    receipts,
  };
}

async function setup(page, fixture, viewport) {
  await page.setViewportSize(viewport);
  let holdNextGet = false;
  let releaseHeldGet;
  page.on("pageerror", error => console.error("browser page error", error));
  await page.route("**/api/admin/floor-control/shadow/sessions**", async route => {
    const request = route.request();
    if (request.method() === "GET" && request.url().endsWith("/sessions")) {
      return route.fulfill({ json: { sessions: [{ id: sessionId, status: fixture.snapshot().session.status, revision: fixture.revision(), createdAt: new Date().toISOString() }] } });
    }
    if (request.method() === "GET") {
      if (holdNextGet) {
        holdNextGet = false;
        const old = fixture.snapshot();
        await new Promise(resolve => { releaseHeldGet = () => { resolve(); return route.fulfill({ json: old }); }; });
        return;
      }
      return route.fulfill({ json: fixture.snapshot() });
    }
    const body = request.postDataJSON();
    const key = request.headers()["idempotency-key"];
    if (fixture.receipts.has(key)) return route.fulfill({ json: fixture.receipts.get(key) });
    const result = fixture.apply(body);
    fixture.receipts.set(key, result);
    return route.fulfill({ json: result });
  });
  await page.goto("/");
  await page.locator("#shadow-session").selectOption(sessionId);
  await expect(page.getByRole("heading", { name: /Карта зала · 5 столов/ })).toBeVisible();
    await expect(page.getByText("46 мест в стандартной конфигурации · до 50 на первых пяти столах")).toBeVisible();
    await expect(page.getByTestId("shadow-seat-1-10")).toBeVisible();
    await expect(page.getByTestId("shadow-seat-2-10")).toHaveCount(0);
  return {
    holdNextGet: () => { holdNextGet = true; },
    releaseHeldGet: async () => { if (!releaseHeldGet) throw new Error("No delayed GET is pending"); await releaseHeldGet(); },
  };
}

test("table balance suggestion requires an explicit confirmation and moves only the named synthetic player", async ({ page }) => {
  const fixture = makeFixture();
  fixture.participants.slice(0, 6).forEach((p, index) => {
    p.arrivedAt = new Date().toISOString(); p.state = "seated"; p.tableId = tableIds[0]; p.seatNumber = index + 1;
  });
  await setup(page, fixture, { width: 1440, height: 900 });
  await page.getByRole("button", { name: "Подсказка баланса" }).click();
  await expect(page.getByText(/TEST Player 001: стол 1 → стол 2/)).toBeVisible();
  await expect(page.getByTestId("shadow-seat-2-1")).toContainText("Свободно");
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Подтвердить перемещение" }).click();
  await expect(page.getByTestId("shadow-seat-2-1")).toContainText("TEST Player 001");
  await expect(page.getByTestId("shadow-seat-1-1")).toContainText("Свободно");
});

test("dissolving a table is an explicit reversible close and preserves its history row", async ({ page }) => {
  const fixture = makeFixture();
  await setup(page, fixture, { width: 1024, height: 768 });
  const table = page.locator("article").filter({ has: page.getByRole("heading", { name: "Стол 2" }) });
  const close = table.getByRole("button", { name: "Убрать пустой стол" });
  await expect(close).toBeEnabled();
  page.once("dialog", dialog => dialog.accept());
  await close.click();
  await expect(table).toContainText("Закрыт");
  await expect(table).toBeVisible();
});

for (const viewport of [{ width: 390, height: 844 }, { width: 1024, height: 768 }, { width: 1440, height: 900 }]) {
  test(`45-player synthetic operations, queue identity and responsive layout ${viewport.width}x${viewport.height}`, async ({ page }) => {
    const fixture = makeFixture();
    await setup(page, fixture, viewport);
    await expect(page.getByText("TEST Player 045 — Очень длинный никнейм для проверки адаптивной сетки")).toBeVisible();
    await page.getByRole("button", { name: /TEST Player 001/ }).click();
    await page.getByTestId("shadow-seat-1-1").click();
    await expect(page.getByTestId("shadow-seat-1-1")).toContainText("TEST Player 001");
    await page.getByRole("button", { name: /TEST Player 002/ }).click();
    await page.getByRole("button", { name: /В физическую очередь/ }).click();
    await expect(page.getByText(/Следующий: #2 TEST Player 002/)).toBeVisible();
    await expect(page.locator("#next-seat")).toHaveValue(`${tableIds[0]}:2`);
    await page.getByRole("button", { name: "Посадить следующего из очереди" }).click();
    await expect(page.getByTestId("shadow-seat-1-2")).toContainText("TEST Player 002");
    const layout = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, offenders: [...document.querySelectorAll("body *")].map(el => ({ tag: el.tagName, text: el.textContent?.trim().slice(0, 60), x: Math.round(el.getBoundingClientRect().x), right: Math.round(el.getBoundingClientRect().right), width: Math.round(el.getBoundingClientRect().width) })).filter(el => el.right > innerWidth + 2).slice(0, 12) }));
    expect(layout.width, JSON.stringify(layout.offenders)).toBeLessThanOrEqual(viewport.width);
    await expect(page.getByText("Ticket #2 · очередь")).toHaveCount(0);
    await page.screenshot({ path: `test-results/floor-shadow-${viewport.width}x${viewport.height}.png`, fullPage: true });
  });
}

test("event history uses readable participant names instead of raw command data", async ({ page }) => {
  const fixture = makeFixture();
  await setup(page, fixture, { width: 1440, height: 900 });
  const row = page.getByTestId("shadow-participant-3");
  await row.getByRole("button", { name: "Симулировать приход" }).click();
  await expect(page.getByRole("heading", { name: "История действий · последние 100" })).toBeVisible();
  await expect(page.getByText(/Приход отмечен: TEST Player 003/)).toBeVisible();
  await expect(page.getByText("arrival_simulated")).toHaveCount(0);
});

test("uncertain POST locks other commands and retries exact payload/key without duplication", async ({ page }) => {
  const fixture = makeFixture();
  let first = true;
  const requests = [];
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/admin/floor-control/shadow/sessions**", async route => {
    const request = route.request();
    if (request.method() === "GET" && request.url().endsWith("/sessions")) return route.fulfill({ json: { sessions: [{ id: sessionId, status: "active", revision: fixture.revision(), createdAt: new Date().toISOString() }] } });
    if (request.method() === "GET") return route.fulfill({ json: fixture.snapshot() });
    const body = request.postDataJSON();
    const record = { body, key: request.headers()["idempotency-key"] };
    requests.push(record);
    if (fixture.receipts.has(record.key)) return route.fulfill({ json: fixture.receipts.get(record.key) });
    const result = fixture.apply(body);
    fixture.receipts.set(record.key, result);
    if (first) { first = false; return route.fulfill({ status: 503, json: { error: "network response lost" } }); }
    return route.fulfill({ json: result });
  });
  await page.goto("/");
  await page.locator("#shadow-session").selectOption(sessionId);
  await page.getByRole("button", { name: "＋ Тестовый игрок" }).click();
  await expect(page.getByRole("button", { name: "Повторить ту же команду" })).toBeVisible();
  await expect(page.getByRole("button", { name: "＋ Тестовый игрок" })).toBeDisabled();
  const original = requests[0];
  await page.getByRole("button", { name: "Повторить ту же команду" }).click();
  await expect(page.getByText("TEST Player 046", { exact: true })).toBeVisible();
  expect(requests[1]).toEqual(original);
  expect(fixture.participants.filter(p => p.name === "TEST Player 046")).toHaveLength(1);
});

test("revision conflict refreshes canonical state before unlocking commands", async ({ page }) => {
  const fixture = makeFixture();
  await page.setViewportSize({ width: 390, height: 844 });
  let conflict = true;
  await page.route("**/api/admin/floor-control/shadow/sessions**", async route => {
    const request = route.request();
    if (request.method() === "GET" && request.url().endsWith("/sessions")) return route.fulfill({ json: { sessions: [{ id: sessionId, status: "active", revision: fixture.revision(), createdAt: new Date().toISOString() }] } });
    if (request.method() === "GET") return route.fulfill({ json: fixture.snapshot() });
    if (conflict) { conflict = false; return route.fulfill({ status: 409, json: { code: "REVISION_CONFLICT", error: "stale revision" } }); }
    return route.fulfill({ json: fixture.apply(request.postDataJSON()) });
  });
  await page.goto("/");
  await page.locator("#shadow-session").selectOption(sessionId);
  await page.getByRole("button", { name: "＋ Тестовый игрок" }).click();
  await expect(page.getByRole("alert")).toContainText("Загружено актуальное состояние");
  await expect(page.getByRole("button", { name: "Повторить ту же команду" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "＋ Тестовый игрок" })).toBeEnabled();
});

test("delayed stale GET cannot overwrite a newer mutation snapshot", async ({ page }) => {
  const fixture = makeFixture();
  let holdNextGet = false;
  let release;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/admin/floor-control/shadow/sessions**", async route => {
    const request = route.request();
    if (request.method() === "GET" && request.url().endsWith("/sessions")) return route.fulfill({ json: { sessions: [{ id: sessionId, status: "active", revision: fixture.revision(), createdAt: new Date().toISOString() }] } });
    if (request.method() === "GET") {
      if (holdNextGet) { holdNextGet = false; const old = fixture.snapshot(); await new Promise(resolve => { release = () => { resolve(); return route.fulfill({ json: old }); }; }); return; }
      return route.fulfill({ json: fixture.snapshot() });
    }
    return route.fulfill({ json: fixture.apply(request.postDataJSON()) });
  });
  await page.goto("/");
  await page.locator("#shadow-session").selectOption(sessionId);
  await expect(page.getByText(/Revision 1/)).toBeVisible();
  holdNextGet = true;
  await page.evaluate(() => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    window.dispatchEvent(new Event("online"));
  });
  const addPlayer = page.getByRole("button", { name: "＋ Тестовый игрок" });
  await expect.poll(() => Boolean(release)).toBe(true);
  await expect(addPlayer).toBeEnabled();
  await addPlayer.click();
  await expect(page.getByText(/Revision 2/)).toBeVisible();
  await release();
  await expect(page.getByText(/Revision 2/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1440);
});

test("closed shadow sessions are read-only", async ({ page }) => {
  const fixture = makeFixture({ status: "archived" });
  await setup(page, fixture, { width: 390, height: 844 });
  await expect(page.getByText("Сессия закрыта · только просмотр")).toBeVisible();
  await expect(page.getByRole("button", { name: "＋ Тестовый игрок" })).toBeDisabled();
});

test("offline locks commands and reconnect reloads the canonical session", async ({ page }) => {
  const fixture = makeFixture();
  await setup(page, fixture, { width: 390, height: 844 });
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(page.getByText("Состояние устарело · действия заблокированы")).toBeVisible();
  await expect(page.getByRole("button", { name: "＋ Тестовый игрок" })).toBeDisabled();
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByText("Состояние устарело · действия заблокированы")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "＋ Тестовый игрок" })).toBeEnabled();
});
