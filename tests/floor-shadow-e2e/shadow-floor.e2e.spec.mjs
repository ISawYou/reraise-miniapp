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
