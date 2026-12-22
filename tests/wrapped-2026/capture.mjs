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
    await page.getByRole("button", { name: /СРАВНЕНИЕ В КЛУБЕ/ }).click();
    await page.getByRole("heading", { name: "По победам" }).waitFor();
    const comparison = await page.locator(".wrapped-comparison").innerText();
    if (!comparison.includes("82-й перцентиль среди 40 игроков") || comparison.includes("чаще большинства")) throw new Error(`${width}px: comparison is not clear and source-backed`);
    await page.screenshot({ path: `${out}/comparison-${width}.png`, fullPage: false });
    await page.getByRole("button", { name: "Как мы сравнивали" }).click();
    await page.getByRole("dialog", { name: "Как мы сравнивали игроков" }).getByText(/Перцентиль показывает место/).waitFor();
    await context.close();
  }

  for (const profile of ["demo-new", "demo-empty", "demo-collector"]) {
    const context = await browser.newContext({ viewport: { width: 360, height: 844 } });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(`${profile}: ${error.message}`));
    await page.goto(`${baseUrl}/wrapped/2026?preview=owner&profile=${profile}`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.getByLabel("Синтетический профиль").waitFor({ timeout: 30000 });
    if (await page.evaluate(() => document.documentElement.scrollWidth) > 360) throw new Error(`${profile}: horizontal overflow on mobile`);
    await page.screenshot({ path: `${out}/profile-${profile}.png`, fullPage: false });
    await context.close();
  }
} finally {
  await browser.close();
}
if (errors.length) throw new Error(errors.join("\\n"));
console.log("Wrapped synthetic browser checks passed at 320, 360, 390, 430 and 1440px.");
