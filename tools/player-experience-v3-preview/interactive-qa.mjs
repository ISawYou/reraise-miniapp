import { strict as assert } from "node:assert";
import { chromium } from "playwright";
import { BASE_URL, SCENARIOS, signedSession } from "./session.mjs";

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
const newbie = SCENARIOS.newbie;
await context.addCookies([{ name: "reraise_session", value: signedSession(newbie.id), url: BASE_URL, httpOnly: true, sameSite: "Lax" }]);
const page = await context.newPage();
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));
try {
  await page.goto(BASE_URL, { waitUntil: "networkidle", timeout: 60000 });
  const homeCard = page.getByTestId("home-profile-card");
  await homeCard.waitFor();
  assert.equal(await homeCard.getByText("Новый игрок", { exact: true }).count(), 1);
  assert.equal(await homeCard.getByText(/^\d+ достижений$/).count(), 0, "Home does not show an achievement count");
  assert.equal(await page.getByText(/место сезона|очки сезона|нокауты/i).count(), 0, "Home does not repeat profile KPIs");
  assert.ok(await page.locator(`a[href="/players/${newbie.id}"]`).count() > 0, "compact Home card links to the authenticated own profile");
  assert.equal(await homeCard.getByRole("group").count(), 0, "newbie without awards has no empty award row");

  await context.addCookies([{ name: "reraise_session", value: signedSession(SCENARIOS.empty.id), url: BASE_URL, httpOnly: true, sameSite: "Lax" }]);
  await page.goto(BASE_URL, { waitUntil: "networkidle", timeout: 60000 });
  assert.equal(await page.getByTestId("home-profile-card").getByRole("group").count(), 0, "empty account has no blank awards row");
  await context.addCookies([{ name: "reraise_session", value: signedSession(newbie.id), url: BASE_URL, httpOnly: true, sameSite: "Lax" }]);
  await page.goto(BASE_URL, { waitUntil: "networkidle", timeout: 60000 });

  const tournamentLink = page.locator('a[href^="/tournaments/"]').first();
  const tournamentHref = await tournamentLink.getAttribute("href");
  assert.ok(tournamentHref, "upcoming tournament remains a visible route link");
  await page.goto(new URL(tournamentHref, BASE_URL).toString(), { waitUntil: "networkidle", timeout: 60000 });
  const register = page.getByRole("button", { name: "Записаться", exact: true });
  await register.waitFor({ timeout: 15000 });
  assert.equal(await register.isDisabled(), false, "registration action remains enabled for a synthetic eligible player");
  await register.click();
  await page.getByRole("button", { name: "Вы записаны", exact: true }).first().waitFor({ timeout: 15000 });

  await page.goto(`${BASE_URL}/players/${newbie.id}`, { waitUntil: "networkidle", timeout: 60000 });
  await page.getByTestId("profile-hero").waitFor();
  assert.ok(await page.getByTestId("logout-open").count() > 0, "own browser profile retains the logout control");
  assert.ok(await page.getByRole("button", { name: "Изменить достижения" }).count() > 0, "own profile retains showcase editing");

  await context.addCookies([{ name: "reraise_session", value: signedSession(SCENARIOS.visitor.id), url: BASE_URL, httpOnly: true, sameSite: "Lax" }]);
  await page.goto(`${BASE_URL}/players/${SCENARIOS.collector.id}`, { waitUntil: "networkidle", timeout: 60000 });
  await page.getByTestId("profile-hero").waitFor();
  assert.ok(await page.getByRole("button", { name: "Подписаться" }).count() > 0, "visitor profile retains Follow");
  assert.equal(await page.getByRole("button", { name: "Изменить достижения" }).count(), 0, "visitor cannot edit the other player's showcase");
  assert.equal(await page.getByTestId("logout-open").count(), 0, "visitor profile does not expose own-account logout");

  await context.addCookies([{ name: "reraise_session", value: signedSession(SCENARIOS.collector.id), url: BASE_URL, httpOnly: true, sameSite: "Lax" }]);
  await page.goto(BASE_URL, { waitUntil: "networkidle", timeout: 60000 });
  const collectorCard = page.getByTestId("home-profile-card");
  const awardGroupCounts = await collectorCard.getByRole("group").evaluateAll((groups) => groups.map((group) => {
    const artworkRow = [...group.children].find((child) => child.classList.contains("flex"));
    return artworkRow?.children.length ?? 0;
  }));
  assert.deepEqual(awardGroupCounts, [3, 3], "collector Home shows at most three original achievement artworks and three earned medals");
  const awardRects = await collectorCard.getByRole("group").evaluateAll((groups) => groups.flatMap((group) => {
    const artworkRow = [...group.children].find((child) => child.classList.contains("flex"));
    return [...(artworkRow?.children ?? [])].map((item) => {
      const { left, right, top, bottom } = item.getBoundingClientRect();
      return { left, right, top, bottom };
    });
  }));
  for (let i = 0; i < awardRects.length; i++) for (let j = i + 1; j < awardRects.length; j++) {
    const a = awardRects[i], b = awardRects[j];
    assert.ok(a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5, "compact awards do not overlap");
  }
  assert.equal(pageErrors.length, 0, `no browser errors: ${pageErrors.join("; ")}`);
  console.log("PASS: authenticated Home/profile, own vs public actions, navigation, enabled tournament registration and no page errors.");
} finally {
  await browser.close();
}
