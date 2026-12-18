import { createHmac } from "node:crypto";
import postgres from "postgres";
import { expect, test } from "@playwright/test";

const adminId = "00000000-0000-4000-8000-000000000901";
const playerId = "00000000-0000-4000-8000-000000000902";
const operatorId = "00000000-0000-4000-8000-000000000903";
const dealerId = "00000000-0000-4000-8000-000000000904";
const cookieValue = id => `${id}.${createHmac("sha256", process.env.SESSION_SECRET).update(id).digest("hex")}`;
const canonicalTables = [
  "players", "tournaments", "registrations", "tournament_attendance", "tournament_live_entries",
  "tournament_rebuy_state", "tournament_player_eliminations", "tournament_operations", "tournament_operation_audit",
  "tournament_late_registration", "tournament_pko_events", "results", "seasons", "season_rating_exclusions",
  "player_achievements", "dealer_profiles", "dealer_shifts", "admin_shifts",
];

function assertDisposableDatabase() {
  const databaseUrl = process.env.DATABASE_URL;
  if (process.env.FLOOR_SHADOW_DISPOSABLE_DATABASE !== "true" || process.env.CI !== "true" || !databaseUrl) {
    throw new Error("E2E database access requires CI and FLOOR_SHADOW_DISPOSABLE_DATABASE=true");
  }
  const target = new URL(databaseUrl);
  if (!["localhost", "127.0.0.1", "postgres"].includes(target.hostname) || target.pathname !== "/reraise" || target.username !== "reraise") {
    throw new Error("E2E database access is limited to disposable local reraise");
  }
}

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
  assertDisposableDatabase();
  const sql = postgres(process.env.DATABASE_URL, { max: 1 });
  const before = await canonicalFingerprint(sql);
  for (const [table, value] of Object.entries(before)) expect(value.count, `${table} must have non-empty canonical fixture rows`).toBeGreaterThan(0);
  try {
    await addSessionCookie(page, adminId);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/floor-control/shadow");
    await expect(page.getByRole("heading", { name: "Тестовый контроль зала" })).toBeVisible();
    await page.getByRole("button", { name: "Новая synthetic-сессия" }).click();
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


test("Front Desk, Pit Boss and table-scoped Dealer use signed identities and synthetic APIs only", async ({ page }) => {
  const sql = postgres(process.env.DATABASE_URL, { max: 1 });
  const before = await canonicalFingerprint(sql);
  try {
    await addSessionCookie(page, adminId);
    await page.goto("/admin/floor-control/shadow");
    await page.getByLabel("Подготовить столов").selectOption({ label: "1 из 5 в зале" });
    await page.getByRole("button", { name: "Новая synthetic-сессия" }).click();
    await expect(page.getByRole("heading", { name: "Карта зала · 5 столов" })).toBeVisible();
    const sessionId = await page.locator("#shadow-session").inputValue();
    const added = await page.request.post(`/api/admin/floor-control/shadow/sessions/${sessionId}/commands`, {
      headers: { "content-type": "application/json", "idempotency-key": "staff-e2e-add-participant" },
      data: { command: "add_participant", expectedRevision: 1 },
    });
    expect(added.status()).toBe(200);
    const participant = await added.json();
    const secondAddedResponse = await page.request.post(`/api/admin/floor-control/shadow/sessions/${sessionId}/commands`, {
      headers: { "content-type": "application/json", "idempotency-key": "staff-e2e-add-pko-victim" },
      data: { command: "add_participant", expectedRevision: participant.revision },
    });
    expect(secondAddedResponse.status()).toBe(200);
    const secondParticipant = await secondAddedResponse.json();
    const secondArrivedResponse = await page.request.post(`/api/admin/floor-control/shadow/sessions/${sessionId}/commands`, {
      headers: { "content-type": "application/json", "idempotency-key": "staff-e2e-arrive-pko-victim" },
      data: { command: "simulate_arrival", expectedRevision: secondParticipant.revision, participantId: secondParticipant.participantId },
    });
    expect(secondArrivedResponse.status()).toBe(200);
    const afterSecondArrival = await page.request.get(`/api/admin/floor-control/shadow/sessions/${sessionId}`).then(r => r.json());
    const frontGrant = await page.request.post("/api/admin/floor-control/shadow/staff-grants", {
      headers: { "content-type": "application/json", "idempotency-key": "staff-e2e-front-grant" },
      data: { sessionId, expectedRevision: afterSecondArrival.session.revision, targetActorId: operatorId, capability: "front_desk", grantId: "00000000-0000-4000-8000-000000000951", expiresAt: new Date(Date.now() + 3600000).toISOString() },
    });
    expect(frontGrant.status()).toBe(200);

    await addSessionCookie(page, operatorId);
    expect((await page.request.get("/api/admin/floor-control/shadow/staff/sessions")).status()).toBe(200);
    expect((await page.request.get(`/api/admin/floor-control/shadow/staff/sessions/${sessionId}/pko`)).status()).toBe(403);
    expect((await page.request.post("/api/admin/floor-control/shadow/staff-grants", { headers: { "content-type": "application/json", "idempotency-key": "operator-cannot-grant" }, data: {} })).status()).toBe(403);
    await page.goto("/admin/floor-control/shadow/staff");
    await expect(page.getByRole("heading", { name: "Приём игроков" })).toBeVisible();
    const row = page.getByTestId("staff-participant-1");
    let firstStaffPost = true;
    let firstStaffKey = "";
    let firstStaffBody;
    let retryStaffKey = "";
    let retryStaffBody;
    await page.route(`**/api/admin/floor-control/shadow/staff/sessions/${sessionId}/commands`, async route => {
      if (route.request().method() !== "POST") return route.continue();
      if (firstStaffPost) {
        firstStaffPost = false;
        firstStaffKey = route.request().headers()["idempotency-key"];
        firstStaffBody = route.request().postDataJSON();
        await route.fetch();
        return route.abort();
      }
      retryStaffKey = route.request().headers()["idempotency-key"];
      retryStaffBody = route.request().postDataJSON();
      return route.continue();
    });
    await row.getByRole("button", { name: "Принять и посадить" }).click();
    await expect(page.getByRole("button", { name: "Повторить ту же операцию" })).toBeVisible();
    await page.getByRole("button", { name: "Повторить ту же операцию" }).click();
    await expect(row).toContainText("Пришёл");
    expect(retryStaffKey).toBe(firstStaffKey);
    expect(retryStaffBody).toEqual(firstStaffBody);
    const afterRetry = await page.request.get(`/api/admin/floor-control/shadow/staff/sessions/${sessionId}`).then(r => r.json());
    expect(afterRetry.events.filter((event) => event.command === "player_admitted" && event.payload.participantId === participant.participantId)).toHaveLength(1);
    expect(afterRetry.participants.find(current => current.id === participant.participantId)).toMatchObject({ state: "seated" });
    await page.unroute(`**/api/admin/floor-control/shadow/staff/sessions/${sessionId}/commands`);

    await addSessionCookie(page, adminId);
    const afterFront = await page.request.get(`/api/admin/floor-control/shadow/sessions/${sessionId}`).then(r => r.json());
    const pitGrant = await page.request.post("/api/admin/floor-control/shadow/staff-grants", {
      headers: { "content-type": "application/json", "idempotency-key": "staff-e2e-pit-grant" },
      data: { sessionId, expectedRevision: afterFront.session.revision, targetActorId: operatorId, capability: "pit_boss", grantId: "00000000-0000-4000-8000-000000000952", expiresAt: new Date(Date.now() + 3600000).toISOString() },
    });
    expect(pitGrant.status()).toBe(200);
    await addSessionCookie(page, operatorId);
    await page.goto("/admin/floor-control/shadow/staff");
    await expect(page.getByRole("button", { name: "Добавить стол" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Синтетический журнал PKO" })).toBeVisible();
    const pkoUrl = `/api/admin/floor-control/shadow/staff/sessions/${sessionId}/pko`;
    const pkoPlayerOne = page.getByTestId(`synthetic-pko-player-${participant.participantId}`);
    const pkoPlayerTwo = page.getByTestId(`synthetic-pko-player-${secondParticipant.participantId}`);
    await pkoPlayerOne.getByRole("button", { name: "Первый вход" }).click();
    await expect.poll(async () => (await page.request.get(pkoUrl).then(response => response.json())).snapshot.entries.length).toBe(1);
    await pkoPlayerTwo.getByRole("button", { name: "Первый вход" }).click();
    await expect.poll(async () => (await page.request.get(pkoUrl).then(response => response.json())).snapshot.entries.length).toBe(2);
    await expect(page.getByText(/Синтетическое событие записано/).last()).toBeVisible();
    const ledgerAfterEntries = await page.request.get(pkoUrl).then(r => r.json());
    expect(ledgerAfterEntries.snapshot.entries).toHaveLength(2);
    const victim = ledgerAfterEntries.snapshot.entries.find(entry => entry.playerId === secondParticipant.participantId);
    const recipient = ledgerAfterEntries.snapshot.entries.find(entry => entry.playerId === participant.participantId);
    await page.getByLabel("Выбывший вход").selectOption(victim.entryId);
    await page.getByLabel("Получатель нокаута").selectOption(recipient.entryId);
    await page.getByRole("button", { name: /Зафиксировать обычный KO/ }).click();
    await expect(page.getByText(/Синтетическое событие записано/).last()).toBeVisible();
    const ledgerAfterKo = await page.request.get(`/api/admin/floor-control/shadow/staff/sessions/${sessionId}/pko`).then(r => r.json());
    expect(ledgerAfterKo.snapshot.entries.find(entry => entry.entryId === victim.entryId).status).toBe("eliminated");
    page.once("dialog", dialog => dialog.accept());
    await page.getByRole("button", { name: "Завершить и выплатить остаток победителю" }).click();
    await expect.poll(async () => {
      const response = await page.request.get(`/api/admin/floor-control/shadow/staff/sessions/${sessionId}/pko`);
      if (!response.ok()) return null;
      const { snapshot } = await response.json();
      return snapshot.finished && snapshot.outstandingBounty === 0;
    }).toBe(true);
    const finishedLedger = await page.request.get(`/api/admin/floor-control/shadow/staff/sessions/${sessionId}/pko`).then(r => r.json());
    expect(finishedLedger.snapshot).toMatchObject({ finished: true, outstandingBounty: 0 });
    await expect.poll(async () => {
      const state = await page.request.get(`/api/admin/floor-control/shadow/staff/sessions/${sessionId}`).then(r => r.json());
      return state.participants.find(current => current.id === participant.participantId)?.state ?? null;
    }).toBe("seated");
    await expect(page.getByTestId("staff-participant-1")).toContainText(/стол 1/i);
    await page.getByRole("button", { name: "Добавить стол" }).click();
    const table6 = page.locator("article").filter({ hasText: "Стол 6" });
    await expect(table6).toBeVisible();
    page.once("dialog", dialog => dialog.accept());
    await table6.getByRole("button", { name: "Убрать из пула" }).click();
    await expect(page.getByText("Закрыт").first()).toBeVisible();
    await expect(page.getByText("Добавлен синтетический стол")).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("front-desk-pit-boss-synthetic.png"), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath("front-desk-pit-boss-synthetic-390.png"), fullPage: true });

    await addSessionCookie(page, adminId);
    const latest = await page.request.get(`/api/admin/floor-control/shadow/sessions/${sessionId}`).then(r => r.json());
    const tableId = latest.tables[0].id;
    const dealerGrant = await page.request.post("/api/admin/floor-control/shadow/staff-grants", {
      headers: { "content-type": "application/json", "idempotency-key": "staff-e2e-dealer-grant" },
      data: { sessionId, expectedRevision: latest.session.revision, targetActorId: dealerId, capability: "dealer_view", tableId, grantId: "00000000-0000-4000-8000-000000000953", expiresAt: new Date(Date.now() + 3600000).toISOString() },
    });
    expect(dealerGrant.status()).toBe(200);
    await addSessionCookie(page, dealerId);
    const dealerList = await page.request.get("/api/floor-control/shadow/dealer/sessions");
    expect(dealerList.status()).toBe(200);
    expect((await dealerList.json()).sessions).toHaveLength(1);
    await page.goto("/dealer/shadow-floor");
    await expect(page.getByRole("heading", { name: "Дилер · назначенный стол" })).toBeVisible();
    await expect(page.getByText("Стол 1", { exact: false }).first()).toBeVisible();
    await expect(page.getByText("TEST Player 001")).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("dealer-scoped-table.png"), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath("dealer-scoped-table-390.png"), fullPage: true });

    await addSessionCookie(page, adminId);
    const withDealer = await page.request.get(`/api/admin/floor-control/shadow/sessions/${sessionId}`).then(r => r.json());
    const revoked = await page.request.delete(`/api/admin/floor-control/shadow/staff-grants/${sessionId}/00000000-0000-4000-8000-000000000953`, {
      headers: { "content-type": "application/json", "idempotency-key": "staff-e2e-revoke-dealer" },
      data: { expectedRevision: withDealer.session.revision },
    });
    expect(revoked.status()).toBe(200);
    await addSessionCookie(page, dealerId);
    expect((await page.request.get(`/api/floor-control/shadow/dealer/sessions/${sessionId}`)).status()).toBe(403);
    expect(await canonicalFingerprint(sql)).toEqual(before);
  } finally { await sql.end(); }
});

test("real Next/PostgreSQL synthetic events sync to the local print agent without backlog duplication", async ({ page }) => {
  assertDisposableDatabase();
  const { createPrintAgent } = await import("../../scripts/floor-print-agent.mjs");
  const dir = await (await import("node:fs/promises")).mkdtemp((await import("node:path")).join((await import("node:os")).tmpdir(), "reraise-print-e2e-"));
  let pairCode = "";
  let agent = await createPrintAgent({ stateDir: dir, mode: "simulation", port: 3917, onPairingCode: code => { pairCode = code; } });
  try {
    await addSessionCookie(page, adminId);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/floor-control/shadow");
    await page.getByRole("button", { name: "Новая synthetic-сессия" }).click();
    await expect(page.getByRole("heading", { name: "Карта зала · 5 столов" })).toBeVisible();
    await page.getByText("Настройки агента, очередь билетов и ручная печать билетов игроков").click();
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
    await page.getByText("Настройки агента, очередь билетов и ручная печать билетов игроков").click();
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
    await page.getByText("Настройки агента, очередь билетов и ручная печать билетов игроков").click();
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
    const ticketPreview = page.getByRole("img", { name: "Точный PNG-билет, который будет передан драйверу" });
    await expect(ticketPreview).toBeVisible();
    expect(await ticketPreview.getAttribute("src")).toMatch(/^data:image\/png;base64,/);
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
    await page.getByText("Настройки агента, очередь билетов и ручная печать билетов игроков").click();
    const seatTicket = `${fifoHead.displayName} · S-${String(fifoHead.participantNumber).padStart(4, "0")}`;
    await expect(page.getByText(seatTicket).first()).toBeVisible();
    const jobList = await fetch(`http://127.0.0.1:3917/api/jobs`, { headers: { origin: "http://127.0.0.1:4181", authorization: `Bearer ${await page.evaluate(() => localStorage.getItem("reraise.floor.print.agent.token.v1"))}` } }).then(response => response.json());
    expect(jobList.jobs.filter(job => job.id.includes("reprint")).length).toBe(1);
  } finally {
    await agent.close();
    await (await import("node:fs/promises")).rm(dir, { recursive: true, force: true });
  }
});
