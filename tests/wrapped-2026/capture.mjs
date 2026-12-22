import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const baseUrl = process.env.PREVIEW_BASE_URL || "http://127.0.0.1:4179";
const out = process.env.SCREENSHOT_DIR || "artifacts/wrapped-2026";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [];
try {
  for (const width of [320, 360, 390, 430, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 1000 } });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(`${width}px: ${error.message}`));
    await page.goto(`${baseUrl}/wrapped/2026?preview=owner&profile=demo-ace`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.getByLabel("Синтетический профиль").waitFor({ timeout: 30000 });
    await page.getByRole("button", { name: /НОВЫЕ СТОЛЫ/ }).click();
    await page.getByRole("heading", { name: "Ты попробовал 7 форматов" }).waitFor();
    const geometry = await page.locator(".wrapped-format-tile").evaluateAll((cards) => cards.map((card) => {
      const tile = card.getBoundingClientRect();
      const artElement = card.querySelector(".wrapped-format-artwork");
      const labelElement = card.querySelector(".wrapped-format-name");
      if (!artElement || !labelElement) return null;
      const art = artElement.getBoundingClientRect();
      const label = labelElement.getBoundingClientRect();
      return { inside: art.left >= tile.left && art.right <= tile.right && art.top >= tile.top && art.bottom <= tile.bottom, separated: art.bottom <= label.top + 1 };
    }));
    if (!geometry.length || geometry.some((item) => !item || !item.inside || !item.separated)) throw new Error(`${width}px: format artwork overlaps or leaves its card: ${JSON.stringify(geometry)}`);
    const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    if (pageWidth > width) throw new Error(`${width}px: horizontal overflow to ${pageWidth}px`);
    await page.screenshot({ path: `${out}/formats-${width}.png`, fullPage: false });
    await page.getByRole("button", { name: /ТВОЁ ДОСТИЖЕНИЕ ГОДА/ }).click();
    await page.getByRole("heading", { name: "В числе лучших" }).waitFor();
    const award = await page.locator(".wrapped-story").innerText();
    if (!award.includes("В числе лучших") || !award.includes("ТОП-5") || !award.includes("побед за год") || award.includes("перцентиль")) throw new Error(`${width}px: award story is missing clear source-backed recognition`);
    const awardBounds = await page.locator(".wrapped-recognition-card").evaluate((card) => {
      const box = card.getBoundingClientRect();
      return { inside: box.left >= 0 && box.right <= innerWidth && box.height > 180, width: box.width };
    });
    if (!awardBounds.inside) throw new Error(`${width}px: recognition card is clipped or too small: ${JSON.stringify(awardBounds)}`);
    await page.screenshot({ path: `${out}/recognition-${width}.png`, fullPage: false });
    await context.close();
  }

  for (const profile of ["demo-tie", "demo-winner", "demo-new", "demo-empty", "demo-no-wins", "demo-collector"]) {
    const context = await browser.newContext({ viewport: { width: 360, height: 844 } });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(`${profile}: ${error.message}`));
    await page.goto(`${baseUrl}/wrapped/2026?preview=owner&profile=${profile}`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.getByLabel("Синтетический профиль").waitFor({ timeout: 30000 });
    if (profile === "demo-tie" || profile === "demo-winner") {
      await page.getByRole("button", { name: /ТВОЁ ДОСТИЖЕНИЕ ГОДА/ }).click();
      const card = page.locator(".wrapped-recognition-card");
      await card.waitFor();
      const text = await page.locator(".wrapped-story").innerText();
      const expected = profile === "demo-tie" ? ["В числе лидеров", "ТОП-3", "Делишь первое место"] : ["Настоящий чемпион", "№1", "Единоличное первое место"];
      if (expected.some((value) => !text.includes(value))) throw new Error(`${profile}: recognition is inaccurate: ${text}`);
    } else if (["demo-new", "demo-empty", "demo-no-wins"].includes(profile)) {
      await page.getByRole("button", { name: /ТВОЁ ДОСТИЖЕНИЕ ГОДА/ }).count().then((count) => { if (count > 0) throw new Error(`${profile}: a missing achievement was rendered`); });
    }
    if (await page.evaluate(() => document.documentElement.scrollWidth) > 360) throw new Error(`${profile}: horizontal overflow on mobile`);
    await page.screenshot({ path: `${out}/profile-${profile}.png`, fullPage: false });
    await context.close();
  }
} finally {
  await browser.close();
}
if (errors.length) throw new Error(errors.join("\\n"));
console.log("Wrapped synthetic browser checks passed at 320, 360, 390, 430 and 1440px.");
