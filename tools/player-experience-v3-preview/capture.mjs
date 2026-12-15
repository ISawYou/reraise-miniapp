import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { BASE_URL, SCENARIOS, signedSession, routeFor } from "./session.mjs";

const scenarioName = process.env.PREVIEW_SCENARIO || "veteran";
const scenario = SCENARIOS[scenarioName];
if (!scenario) throw new Error(`Unknown PREVIEW_SCENARIO: ${scenarioName}`);
const targetWidths = (process.env.PREVIEW_WIDTHS || "360,390,430,1440").split(",").map(Number);
const targetRoutes = (process.env.PREVIEW_ROUTES || "home,profile").split(",");
const output = process.env.SCREENSHOT_DIR || new URL("./screenshots/", import.meta.url).pathname;
await mkdir(output, { recursive: true });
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
    await page.goto(`${BASE_URL}${routeFor(scenarioName, route)}`, { waitUntil: "networkidle", timeout: 60000 });
    await page.waitForTimeout(900);
    const measurements = await page.evaluate(() => ({
      width: innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
      brokenImages: [...document.images].filter((image) => !image.complete || image.naturalWidth === 0).map((image) => image.src),
    }));
    if (measurements.documentWidth > width || measurements.bodyWidth > width) failures.push(`${scenarioName}/${width}/${route} horizontal overflow: ${JSON.stringify(measurements)}`);
    if (measurements.brokenImages.length) failures.push(`${scenarioName}/${width}/${route} broken images: ${measurements.brokenImages.join(", ")}`);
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
