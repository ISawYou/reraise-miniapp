import { createHmac } from "node:crypto";
import { mkdir } from "node:fs/promises";
import postgres from "postgres";
import { expect, test, webkit } from "@playwright/test";

const ownerId = "00000000-0000-4000-8000-000000000721";
const visitorId = "00000000-0000-4000-8000-000000000722";
const bountyLeaderId = "00000000-0000-4000-8000-000000000724";
const cookieValue = id => `${id}.${createHmac("sha256", process.env.SESSION_SECRET).update(id).digest("hex")}`;
const screenshotDir = "artifacts/trophy-collection/screenshots";

async function authenticateAs(page, playerId) {
  await page.context().addCookies([{
    name: "reraise_session", value: cookieValue(playerId), domain: "127.0.0.1", path: "/",
    httpOnly: true, secure: false, sameSite: "Lax",
  }]);
}

test("authenticated own and visitor profiles show the actual canonical trophy collection and history", async ({ page, browser }) => {
  await mkdir(screenshotDir, { recursive: true });
  page.on("pageerror", error => console.error("browser-page-error:", error.message));
  page.on("requestfailed", request => console.error("browser-request-failed:", request.url(), request.failure()?.errorText));
  page.on("response", response => {
    if (response.status() >= 500) console.error("browser-http-error:", response.status(), response.url());
  });
  const sql = postgres(process.env.DATABASE_URL, { max: 1 });
  try {
    const before = await sql`SELECT count(*)::int AS count FROM results WHERE player_id = ${ownerId}`;
    expect(before[0].count).toBe(4);

    await authenticateAs(page, ownerId);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/players/${ownerId}`);
    await expect(page.getByTestId("profile-trophy-collection")).toContainText("4 победы · 13 форматов");
    const compactMedals = await page.getByTestId("profile-trophy-collection").locator("[data-earned='true']").evaluateAll(nodes => nodes.map(node => {
      const { x, y, width, height } = node.getBoundingClientRect();
      return { x, y, right: x + width, bottom: y + height };
    }));
    for (let first = 0; first < compactMedals.length; first += 1) {
      for (let second = first + 1; second < compactMedals.length; second += 1) {
        const a = compactMedals[first];
        const b = compactMedals[second];
        expect(a.right <= b.x || b.right <= a.x || a.bottom <= b.y || b.bottom <= a.y, "compact trophy art must not overlap").toBe(true);
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `${screenshotDir}/profile-owner-390.png`, fullPage: true });

    await page.getByTestId("profile-trophy-collection").click();
    await expect(page.getByRole("heading", { name: "Трофеи турниров" })).toBeVisible();
    await expect(page.getByTestId("trophy-classic")).toContainText("2 победы");
    await expect(page.getByTestId("trophy-phoenix")).toContainText("0 побед");
    await expect(page.locator("[data-earned='false']")).toHaveCount(10);
    const formatCards = page.locator("[data-testid^='trophy-']");
    await expect(formatCards).toHaveCount(13);
    for (let index = 0; index < await formatCards.count(); index += 1) {
      await formatCards.nth(index).scrollIntoViewIfNeeded();
    }
    await expect.poll(() => page.locator("[data-testid^='trophy-'] img").evaluateAll(images => images.length === 13 && images.every(image => image.complete && image.naturalWidth > 0))).toBe(true);
    const imageReadiness = await page.locator("[data-testid^='trophy-'] img").evaluateAll(images => images.map(image => ({ complete: image.complete, width: image.naturalWidth })));
    expect(imageReadiness).toHaveLength(13);
    expect(imageReadiness.every(image => image.complete && image.width > 0)).toBe(true);
    await expect(page.getByTestId("trophy-boost-rating")).toContainText("Main Event");
    await expect(page.getByTestId("trophy-qualification-final")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `${screenshotDir}/collection-owner-390.png`, fullPage: true });

    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(`/players/${ownerId}/trophies`);
    await expect(page.getByTestId("trophy-classic")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `${screenshotDir}/collection-owner-360.png`, fullPage: true });

    await page.getByTestId("trophy-bounty").click();
    await expect(page.getByRole("heading", { name: "Статистика формата" })).toBeVisible();
    await expect(page.getByText("Владельцы медали")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Лидеры формата" })).toBeVisible();
    await expect(page.getByText("#2", { exact: true })).toBeVisible();
    await expect(page.getByText("3", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: /Synthetic Bounty Leader/ })).toHaveAttribute("href", `/players/${bountyLeaderId}`);
    await expect(page.getByRole("heading", { name: "История побед" })).toBeVisible();
    const eventLink = page.getByRole("link", { name: /Synthetic Bounty Event/ });
    await expect(eventLink).toHaveAttribute("href", /\/tournaments\/00000000-0000-4000-8000-000000000731$/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `${screenshotDir}/bounty-history-390.png`, fullPage: true });

    await page.goto(`/players/${visitorId}/trophies/phoenix`);
    await expect(page.getByText("Победы игрока", { exact: true })).toBeVisible();
    await expect(page.getByText("Ваши победы", { exact: true })).toHaveCount(0);

    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto(`/players/${ownerId}/trophies`);
    await expect(page.getByTestId("trophy-classic")).toBeVisible();
    await page.screenshot({ path: `${screenshotDir}/collection-owner-desktop.png`, fullPage: true });

    const visitorContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    try {
      const visitorPage = await visitorContext.newPage();
      await authenticateAs(visitorPage, visitorId);
      await visitorPage.goto(`/players/${visitorId}`);
      await expect(visitorPage.getByTestId("profile-trophy-collection")).toContainText("1 победа · 13 форматов");
      await visitorPage.getByTestId("profile-trophy-collection").click();
      await expect(visitorPage.getByTestId("trophy-phoenix")).toContainText("1 победа");
      await visitorPage.screenshot({ path: `${screenshotDir}/collection-visitor-390.png`, fullPage: true });
    } finally {
      await visitorContext.close();
    }

    const publicContext = await browser.newContext();
    try {
      const publicResponse = await publicContext.request.get(`/api/players/${ownerId}/trophies`);
      expect(publicResponse.ok()).toBeTruthy();
      expect((await publicResponse.json()).totalVictories).toBe(4);
    } finally {
      await publicContext.close();
    }
  } finally {
    await sql.end();
  }
});

test("captures synthetic authenticated player-facing routes at every requested viewport", async ({ page }) => {
  await mkdir(screenshotDir, { recursive: true });
  await authenticateAs(page, ownerId);
  const viewports = [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
    { width: 430, height: 932 },
    { width: 1440, height: 960 },
  ];
  const routes = [
    ["home", "/"],
    ["tournament-list", "/tournaments"],
    ["own-profile", `/players/${ownerId}`],
    ["visitor-profile", `/players/${visitorId}`],
    ["achievements", `/players/${ownerId}/achievements`],
    ["trophy-collection", `/players/${ownerId}/trophies`],
    ["main-event-detail", `/players/${ownerId}/trophies/boost-rating`],
  ];

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    for (const [name, path] of routes) {
      await page.goto(path, { waitUntil: "networkidle" });
      if (name === "own-profile") await expect(page.getByRole("button", { name: "Выйти" })).toBeVisible();
      if (name === "visitor-profile") await expect(page.getByRole("button", { name: "Выйти" })).toHaveCount(0);
      await page.evaluate(async () => {
        const images = [...document.images];
        for (const image of images) image.loading = "eager";
        await Promise.all(images.map((image) => image.decode().catch(() => undefined)));
      });
      const measurements = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth,
        title: document.title,
      }));
      expect(measurements.scrollWidth, `${name} overflow at ${viewport.width}px`).toBeLessThanOrEqual(measurements.viewportWidth);
      expect(await page.locator("body").innerText()).not.toBe("");
      await page.screenshot({ path: `${screenshotDir}/route-${name}-${viewport.width}.png`, fullPage: true });
    }
  }

  await page.route(`**/api/players/${ownerId}/trophies`, route => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ totalVictories: 1 }),
  }));
  await page.goto(`/players/${ownerId}`);
  await expect(page.getByTestId("profile-trophy-collection")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("mobile logout visibility follows the real web versus Mini App context", async ({ page, browser }) => {
  await mkdir(screenshotDir, { recursive: true });

  await authenticateAs(page, ownerId);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/players/${ownerId}`);
  await expect(page.getByTestId("logout-open")).toBeVisible();
  await page.screenshot({ path: `${screenshotDir}/profile-logout-chrome-390.png` });
  await page.getByTestId("logout-open").click();
  await expect(page.getByRole("dialog")).toContainText("снова войти по email");
  await page.screenshot({ path: `${screenshotDir}/profile-logout-confirm-390.png` });

  const telegramBrowser = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    userAgent: "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36 TelegramWebView",
  });
  try {
    const telegramPage = await telegramBrowser.newPage();
    await authenticateAs(telegramPage, ownerId);
    await telegramPage.goto(`/players/${ownerId}`);
    await expect(telegramPage.getByTestId("logout-open")).toBeVisible();
    await telegramPage.screenshot({ path: `${screenshotDir}/profile-logout-telegram-browser-390.png` });
  } finally {
    await telegramBrowser.close();
  }

  const miniApp = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    await miniApp.addInitScript(() => {
      window.Telegram = {
        WebApp: {
          initData: "query_id=synthetic-mini-app&auth_date=1797379200&hash=synthetic",
          initDataUnsafe: { user: { id: 721, first_name: "Synthetic" } },
        },
      };
    });
    const miniAppPage = await miniApp.newPage();
    await authenticateAs(miniAppPage, ownerId);
    await miniAppPage.goto(`/players/${ownerId}`);
    await expect(miniAppPage.getByTestId("logout-open")).toHaveCount(0);
    await miniAppPage.screenshot({ path: `${screenshotDir}/profile-logout-mini-app-390.png` });
  } finally {
    await miniApp.close();
  }

  const safari = await webkit.launch();
  try {
    const safariContext = await safari.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    });
    const safariPage = await safariContext.newPage();
    await authenticateAs(safariPage, ownerId);
    await safariPage.goto(`/players/${ownerId}`);
    await expect(safariPage.getByTestId("logout-open")).toBeVisible();
    await safariPage.screenshot({ path: `${screenshotDir}/profile-logout-safari-390.png` });
    await safariContext.close();
  } finally {
    await safari.close();
  }
});

test("synthetic browser logout clears the session and prevents back/refresh access", async ({ page }) => {
  await page.route("**/api/auth/logout", async route => {
    const headers = { ...route.request().headers(), origin: "https://preview.invalid" };
    const response = await route.fetch({ headers });
    return route.fulfill({ response });
  });

  await page.goto("/login");
  await authenticateAs(page, ownerId);
  await page.goto(`/players/${ownerId}`);
  await expect(page.getByTestId("logout-open")).toBeVisible();
  await page.getByTestId("logout-open").click();
  await page.getByTestId("logout-confirm").click();
  await expect(page).toHaveURL(/\/login$/);
  await expect.poll(async () =>
    (await page.context().cookies()).some(cookie => cookie.name === "reraise_session")
  ).toBe(false);

  await page.reload();
  await expect(page).toHaveURL(/\/login$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/login$/);

  await page.goto(`/players/${ownerId}`);
  await expect(page.getByTestId("logout-open")).toHaveCount(0);
  await expect(page.getByText("owner@example.invalid")).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("logout-open")).toHaveCount(0);

  // Re-issue a synthetic signed session to model a later successful web login.
  await authenticateAs(page, ownerId);
  await page.reload();
  await expect(page.getByTestId("logout-open")).toBeVisible();
});
