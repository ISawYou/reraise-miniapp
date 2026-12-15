import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import postgres from "postgres";
import { BASE_URL, SCENARIOS, signedSession, routeFor } from "./session.mjs";

const scenarioName = process.env.PREVIEW_SCENARIO || "veteran";
const scenario = SCENARIOS[scenarioName];
if (!scenario) throw new Error(`Unknown PREVIEW_SCENARIO: ${scenarioName}`);
const targetWidths = (process.env.PREVIEW_WIDTHS || "360,390,430,1440").split(",").map(Number);
const targetRoutes = (process.env.PREVIEW_ROUTES || "home,profile").split(",");
const output = process.env.SCREENSHOT_DIR || new URL("./screenshots/", import.meta.url).pathname;
await mkdir(output, { recursive: true });
const winterMode = process.env.PREVIEW_WINTER;
if (winterMode !== undefined) {
  if (!process.env.DATABASE_URL) throw new Error("PREVIEW_WINTER requires DATABASE_URL for the disposable preview database");
  if (winterMode !== "on" && winterMode !== "off") throw new Error("PREVIEW_WINTER must be 'on' or 'off'");
  const sql = postgres(process.env.DATABASE_URL, { max: 1 });
  await sql`INSERT INTO app_settings (key, value) VALUES ('seasonal_appearance', ${sql.json({ enabled: winterMode === "on", avatarHats: true, animatedSnow: true, garlands: true, holidayBanner: true, expiresOn: "2027-01-15" })}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`;
  await sql.end();
}
const browser = await chromium.launch({ headless: true });
const failures = [];
for (const width of targetWidths) {
  const context = await browser.newContext({ viewport: { width, height: width === 1440 ? 1000 : 900 }, deviceScaleFactor: 1 });
  await context.addCookies([{ name: "reraise_session", value: signedSession(scenario.id), url: BASE_URL, httpOnly: true, sameSite: "Lax" }]);
  const page = await context.newPage();
  page.on("pageerror", (error) => failures.push(`${scenarioName}/${width} pageerror: ${error.message}`));
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (url.hostname !== "127.0.0.1") return;
    // Some historical tournament artwork defaults have no checked-in local
    // raster and intentionally fall back to the result/type tile. The DOM
    // check below still fails if an image remains visibly broken.
    const localImageFallback = /\.(png|jpe?g|webp|svg)$/i.test(url.pathname) && response.status() === 404;
    if ((response.status() >= 500 || (response.status() >= 400 && response.status() < 500 && !localImageFallback))) {
      failures.push(`${response.status()} ${response.url()}`);
    }
  });
  for (const route of targetRoutes) {
    await page.goto(`${BASE_URL}${routeFor(scenarioName, route)}`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.getByTestId(route === "home" ? "home-profile-card" : "profile-hero").waitFor({ timeout: 45000 });
    await page.waitForTimeout(900);
    if (winterMode !== undefined) {
      const expectedWinter = winterMode === "on" ? "true" : "false";
      await page.waitForFunction(({ testId, value }) => document.querySelector(`[data-testid="${testId}"]`)?.getAttribute("data-winter-enabled") === value, { testId: route === "home" ? "winter-home-avatar" : "winter-profile-avatar", value: expectedWinter });
    }
    const measurements = await page.evaluate(() => ({
      width: innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
      brokenImages: [...document.images].filter((image) => !image.complete || image.naturalWidth === 0).map((image) => image.src),
      homeAwardsGeometry: (() => {
        const card = document.querySelector('[data-testid="home-profile-card"]');
        const arrow = document.querySelector('[data-testid="home-profile-arrow"]');
        if (!card || !arrow) return null;
        const rect = (element) => { const { left, right, top, bottom } = element.getBoundingClientRect(); return { left, right, top, bottom }; };
        return { card: rect(card), arrow: rect(arrow), groups: [...card.querySelectorAll('[role="group"]')].map(rect) };
      })(),
      avatarGeometry: (() => {
        const anchor = document.querySelector('[data-testid="profile-avatar-anchor"]');
        const decoration = document.querySelector('[data-testid="winter-profile-avatar"]');
        const image = document.querySelector('[data-testid="profile-avatar-image"]');
        const button = document.querySelector('[data-testid="profile-avatar-edit-anchor"] button');
        if (!anchor || !decoration || !image || !button) return null;
        const rect = (element) => { const { left, top, right, bottom, width, height } = element.getBoundingClientRect(); return { left, top, right, bottom, width, height }; };
        return { anchor: rect(anchor), decoration: rect(decoration), image: rect(image), button: rect(button) };
      })(),
    }));
    if (measurements.documentWidth > width || measurements.bodyWidth > width) failures.push(`${scenarioName}/${width}/${route} horizontal overflow: ${JSON.stringify(measurements)}`);
    if (measurements.brokenImages.length) failures.push(`${scenarioName}/${width}/${route} broken images: ${measurements.brokenImages.join(", ")}`);
    if (measurements.homeAwardsGeometry) {
      const { card, arrow, groups } = measurements.homeAwardsGeometry;
      for (const group of groups) {
        if (group.left < card.left || group.right > card.right || group.right > arrow.left) failures.push(`${scenarioName}/${width}/${route} award group collides with profile arrow or card edge: ${JSON.stringify(measurements.homeAwardsGeometry)}`);
      }
    }
    if (measurements.avatarGeometry) {
      const { anchor, decoration, image, button } = measurements.avatarGeometry;
      for (const [label, rect] of [["decoration", decoration], ["image", image]]) {
        if (Math.abs(rect.width - anchor.width) > 0.5 || Math.abs(rect.height - anchor.height) > 0.5) failures.push(`${scenarioName}/${width}/${route} ${label} does not match avatar wrapper: ${JSON.stringify(measurements.avatarGeometry)}`);
      }
      if (button.left < anchor.left || button.top < anchor.top || button.right > anchor.right || button.bottom > anchor.bottom) failures.push(`${scenarioName}/${width}/${route} avatar edit button exceeds wrapper: ${JSON.stringify(measurements.avatarGeometry)}`);
    }
    await page.screenshot({ path: `${output}/${scenarioName}-${route}-${width}.png`, fullPage: true, animations: "disabled" });
    console.log(`${scenarioName} ${route} ${width}px: ${JSON.stringify(measurements)}`);
  }
  await context.close();
}
await browser.close();
if (failures.length) {
  console.error(failures.join("\n"));
  process.exitCode = 1;
} else console.log(`Captured ${scenarioName} Home/Profile at all viewports; no overflow or broken image assets.`);
