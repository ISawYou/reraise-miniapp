import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import postgres from "postgres";
import { COOKIE_NAME, verifySession } from "@/lib/telegram-web-session";

const testUrl = process.env.TELEGRAM_AUTH_POSTGRES_TEST_URL;
const integration = testUrl ? describe : describe.skip;
const botToken = "synthetic-mini-app-auth-bot-token";

if (testUrl) {
  const parsed = new URL(testUrl);
  if (!["localhost", "127.0.0.1"].includes(parsed.hostname) || !parsed.pathname.includes("test")) {
    throw new Error("Telegram auth integration tests require a disposable localhost test database");
  }
}

function signedInitData(user: Record<string, unknown>, token: string): string {
  const params = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    query_id: `synthetic-${Date.now()}`,
    user: JSON.stringify(user),
  });
  const checkString = [...params.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  const secretKey = createHmac("sha256", "WebAppData").update(token).digest();
  params.set("hash", createHmac("sha256", secretKey).update(checkString).digest("hex"));
  return params.toString();
}

integration("Telegram Mini App PostgreSQL authentication", () => {
  const telegramId = Number(`${Math.floor(Date.now() / 1000)}${process.pid % 1000}`);
  let client: ReturnType<typeof postgres>;
  let post: typeof import("../route").POST;

  beforeAll(async () => {
    process.env.DATABASE_URL = testUrl!;
    process.env.DATABASE_PROVIDER = "postgres";
    process.env.TELEGRAM_BOT_TOKEN = botToken;
    process.env.SESSION_SECRET = "synthetic-mini-app-session-secret";
    client = postgres(testUrl!, { max: 3 });
    ({ POST: post } = await import("../route"));
  });

  afterAll(async () => {
    if (client) {
      await client`DELETE FROM players WHERE telegram_id = ${telegramId}`;
      await client.end();
    }
  });

  it("creates one stable player identity and signs a session from synthetic Telegram initData", async () => {
    const initData = signedInitData({ id: telegramId, first_name: "Synthetic", username: `ci_${telegramId}` }, botToken);
    const request = () => new NextRequest("http://localhost/api/auth/telegram/mini-app-session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ initData }),
    });

    const firstResponse = await post(request());
    expect(firstResponse.status).toBe(200);
    const first = await firstResponse.json();
    const session = firstResponse.cookies.get(COOKIE_NAME)?.value ?? "";
    expect(verifySession(session)).toBe(first.player.id);

    const secondResponse = await post(request());
    expect(secondResponse.status).toBe(200);
    const second = await secondResponse.json();
    expect(second.player.id).toBe(first.player.id);

    const rows = await client`SELECT id FROM players WHERE telegram_id = ${telegramId}`;
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(first.player.id);
  });
});
