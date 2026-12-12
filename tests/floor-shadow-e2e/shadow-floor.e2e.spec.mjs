import { createHmac } from "node:crypto";
import postgres from "postgres";
import { expect, test } from "@playwright/test";

const adminId = "00000000-0000-4000-8000-000000000901";
const playerId = "00000000-0000-4000-8000-000000000902";
const cookieValue = id => `${id}.${createHmac("sha256", process.env.SESSION_SECRET).update(id).digest("hex")}`;
const canonicalTables = [
  "players", "tournaments", "registrations", "tournament_attendance", "tournament_live_entries",
  "tournament_rebuy_state", "tournament_player_eliminations", "tournament_operations", "tournament_operation_audit",
  "tournament_late_registration", "tournament_pko_events", "results", "seasons", "season_rating_exclusions",
  "player_achievements", "dealer_profiles", "dealer_shifts", "admin_shifts",
];

async function addSessionCookie(page, id) {
  await page.context().addCookies([{
    name: "reraise_session", value: cookieValue(id), domain: "127.0.0.1", path: "/",
    httpOnly: true, secure: false, sameSite: "Lax",
  }]);
}

async function canonicalFingerprint(sql) {
  const rows = await Promise.all(canonicalTables.map(async table => {
    const [row] = await sql.unsafe(`SELECT count(*)::int AS count, md5(COALESCE(string_agg(to_jsonb(t)::text, '' ORDER BY to_jsonb(t)::text), '')) AS fingerprint FROM public."${table}" AS t`);
    return [table, { count: row.count, fingerprint: row.fingerprint }];
  }));
  return Object.fromEntries(rows);
}

test("@off admin sees disabled feature and actual API denies it", async ({ page }) => {
  await addSessionCookie(page, adminId);
  await page.goto("/admin/floor-control/shadow");
  await expect(page.getByText("Shadow Floor Control выключен серверной настройкой.")).toBeVisible();
  const response = await page.request.get("/api/admin/floor-control/shadow/sessions");
  expect(response.status()).toBe(404);
});

test("non-admin is denied by actual Shadow API routes", async ({ page }) => {
  await addSessionCookie(page, playerId);
  const response = await page.request.get("/api/admin/floor-control/shadow/sessions");
  expect(response.status()).toBe(403);
});

test("signed admin runs isolated session end-to-end through Next.js and PostgreSQL", async ({ page }) => {
  const sql = postgres(process.env.DATABASE_URL, { max: 1 });
  const before = await canonicalFingerprint(sql);
  for (const [table, value] of Object.entries(before)) expect(value.count, `${table} must have non-empty canonical fixture rows`).toBeGreaterThan(0);
  try {
    await addSessionCookie(page, adminId);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/floor-control/shadow");
    await expect(page.getByRole("heading", { name: "Тестовый контроль зала" })).toBeVisible();
    await page.getByRole("button", { name: "Новая тестовая сессия" }).click();
    await expect(page.getByRole("heading", { name: "Карта зала · 5 столов" })).toBeVisible();

    for (let i = 1; i <= 3; i += 1) {
      const name = `TEST Player ${String(i).padStart(3, "0")}`;
      await page.getByRole("button", { name: "＋ Тестовый игрок" }).click();
      await expect(page.getByText(name, { exact: true })).toBeVisible();
      const row = page.getByTestId(`shadow-participant-${i}`);
      await row.getByRole("button", { name: "Симулировать приход" }).click();
      await expect(row.getByText("Приход отмечен")).toBeVisible();
      await row.getByRole("button", { name: "В физическую очередь" }).click();
    }
    await expect(page.getByText(/Следующий: #1 TEST Player 001/)).toBeVisible();
    await page.getByRole("button", { name: "Посадить следующего из очереди" }).click();
    await expect(page.getByTestId("shadow-seat-1-1")).toContainText("TEST Player 001");
    await expect(page.getByText(/Следующий: #2 TEST Player 002/)).toBeVisible();
    await page.getByRole("button", { name: "Посадить следующего из очереди" }).click();
    await expect(page.getByTestId("shadow-seat-1-2")).toContainText("TEST Player 002");

    await page.getByTestId("shadow-participant-1").getByRole("button").first().click();
    await page.getByTestId("shadow-seat-1-3").click();
    await expect(page.getByTestId("shadow-seat-1-3")).toContainText("TEST Player 001");
    await page.getByTestId("shadow-seat-1-2").click();
    await expect(page.getByTestId("shadow-seat-1-2")).toContainText("TEST Player 001");
    await expect(page.getByTestId("shadow-seat-1-3")).toContainText("TEST Player 002");

    const first = page.getByTestId("shadow-participant-1");
    await first.getByRole("button", { name: "Освободить место" }).click();
    await expect(first).toContainText("Без места");
    const sessionId = await page.locator("#shadow-session option").nth(1).getAttribute("value");
    expect(sessionId).toBeTruthy();
    await page.screenshot({ path: test.info().outputPath("shadow-admin-live-state.png"), fullPage: true });

    await page.reload();
    await page.locator("#shadow-session").selectOption(sessionId);
    await expect(page.getByTestId("shadow-participant-1")).toContainText("Без места");
    await expect(page.getByTestId("shadow-seat-1-2")).toContainText("Свободно");
    await expect(page.getByTestId("shadow-seat-1-3")).toContainText("TEST Player 002");
    page.once("dialog", dialog => dialog.accept());
    await page.getByRole("button", { name: "Архивировать сессию" }).click();
    await expect(page.getByText("Сессия закрыта · только просмотр")).toBeVisible();

    const closedMutation = await page.request.post(`/api/admin/floor-control/shadow/sessions/${sessionId}/commands`, {
      headers: { "content-type": "application/json", "idempotency-key": "e2e-archived-mutation" },
      data: { command: "add_participant", expectedRevision: 0 },
    });
    expect(closedMutation.status()).toBe(409);
    expect((await closedMutation.json()).error).toMatch(/сессия закрыта/i);
    expect(await canonicalFingerprint(sql)).toEqual(before);
  } finally {
    await sql.end();
  }
});

test("real Next/PostgreSQL synthetic events sync to the local print agent without backlog duplication", async ({ page }) => {
  const { createPrintAgent } = await import("../../scripts/floor-print-agent.mjs");
  const dir = await (await import("node:fs/promises")).mkdtemp((await import("node:path")).join((await import("node:os")).tmpdir(), "reraise-print-e2e-"));
  let pairCode = "";
  let agent = await createPrintAgent({ stateDir: dir, mode: "simulation", port: 3917, onPairingCode: code => { pairCode = code; } });
  try {
    await addSessionCookie(page, adminId);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/floor-control/shadow");
    await page.getByRole("button", { name: "Новая тестовая сессия" }).click();
    await expect(page.getByRole("heading", { name: "Карта зала · 5 столов" })).toBeVisible();
    await page.getByLabel("Код подключения агента").fill(pairCode);
    await page.getByRole("button", { name: "Подключить" }).click();
    await expect(page.getByText(/Локальный агент подключён/)).toBeVisible();

    let releaseFirstPost;
    let firstPostSeenResolve;
    const firstPostSeen = new Promise(resolve => { firstPostSeenResolve = resolve; });
    const firstPostGate = new Promise(resolve => { releaseFirstPost = resolve; });
    let held = false;
    await page.route("http://127.0.0.1:3917/api/jobs", async route => {
      if (route.request().method() === "POST" && !held) {
        held = true;
        firstPostSeenResolve();
        await firstPostGate;
      }
      await route.continue();
    });

    const sessionId = await page.locator("#shadow-session").inputValue();
    await page.getByRole("button", { name: "＋ Тестовый игрок" }).click();
    await expect(page.getByTestId("shadow-participant-1")).toBeVisible();
    await page.getByRole("button", { name: "＋ Тестовый игрок" }).click();
    await expect(page.getByTestId("shadow-participant-2")).toBeVisible();
    const loaded = await page.request.get(`/api/admin/floor-control/shadow/sessions/${sessionId}`).then(response => response.json());
    const expectedRevision = loaded.session.revision;
    const arrivalResponses = await Promise.all(loaded.participants.map((participant, index) => page.request.post(`/api/admin/floor-control/shadow/sessions/${sessionId}/commands`, {
      headers: { "content-type": "application/json", "idempotency-key": `print-e2e-concurrent-arrival-${index}` },
      data: { command: "simulate_arrival", expectedRevision, participantId: participant.id },
    })));
    expect(arrivalResponses.map(response => response.status()).sort()).toEqual([200, 409]);
    await page.reload();
    await page.locator("#shadow-session").selectOption(sessionId);
    await expect(page.getByTestId("shadow-participant-1")).toBeVisible();
    const statuses = await Promise.all([1, 2].map(number => page.getByTestId(`shadow-participant-${number}`).innerText()));
    expect(statuses.filter(text => text.includes("Приход отмечен"))).toHaveLength(1);
    for (const number of [1, 2]) {
      const arrivalRow = page.getByTestId(`shadow-participant-${number}`);
      if ((await arrivalRow.innerText()).includes("Ещё не пришёл")) await arrivalRow.getByRole("button", { name: "Симулировать приход" }).click();
    }
    let canonical = await page.request.get(`/api/admin/floor-control/shadow/sessions/${sessionId}`).then(response => response.json());
    for (const participant of canonical.participants) {
      if (participant.arrivedAt) continue;
      let arrival = await page.request.post(`/api/admin/floor-control/shadow/sessions/${sessionId}/commands`, {
        headers: { "content-type": "application/json", "idempotency-key": `print-e2e-ensure-arrival-${participant.number}` },
        data: { command: "simulate_arrival", expectedRevision: canonical.session.revision, participantId: participant.id },
      });
      if (arrival.status() === 409) {
        canonical = await page.request.get(`/api/admin/floor-control/shadow/sessions/${sessionId}`).then(response => response.json());
        if (canonical.participants.find(current => current.id === participant.id)?.arrivedAt) continue;
        arrival = await page.request.post(`/api/admin/floor-control/shadow/sessions/${sessionId}/commands`, {
          headers: { "content-type": "application/json", "idempotency-key": `print-e2e-ensure-arrival-${participant.number}` },
          data: { command: "simulate_arrival", expectedRevision: canonical.session.revision, participantId: participant.id },
        });
      }
      expect(arrival.status()).toBe(200);
      canonical = await page.request.get(`/api/admin/floor-control/shadow/sessions/${sessionId}`).then(response => response.json());
    }
    expect(canonical.participants.filter(participant => participant.arrivedAt)).toHaveLength(2);
    await page.reload();
    await page.locator("#shadow-session").selectOption(sessionId);
    await expect(page.getByTestId("shadow-participant-1")).toContainText("Приход отмечен");
    await expect(page.getByTestId("shadow-participant-2")).toContainText("Приход отмечен");
    const row = page.getByTestId("shadow-participant-1");
    await row.getByRole("button", { name: "В физическую очередь" }).click();
    await firstPostSeen;
    const racePending = { id: "shadow:concurrent-new-event:event:999:waitlist", kind: "waitlist", ticket: { tournamentName: "Тест · SHADOW", nickname: "Поздно добавлен", ticketNumber: "Q-0999", startingStack: 50000, kind: "waitlist" } };
    await page.evaluate(({ key, item }) => { const outbox = JSON.parse(localStorage.getItem(key) || JSON.stringify({ cursors: {}, pending: [] })); outbox.pending.push(item); localStorage.setItem(key, JSON.stringify(outbox)); }, { key: "reraise.floor.print.agent.outbox.v1", item: racePending });
    releaseFirstPost();
    await expect(page.getByText("TEST Player 001 · Q-0001")).toBeVisible();
    await page.waitForTimeout(100);
    const afterFlush = await page.evaluate(key => JSON.parse(localStorage.getItem(key) || "{}").pending || [], "reraise.floor.print.agent.outbox.v1");
    expect(afterFlush.some(item => item.id === racePending.id)).toBeTruthy();
    await page.evaluate(({ key, id }) => { const outbox = JSON.parse(localStorage.getItem(key) || JSON.stringify({ cursors: {}, pending: [] })); outbox.pending = outbox.pending.filter(item => item.id !== id); localStorage.setItem(key, JSON.stringify(outbox)); }, { key: "reraise.floor.print.agent.outbox.v1", id: racePending.id });

    // Refresh the canonical session revision before issuing the next serialized staff command.
    await page.reload();
    await page.locator("#shadow-session").selectOption(sessionId);
    await expect(page.getByTestId("shadow-participant-2")).toBeVisible();
    const second = page.getByTestId("shadow-participant-2");
    await second.getByRole("button", { name: "В физическую очередь" }).click();
    await expect.poll(async () => page.request.get(`/api/admin/floor-control/shadow/sessions/${sessionId}`).then(response => response.json()).then(data => data.queue.length)).toBe(2);
    const queuedSnapshot = await page.request.get(`/api/admin/floor-control/shadow/sessions/${sessionId}`).then(response => response.json());
    const fifoHead = queuedSnapshot.queue[0];
    await page.getByRole("button", { name: "Посадить следующего из очереди" }).click();
    await expect(page.getByTestId("shadow-seat-1-1")).toContainText(fifoHead.displayName);
    const seatedRow = page.getByTestId(`shadow-participant-${fifoHead.participantNumber}`);
    await expect(page.getByRole("region", { name: "Тестовая печать билетов" }).getByText("Стол 1 · место 1", { exact: true })).toBeVisible();
    await seatedRow.getByRole("button").first().click();
    await page.getByTestId("shadow-seat-1-2").click();
    await expect(page.getByTestId("shadow-seat-1-2")).toContainText(fifoHead.displayName);
    await expect(page.getByRole("region", { name: "Тестовая печать билетов" }).getByText("Стол 1 · место 1", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Просмотр" }).first().click();
    await expect(page.frameLocator("iframe[title=\"Предпросмотр синтетического билета\"]").locator("body")).toContainText(fifoHead.displayName);
    await page.screenshot({ path: test.info().outputPath("actual-print-agent-next-postgres-preview-1440.png"), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(mobileOverflow).toBe(false);
    await page.screenshot({ path: test.info().outputPath("actual-print-agent-next-postgres-preview-390.png"), fullPage: true });
    await page.getByRole("button", { name: /Отправить в симуляцию/ }).click();
    await expect(page.getByText(/Симуляция: физической печати не было/)).toBeVisible();
    page.once("dialog", dialog => dialog.accept());
    await page.getByRole("button", { name: /Пере-печатать/ }).first().click();
    await expect(page.getByText(/Создано отдельное задание повторной печати/)).toBeVisible();

    const stateDir = agent.stateDir;
    await agent.close();
    agent = await createPrintAgent({ stateDir, mode: "simulation", port: 3917, onPairingCode: code => { pairCode = code; } });
    await page.reload();
    await page.locator("#shadow-session").selectOption(sessionId);
    const seatTicket = `${fifoHead.displayName} · S-${String(fifoHead.participantNumber).padStart(4, "0")}`;
    await expect(page.getByText(seatTicket).first()).toBeVisible();
    const jobList = await fetch(`http://127.0.0.1:3917/api/jobs`, { headers: { origin: "http://127.0.0.1:4181", authorization: `Bearer ${await page.evaluate(() => localStorage.getItem("reraise.floor.print.agent.token.v1"))}` } }).then(response => response.json());
    expect(jobList.jobs.filter(job => job.id.includes("reprint")).length).toBe(1);
  } finally {
    await agent.close();
    await (await import("node:fs/promises")).rm(dir, { recursive: true, force: true });
  }
});
