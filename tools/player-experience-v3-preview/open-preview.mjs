import { chromium } from "playwright";
import postgres from "postgres";
import { BASE_URL, SCENARIOS, signedSession, routeFor } from "./session.mjs";

if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL to the disposable preview database");
const sql = postgres(process.env.DATABASE_URL, { max: 1 });
const browser = await chromium.launch({ headless: false });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
let activeScenario = "veteran";
await context.addCookies([{ name: "reraise_session", value: signedSession(SCENARIOS[activeScenario].id), url: BASE_URL, httpOnly: true, sameSite: "Lax" }]);
const page = await context.newPage();
await page.exposeFunction("__switchV3Preview", async (scenario, route, winterEnabled) => {
  const account = SCENARIOS[scenario];
  if (!account) return;
  const seasonalAppearance = { enabled: winterEnabled === true, avatarHats: true, animatedSnow: true, garlands: true, holidayBanner: true, expiresOn: "2027-01-15" };
  await sql`INSERT INTO app_settings (key, value) VALUES ('seasonal_appearance', ${sql.json(seasonalAppearance)}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`;
  activeScenario = scenario;
  await context.addCookies([{ name: "reraise_session", value: signedSession(account.id), url: BASE_URL, httpOnly: true, sameSite: "Lax" }]);
  await page.goto(`${BASE_URL}${routeFor(scenario, route)}`, { waitUntil: "domcontentloaded" });
});
await page.addInitScript(({ scenarios, initial }) => {
  const addPanel = () => {
    if (document.getElementById("v3-local-preview-panel")) return;
    const panel = document.createElement("aside");
    panel.id = "v3-local-preview-panel";
    panel.setAttribute("aria-label", "Локальный предпросмотр Player Experience V3.2");
    panel.style.cssText = "position:fixed;right:12px;top:12px;z-index:2147483647;font:14px/1.35 system-ui;color:#f5f2e7";
    const button = document.createElement("button");
    button.textContent = "V3";
    button.setAttribute("aria-label", "Открыть настройки локального предпросмотра");
    button.title = "Аккаунт · экран · зимнее оформление";
    button.style.cssText = "width:40px;height:40px;border:1px solid #b99455;border-radius:12px;background:#10231e;color:#f5f2e7;padding:0;font-weight:700;box-shadow:0 6px 24px #0008";
    const form = document.createElement("div");
    form.hidden = true;
    form.style.cssText = "margin-top:8px;padding:12px;background:#10231e;border:1px solid #36594c;border-radius:14px;box-shadow:0 8px 28px #0009;min-width:220px";
    const account = document.createElement("select");
    account.setAttribute("aria-label", "Тестовый аккаунт");
    account.style.cssText = "display:block;width:100%;margin-bottom:8px;padding:8px;background:#091510;color:white";
    for (const [key, item] of Object.entries(scenarios)) {
      const option = document.createElement("option"); option.value = key; option.textContent = item.label; account.append(option);
    }
    account.value = initial;
    const route = document.createElement("select");
    route.setAttribute("aria-label", "Экран");
    route.style.cssText = account.style.cssText;
    route.innerHTML = '<option value="home">Главная</option><option value="profile">Профиль</option>';
    const winter = document.createElement("select");
    winter.setAttribute("aria-label", "Зимнее оформление (только локальный preview)");
    winter.style.cssText = account.style.cssText;
    winter.innerHTML = '<option value="off">Winter OFF</option><option value="on">Winter ON</option>';
    winter.value = "off";
    const open = document.createElement("button"); open.textContent = "Открыть";
    open.style.cssText = "width:100%;border:0;border-radius:9px;background:#c7a361;color:#111;padding:9px;font-weight:700";
    button.onclick = () => { form.hidden = !form.hidden; };
    open.onclick = () => window.__switchV3Preview(account.value, route.value, winter.value === "on");
    form.append(account, route, winter, open); panel.append(button, form); document.body.append(panel);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", addPanel, { once: true }); else addPanel();
  window.__v3HidePreviewPanel = () => { const element = document.getElementById("v3-local-preview-panel"); if (element) element.hidden = true; };
}, { scenarios: SCENARIOS, initial: activeScenario });
await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
console.log(`Player Experience V3.2 local preview: ${BASE_URL} (click V3 to choose a synthetic account, Home/Profile, and winter ON/OFF). Ctrl+C closes the browser.`);
await new Promise((resolve) => process.on("SIGINT", resolve));
await browser.close();
await sql.end();
