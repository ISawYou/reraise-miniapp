import { expect, test } from "@playwright/test";
import { floorTicketDataUrl, renderFloorTicketPng } from "../../lib/floor-print-ticket-image.mjs";

test.afterEach(async ({ page }, testInfo) => {
  if (!page.isClosed()) await page.screenshot({ path: testInfo.outputPath("floor-print-final-state.png"), fullPage: true }).catch(() => undefined);
});

const sessionId = "00000000-0000-4000-8000-000000000101";
const tableId = "00000000-0000-4000-8000-000000000201";
const p1 = "00000000-0000-4000-8000-000000000501";
const p2 = "00000000-0000-4000-8000-000000000502";

function shadowFixture() {
  let revision = 1;
  const participants = [1, 2].map((number) => ({ id: number === 1 ? p1 : p2, number, name: `TEST Player 00${number}`, arrivedAt: new Date().toISOString(), state: "unseated", tableId: null, seatNumber: null, queueNumber: null }));
  const queue = [];
  const events = [{ sequence: 1, command: "create_session", payload: {}, createdAt: new Date().toISOString() }];
  const snapshot = () => ({
    session: { id: sessionId, status: "active", revision, permanentTenTableNumber: 1, createdAt: new Date().toISOString() },
    tables: [{ id: tableId, tableNumber: 1, state: "open", isPermanentTen: true, seats: Array.from({ length: 10 }, (_, index) => ({ number: index + 1, enabled: true, participant: participants.find(p => p.tableId === tableId && p.seatNumber === index + 1) ? { id: participants.find(p => p.tableId === tableId && p.seatNumber === index + 1).id, number: participants.find(p => p.tableId === tableId && p.seatNumber === index + 1).number, name: participants.find(p => p.tableId === tableId && p.seatNumber === index + 1).name } : null })) }],
    participants: participants.map(p => ({ ...p })),
    queue: queue.map((p, index) => ({ participantId: p.id, participantNumber: p.number, displayName: p.name, queueNumber: p.queueNumber, position: index + 1 })),
    events: events.slice(),
  });
  return {
    snapshot,
    mutate(body) {
      let result;
      let command;
      if (body.command === "queue_participant") {
        const p = participants.find(item => item.id === body.participantId);
        p.state = "queued"; p.queueNumber = p.number; queue.push(p); command = "participant_queued";
        result = { participantId: p.id, participantNumber: p.number, displayName: p.name, ticketNumber: `Q-${String(p.number).padStart(4, "0")}`, tournamentName: "Тестовый турнир · SHADOW", startingStack: 50000, queueNumber: p.queueNumber };
      } else if (body.command === "seat_next") {
        const p = queue.shift(); p.state = "seated"; p.tableId = body.tableId; p.seatNumber = body.seatNumber; p.queueNumber = null; command = "queue_head_seated";
        result = { participantId: p.id, participantNumber: p.number, displayName: p.name, ticketNumber: `S-${String(p.number).padStart(4, "0")}`, tournamentName: "Тестовый турнир · SHADOW", startingStack: 50000, tableId: body.tableId, tableNumber: 1, seatNumber: body.seatNumber, queueNumber: p.number };
      } else throw new Error(`Unexpected synthetic command ${body.command}`);
      revision += 1;
      events.push({ sequence: revision, command, payload: { ...body, result }, createdAt: new Date().toISOString() });
      return { ...result, revision };
    },
  };
}

async function openSandbox(page, viewport, { mode = "simulation" } = {}) {
  const source = shadowFixture();
  let paired = false;
  let online = true;
  let agentMode = mode;
  let instanceId = "mock-agent-instance-1";
  const jobs = new Map();
  const printRequests = [];
  await page.setViewportSize(viewport);
  await page.route("**/api/admin/floor-control/shadow/sessions**", async route => {
    const request = route.request();
    if (request.method() === "GET" && request.url().endsWith("/sessions")) return route.fulfill({ json: { sessions: [{ id: sessionId, status: "active", revision: source.snapshot().session.revision, createdAt: new Date().toISOString() }] } });
    if (request.method() === "GET") return route.fulfill({ json: source.snapshot() });
    return route.fulfill({ json: source.mutate(request.postDataJSON()) });
  });
  await page.route("http://127.0.0.1:3917/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = { "access-control-allow-origin": "http://127.0.0.1:4179", "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-allow-headers": "content-type,authorization" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (url.pathname === "/health") return online ? route.fulfill({ headers, json: { available: true, paired, mode: agentMode, instanceId } }) : route.fulfill({ status: 503, headers, json: { error: "Агент недоступен" } });
    if (url.pathname === "/api/pair") { paired = request.postDataJSON().code === "TEST-PAIR"; return route.fulfill({ status: paired ? 200 : 401, headers, json: paired ? { token: "mock-print-token" } : { error: "Код не подходит" } }); }
    if (!paired) return route.fulfill({ status: 401, headers, json: { error: "Нет пары" } });
    if (url.pathname === "/api/printers") return route.fulfill({ headers, json: { mode: agentMode, printers: [{ name: "SIMULATED_PRINTER", status: "ready" }, { name: "XP-365B", status: "ready" }] } });
    if (url.pathname === "/api/jobs" && request.method() === "GET") return route.fulfill({ headers, json: { mode: agentMode, template: { widthMm: 80, heightMm: 112 }, jobs: [...jobs.values()] } });
    if (url.pathname === "/api/jobs" && request.method() === "POST") {
      const input = request.postDataJSON();
      if (jobs.has(input.id)) return route.fulfill({ headers, json: { duplicate: true, job: jobs.get(input.id) } });
      const template = { widthMm: 80, heightMm: 112, mediaMode: "continuous" };
      const previewDataUrl = floorTicketDataUrl(await renderFloorTicketPng(input.ticket, template));
      const job = { ...input, template, previewDataUrl, status: "queued", createdAt: new Date().toISOString() }; jobs.set(job.id, job);
      return route.fulfill({ status: 201, headers, json: { duplicate: false, job } });
    }
    if (url.pathname === "/api/test-ticket" && request.method() === "POST") {
      const ticket = { tournamentName: "Тест принтера · SHADOW", nickname: "СИНТЕТИЧЕСКИЙ ИГРОК", ticketNumber: "TEST-LOCAL-01", startingStack: 50000, kind: "seat", tableNumber: 3, seatNumber: 8 };
      const job = { id: "test:unique-ticket", kind: "seat", ticket, status: "queued", createdAt: new Date().toISOString() }; jobs.set(job.id, job);
      return route.fulfill({ status: 201, headers, json: { job } });
    }
    const match = url.pathname.match(/^\/api\/jobs\/(.+)\/(print|reprint)$/);
    if (match) {
      const job = jobs.get(decodeURIComponent(match[1]));
      if (match[2] === "print") {
        const expectedInstanceId = url.searchParams.get("expectedInstanceId");
        if (expectedInstanceId && expectedInstanceId !== instanceId) return route.fulfill({ status: 409, headers, json: { error: "Экземпляр агента изменился до отправки задания", job } });
        printRequests.push({ jobId: job.id, printer: url.searchParams.get("printer"), instanceId });
        job.status = agentMode === "simulation" ? "simulated" : "spooler_submitted";
        job.message = agentMode === "simulation" ? "Симуляция: физической печати не было" : "Тестовый spooler принял заявку; физическая печать не выполнялась";
        return route.fulfill({ headers, json: { job } });
      }
      const copy = { ...job, id: `${job.id}:reprint:explicit`, parentId: job.id, status: "queued" }; jobs.set(copy.id, copy);
      return route.fulfill({ status: 201, headers, json: { job: copy } });
    }
    if (url.pathname === "/api/template") return route.fulfill({ headers, json: { template: request.postDataJSON() } });
    return route.fulfill({ status: 404, headers, json: { error: "Not found" } });
  });
  await page.goto("/");
  await page.locator("#shadow-session").selectOption(sessionId);
  await expect(page.getByRole("heading", { name: /Карта зала · 1 стол/ })).toBeVisible();
  await page.getByText("Настройки агента, очередь билетов и ручная печать билетов игроков").click();
  return { jobs, printRequests, disconnect: () => { online = false; }, reconnect: () => { online = true; }, restartAgent: () => { instanceId = "mock-agent-instance-2"; } };
}

test("Shadow queue and seating events create unique tickets, preview, simulate print and explicit reprint", async ({ page }, testInfo) => {
  const sandbox = await openSandbox(page, { width: 390, height: 844 });
  await page.getByLabel("Код подключения агента").fill("TEST-PAIR");
  await page.getByRole("button", { name: "Подключить" }).click();
  await expect(page.getByText(/Агент подключён/)).toBeVisible();
  await page.getByTestId("shadow-participant-1").getByRole("button", { name: "В физическую очередь" }).click();
  await expect.poll(() => sandbox.jobs.size).toBe(1);
  expect([...sandbox.jobs.values()][0].id).toMatch(/event:\d+:waitlist$/);
  await page.getByLabel("Стол и место для следующего игрока").selectOption({ index: 0 });
  await page.getByRole("button", { name: "Посадить следующего из очереди" }).click();
  await expect.poll(() => sandbox.jobs.size).toBe(2);
  const seatTicket = [...sandbox.jobs.values()].find(job => job.kind === "seat");
  expect(seatTicket.ticket).toMatchObject({ nickname: "TEST Player 001", tableNumber: 1, seatNumber: 1, startingStack: 50000 });
  await page.getByRole("button", { name: "Просмотр" }).first().click();
  const ticketPreview = page.getByRole("img", { name: "Точный PNG-билет, который будет передан драйверу" });
  await expect(ticketPreview).toBeVisible();
  await expect(ticketPreview).toHaveAttribute("src", /^data:image\/png;base64,/);
  await page.screenshot({ path: testInfo.outputPath("ticket-preview-390x844.png"), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: testInfo.outputPath("ticket-preview-1440x900.png"), fullPage: true });
  await page.getByRole("button", { name: "Отправить в симуляцию" }).click();
  await expect(page.getByText(/Симуляция · не печатался/)).toBeVisible();
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Пере-печатать…" }).last().click();
  await expect.poll(() => sandbox.jobs.size).toBe(3);
  await page.getByRole("button", { name: "Создать тестовый билет" }).click();
  await expect(page.getByText("СИНТЕТИЧЕСКИЙ ИГРОК")).toBeVisible();
  await expect.poll(() => sandbox.jobs.size).toBe(4);
});

test("agent interruption keeps the ticket locally and reconnect flushes the same stable identity", async ({ page }) => {
  const sandbox = await openSandbox(page, { width: 1440, height: 900 });
  await page.getByLabel("Код подключения агента").fill("TEST-PAIR");
  await page.getByRole("button", { name: "Подключить" }).click();
  await expect(page.getByText(/Агент подключён/)).toBeVisible();
  sandbox.disconnect();
  await expect(page.getByText("Агент недоступен").first()).toBeVisible({ timeout: 5000 });
  await page.getByTestId("shadow-participant-1").getByRole("button", { name: "В физическую очередь" }).click();
  await expect(page.getByText(/остаются в браузерной очереди/)).toBeVisible();
  expect(sandbox.jobs.size).toBe(0);
  sandbox.reconnect();
  await expect.poll(() => sandbox.jobs.size, { timeout: 10000 }).toBe(1);
  expect([...sandbox.jobs.values()][0].id).toMatch(/event:\d+:waitlist$/);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => sandbox.jobs.size).toBe(1);
});

async function openAutoPrintSandbox(page) {
  const sandbox = await openSandbox(page, { width: 1440, height: 900 }, { mode: "spooler" });
  await page.getByLabel("Код подключения агента").fill("TEST-PAIR");
  await page.getByRole("button", { name: "Подключить" }).click();
  await expect(page.getByText(/Агент подключён/)).toBeVisible();
  await page.getByLabel("Автоматически печатать только новые билеты").check();
  return sandbox;
}

test("turning automatic print OFF during delayed outbox submission cancels the print callback", async ({ page }) => {
  const sandbox = await openSandbox(page, { width: 1440, height: 900 }, { mode: "spooler" });
  await page.getByLabel("Код подключения агента").fill("TEST-PAIR");
  await page.getByRole("button", { name: "Подключить" }).click();
  await expect(page.getByText(/Агент подключён/)).toBeVisible();
  await page.getByLabel("Автоматически печатать только новые билеты").check();

  let release;
  let seen;
  const gate = new Promise(resolve => { release = resolve; });
  const requestSeen = new Promise(resolve => { seen = resolve; });
  let delayed = false;
  await page.route("http://127.0.0.1:3917/api/jobs", async route => {
    if (route.request().method() === "POST" && !delayed) {
      delayed = true;
      seen();
      await gate;
    }
    await route.fallback();
  });
  await page.getByTestId("shadow-participant-1").getByRole("button", { name: "В физическую очередь" }).click();
  await requestSeen;
  await page.getByLabel("Автоматически печатать только новые билеты").uncheck();
  release();
  await expect.poll(() => sandbox.jobs.size).toBe(1);
  await page.waitForTimeout(250);
  expect(sandbox.printRequests).toHaveLength(0);
});

test("printer change during delayed preflight prevents automatic submission", async ({ page }) => {
  const sandbox = await openAutoPrintSandbox(page);
  let release;
  let seen;
  const gate = new Promise(resolve => { release = resolve; });
  const requestSeen = new Promise(resolve => { seen = resolve; });
  let delayed = false;
  await page.route("http://127.0.0.1:3917/api/printers", async route => {
    if (route.request().method() === "GET" && !delayed) { delayed = true; seen(); await gate; }
    await route.continue();
  });
  // The ticket already exists in this fixture's outbox. Trigger a fresh synthetic event after interception.
  await page.getByTestId("shadow-participant-2").getByRole("button", { name: "В физическую очередь" }).click();
  await requestSeen;
  await page.getByLabel("Принтер").selectOption("XP-365B");
  release();
  await page.waitForTimeout(250);
  expect(sandbox.printRequests).toHaveLength(0);
});

test("agent restart during delayed preflight prevents submission to a new instance", async ({ page }) => {
  const sandbox = await openAutoPrintSandbox(page);
  let release;
  let seen;
  const gate = new Promise(resolve => { release = resolve; });
  const requestSeen = new Promise(resolve => { seen = resolve; });
  let delayed = false;
  await page.route("http://127.0.0.1:3917/api/printers", async route => {
    if (route.request().method() === "GET" && !delayed) { delayed = true; seen(); await gate; }
    await route.continue();
  });
  await page.getByTestId("shadow-participant-2").getByRole("button", { name: "В физическую очередь" }).click();
  await requestSeen;
  sandbox.restartAgent();
  release();
  await page.waitForTimeout(250);
  expect(sandbox.printRequests).toHaveLength(0);
});

test("disconnect during delayed preflight prevents automatic submission", async ({ page }) => {
  const sandbox = await openAutoPrintSandbox(page);
  let release;
  let seen;
  const gate = new Promise(resolve => { release = resolve; });
  const requestSeen = new Promise(resolve => { seen = resolve; });
  let delayed = false;
  await page.route("http://127.0.0.1:3917/api/printers", async route => {
    if (route.request().method() === "GET" && !delayed) { delayed = true; seen(); await gate; }
    await route.continue();
  });
  await page.getByTestId("shadow-participant-2").getByRole("button", { name: "В физическую очередь" }).click();
  await requestSeen;
  sandbox.disconnect();
  release();
  await page.waitForTimeout(250);
  expect(sandbox.printRequests).toHaveLength(0);
});
