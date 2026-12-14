import { createHmac } from "node:crypto";
import { mkdir } from "node:fs/promises";
import postgres from "postgres";
import { expect, test } from "@playwright/test";

const ownerId = "00000000-0000-4000-8000-000000000721";
const visitorId = "00000000-0000-4000-8000-000000000722";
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
    expect(before[0].count).toBe(3);

    await authenticateAs(page, ownerId);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/players/${ownerId}`);
    await expect(page.getByTestId("profile-trophy-collection")).toContainText("3 победы · 14 форматов");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `${screenshotDir}/profile-owner-390.png`, fullPage: true });

    await page.getByTestId("profile-trophy-collection").click();
    await expect(page.getByRole("heading", { name: "Трофеи турниров" })).toBeVisible();
    await expect(page.getByTestId("trophy-classic")).toContainText("2 победы");
    await expect(page.getByTestId("trophy-phoenix")).toContainText("0 побед");
    await expect(page.locator("[data-earned='false']")).toHaveCount(12);
    const formatCards = page.locator("[data-testid^='trophy-']");
    await expect(formatCards).toHaveCount(14);
    for (let index = 0; index < await formatCards.count(); index += 1) {
      await formatCards.nth(index).scrollIntoViewIfNeeded();
    }
    await expect.poll(() => page.locator("[data-testid^='trophy-'] img").evaluateAll(images => images.length === 14 && images.every(image => image.complete && image.naturalWidth > 0))).toBe(true);
    const imageReadiness = await page.locator("[data-testid^='trophy-'] img").evaluateAll(images => images.map(image => ({ complete: image.complete, width: image.naturalWidth })));
    expect(imageReadiness).toHaveLength(14);
    expect(imageReadiness.every(image => image.complete && image.width > 0)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `${screenshotDir}/collection-owner-390.png`, fullPage: true });

    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(`/players/${ownerId}/trophies`);
    await expect(page.getByTestId("trophy-classic")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `${screenshotDir}/collection-owner-360.png`, fullPage: true });

    await page.getByTestId("trophy-bounty").click();
    await expect(page.getByRole("heading", { name: "История побед" })).toBeVisible();
    const eventLink = page.getByRole("link", { name: /Synthetic Bounty Event/ });
    await expect(eventLink).toHaveAttribute("href", /\/tournaments\/00000000-0000-4000-8000-000000000731$/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `${screenshotDir}/bounty-history-390.png`, fullPage: true });

    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto(`/players/${ownerId}/trophies`);
    await expect(page.getByTestId("trophy-classic")).toBeVisible();
    await page.screenshot({ path: `${screenshotDir}/collection-owner-desktop.png`, fullPage: true });

    const visitorContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    try {
      const visitorPage = await visitorContext.newPage();
      await authenticateAs(visitorPage, visitorId);
      await visitorPage.goto(`/players/${visitorId}`);
      await expect(visitorPage.getByTestId("profile-trophy-collection")).toContainText("1 победа · 14 форматов");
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
      expect((await publicResponse.json()).totalVictories).toBe(3);
    } finally {
      await publicContext.close();
    }
  } finally {
    await sql.end();
  }
});
