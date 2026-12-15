import { chromium } from "playwright";
import { BASE_URL, SCENARIOS, signedSession } from "./session.mjs";

const scenarioName = process.env.PREVIEW_SCENARIO || "collector";
const scenario = SCENARIOS[scenarioName];
if (!scenario) throw new Error(`Unknown scenario: ${scenarioName}`);
const selector = process.env.HOME_CARD_SELECTOR || `[data-testid="home-profile-card"], a[href="/players/${scenario.id}"]`;
const browser = await chromium.launch({ headless: true });
try {
  for (const width of [360, 390, 430]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    await context.addCookies([{ name: "reraise_session", value: signedSession(scenario.id), url: BASE_URL, httpOnly: true, sameSite: "Lax" }]);
    const page = await context.newPage();
    await page.goto(BASE_URL, { waitUntil: "networkidle", timeout: 60000 });
    const card = page.locator(selector).first();
    await card.waitFor({ timeout: 15000 });
    const box = await card.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { height: Math.round(rect.height), width: Math.round(rect.width), y: Math.round(rect.y) };
    });
    console.log(`${scenarioName} ${width}px: ${JSON.stringify(box)}`);
    await context.close();
  }
} finally {
  await browser.close();
}
