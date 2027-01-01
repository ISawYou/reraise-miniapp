import { createHmac } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const baseUrl = process.env.PREVIEW_BASE_URL || "http://127.0.0.1:4179";
const adminId = "00000000-0000-4000-8000-000000000804";
let adventPreviewAt = null;
const injectAdventPreviewAt = async (route) => {
  if (!adventPreviewAt) return route.continue();
  const url = new URL(route.request().url());
  url.searchParams.set("previewAt", adventPreviewAt);
  await route.continue({ url: url.toString() });
};
const secret = process.env.SESSION_SECRET;
if (!secret) throw new Error("SESSION_SECRET is required");
const sessionCookie = (playerId) => ({ name: "reraise_session", value: `${playerId}.${createHmac("sha256", secret).update(playerId).digest("hex")}`, url: baseUrl, httpOnly: true, sameSite: "Lax" });
const out = process.env.SCREENSHOT_DIR || "artifacts/advent-2026";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [];
const medalSelector = 'img[src="/achievement-assets/reraise-2026-v2.webp"]';
async function requireLoadedMedal(scope) {
  const medal = scope.locator(medalSelector);
  await medal.waitFor({ timeout: 15000 });
  await medal.evaluate((image) => image.decode());
  return medal;
}
for (const width of [320, 360, 390, 430, 1440]) {
  const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 1000 } });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(`${width}px: ${error.message}`));
  for (const [name, route] of [["home", "/"], ["calendar", "/advent/2026"], ["admin", "/admin/advent/2026"], ["issue", "/admin/advent/2026/issue"], ["profile", "/players/00000000-0000-4000-8000-000000000804"], ["achievements", "/players/00000000-0000-4000-8000-000000000804/achievements"]]) {
    if (name === "home") {
      adventPreviewAt = "2026-12-29T12:00:00+03:00";
      await page.route("**/api/advent/2026", injectAdventPreviewAt);
    }
    await context.addCookies([sessionCookie(adminId)]);
    await page.goto(`${baseUrl}${route}`, { waitUntil: "domcontentloaded", timeout: 60000 });
    if (name === "profile") await page.getByTestId("profile-hero").waitFor({ timeout: 45000 });
    else if (name === "home") await page.getByRole("dialog", { name: "Твой новогодний календарь уже здесь" }).waitFor({ timeout: 45000 });
    else if (name === "achievements") await page.getByRole("heading", { name: "Достижения" }).waitFor({ timeout: 45000 });
    else await page.getByRole("heading", { name: name === "calendar" ? "Адвент клуба" : name === "issue" ? "Выдача подарков" : "Адвент РЕРЕЙЗ · 2026" }).waitFor({ timeout: 45000 });
    if (name === "profile") await page.getByTestId("profile-memorial-awards").waitFor({ timeout: 45000 });
    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      viewportWidth: innerWidth,
      title: document.title,
      bodyText: document.body.innerText,
    }));
    if (metrics.scrollWidth > width) errors.push(`${name}/${width}px horizontal overflow (${metrics.scrollWidth}px)`);
    const text = metrics.bodyText.toLocaleUpperCase("ru-RU");
    if (name === "calendar" && !text.includes("АДВЕНТ")) errors.push(`Calendar route did not render at ${width}px`);
    if (name === "calendar" && (!text.includes("ИТОГИ ГОДА 2026") || text.includes("RERAISE WRAPPED 2026"))) errors.push(`Day 22 summary title was not localized at ${width}px`);
    if (name === "calendar") {
      await page.getByRole("button", { name: /22 декабря · Итоги года 2026/ }).click();
      await page.getByRole("heading", { name: "Итоги года 2026" }).waitFor({ timeout: 15000 });
      await page.getByRole("link", { name: "Посмотреть итоги года" }).waitFor({ timeout: 15000 });
      await page.screenshot({ path: `${out}/day-22-${width}.png`, fullPage: false });
      await page.getByRole("button", { name: "Закрыть подарок" }).click();
    }
    if (name === "home" && !text.includes("НОВОГОДНИЙ АДВЕНТ РЕРЕЙЗ")) errors.push(`Home calendar card did not render at ${width}px`);
    if (name === "admin" && !text.includes("АДВЕНТ РЕРЕЙЗ")) errors.push(`Admin route did not render at ${width}px`);
    if (name === "admin") {
      await page.getByText("Календарь заполнен заранее").waitFor({ timeout: 15000 });
      if (width === 360) {
        page.once("dialog", (dialog) => dialog.accept());
        const refreshButton = page.getByRole("button", { name: "Обновить привязки турнирных подарков" });
        if (await refreshButton.count()) {
          await refreshButton.click();
          await page.getByRole("status").filter({ hasText: "Привязки турнирных подарков обновлены" }).waitFor({ timeout: 15000 });
        } else {
          await page.getByRole("button", { name: "Утвердить и применить готовую кампанию" }).click();
          await page.getByRole("status").filter({ hasText: "Подготовленная кампания применена" }).waitFor({ timeout: 15000 });
        }
      }
    }
    if (name === "issue") {
      await page.waitForLoadState("networkidle", { timeout: 15000 });
      const input = page.getByPlaceholder("Ник игрока или код");
      const searchButton = page.getByRole("button", { name: "Найти" });
      await input.fill("RR26-LOCAL804");
      await page.waitForFunction(() => {
        const field = document.querySelector('input[placeholder="Ник игрока или код"]');
        const button = [...document.querySelectorAll("button")].find((item) => item.textContent?.trim() === "Найти");
        return field?.value === "RR26-LOCAL804" && button instanceof HTMLButtonElement && !button.disabled;
      }, undefined, { timeout: 10000 });
      await searchButton.click();
      await page.getByText("Чай клуба · synthetic").waitFor({ timeout: 15000 });
    }
    if (name === "profile" && !text.includes("ПАМЯТНЫЕ НАГРАДЫ")) errors.push(`Profile memorial award did not render at ${width}px`);
    if (name === "home") {
      await page.screenshot({ path: `${out}/home-first-entry-${width}.png`, fullPage: true, animations: "disabled" });
      await page.getByRole("button", { name: "Позже сегодня" }).click();
      await page.getByRole("dialog").waitFor({ state: "hidden", timeout: 5000 });
      await page.reload();
      await page.getByTestId("home-advent-promo").waitFor({ timeout: 15000 });
      if (await page.getByRole("dialog").count()) errors.push(`Home Advent prompt repeated after dismissal at ${width}px`);

      adventPreviewAt = "2027-01-01T12:00:00+03:00";
      await page.reload();
      await page.waitForLoadState("networkidle", { timeout: 15000 });
      const endedState = await page.evaluate(async () => {
        const response = await fetch("/api/advent/2026", { credentials: "include", cache: "no-store" });
        const data = await response.json();
        return { status: response.status, ended: data.ended };
      });
      if (endedState.status !== 200 || endedState.ended !== true) errors.push(`Advent campaign did not report ended at 2027-01-01: ${JSON.stringify(endedState)}`);
      if (await page.getByRole("dialog").count()) errors.push(`Home Advent prompt appeared after the campaign ended at ${width}px`);
      await page.unroute("**/api/advent/2026", injectAdventPreviewAt);
      adventPreviewAt = null;
    }
    if (name === "calendar") {
      const state = await page.evaluate(async () => {
        const response = await fetch("/api/advent/2026", { credentials: "include", cache: "no-store" });
        const data = await response.json();
        return { status: response.status, doors: data.doors?.map((door) => ({ day: door.day, state: door.state })), safeDrafts: data.doors?.filter((door) => !door.published && !door.openedAt).every((door) => door.gift === null && door.state === "closed") };
      });
      if (state.status !== 200 || state.doors?.length !== 9 || !state.safeDrafts) errors.push(`Calendar door visibility or draft privacy failed at ${width}px: ${JSON.stringify(state)}`);
      const targetDoor = state.doors?.find((door) => door.state === "available") ?? state.doors?.find((door) => door.state === "opened");
      if (targetDoor) {
        await page.getByRole("button", { name: new RegExp(`^Дверь ${targetDoor.day} декабря:`) }).click();
        await page.getByRole("dialog").waitFor({ timeout: 15000 });
        await page.screenshot({ path: `${out}/gift-${width}.png`, fullPage: true, animations: "disabled" });
        await page.getByRole("button", { name: "Закрыть подарок" }).click();
      } else {
        errors.push(`No available or previously opened Advent door is visible at ${width}px: ${JSON.stringify(state.doors)}`);
      }
      if (width === 390) {
        await page.getByRole("button", { name: /^Дверь 28 декабря:/ }).click();
        await page.getByRole("heading", { name: "РЕРЕЙЗ 2026" }).waitFor({ timeout: 15000 });
        await requireLoadedMedal(page.getByRole("dialog"));
        await page.screenshot({ path: `${out}/day-28-annual-collectible-390.png`, fullPage: false, animations: "disabled" });
        await page.getByRole("button", { name: "Закрыть подарок" }).click();
      }
    }
    if (name === "profile" && width === 390) {
      const showcase = page.getByTestId("profile-hero");
      await requireLoadedMedal(showcase);
      await showcase.screenshot({ path: `${out}/medal-profile-showcase-390.png` });
    }
    if (name === "achievements") {
      await page.getByRole("heading", { name: "Коллекционные" }).waitFor({ timeout: 15000 });
      await page.getByRole("button", { name: "РЕРЕЙЗ 2026" }).click();
      await page.getByRole("heading", { name: "РЕРЕЙЗ 2026" }).last().waitFor({ timeout: 15000 });
      await page.screenshot({ path: `${out}/achievement-collection-${width}.png`, fullPage: false, animations: "disabled" });
      await page.getByRole("button", { name: "Закрыть" }).click();
    }
    await page.screenshot({ path: `${out}/${name}-${width}.png`, fullPage: true, animations: "disabled" });
    console.log(`${name} ${width}px: ${metrics.scrollWidth}/${width}px`);
  }
  await context.close();
}
await browser.close();
if (errors.length) {
  console.error(errors.join("\n"));
  process.exitCode = 1;
}
