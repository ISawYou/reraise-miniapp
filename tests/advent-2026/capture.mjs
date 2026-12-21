import { createHmac } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const baseUrl = process.env.PREVIEW_BASE_URL || "http://127.0.0.1:4179";
const adminId = "00000000-0000-4000-8000-000000000804";
const secret = process.env.SESSION_SECRET;
if (!secret) throw new Error("SESSION_SECRET is required");
const token = `${adminId}.${createHmac("sha256", secret).update(adminId).digest("hex")}`;
const out = process.env.SCREENSHOT_DIR || "artifacts/advent-2026";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [];
for (const width of [390, 1440]) {
  const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 1000 } });
  await context.addCookies([{ name: "reraise_session", value: token, url: baseUrl, httpOnly: true, sameSite: "Lax" }]);
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(`${width}px: ${error.message}`));
  for (const [name, route] of [["calendar", "/advent/2026?previewAt=2026-12-23T12%3A00%3A00%2B03%3A00"], ["admin", "/admin/advent/2026"]]) {
    await page.goto(`${baseUrl}${route}`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.getByRole("heading", { name: name === "calendar" ? "Адвент клуба" : "RERAISE ADVENT 2026" }).waitFor({ timeout: 45000 });
    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      viewportWidth: innerWidth,
      title: document.title,
      bodyText: document.body.innerText,
    }));
    if (metrics.scrollWidth > width) errors.push(`${name}/${width}px horizontal overflow (${metrics.scrollWidth}px)`);
    const text = metrics.bodyText.toLocaleUpperCase("ru-RU");
    if (name === "calendar" && !text.includes("АДВЕНТ")) errors.push(`Calendar route did not render at ${width}px`);
    if (name === "admin" && !text.includes("RERAISE ADVENT")) errors.push(`Admin route did not render at ${width}px`);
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
