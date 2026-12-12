import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { COOKIE_NAME } from "@/lib/telegram-web-session";
import { POST } from "@/app/api/auth/logout/route";

afterEach(() => vi.unstubAllEnvs());

describe("POST /api/auth/logout", () => {
  it("clears the HttpOnly session cookie", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://reraise.test/");
    const response = await POST(
      new NextRequest("https://reraise.test/api/auth/logout", {
        method: "POST",
        headers: {
          origin: "https://reraise.test",
          cookie: `${COOKIE_NAME}=signed-session`,
        },
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    const cookie = response.cookies.get(COOKIE_NAME);
    expect(cookie?.value).toBe("");
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.path).toBe("/");
    expect(cookie?.maxAge).toBe(0);
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("accepts the canonical public Origin when the reverse proxy request URL is internal HTTP", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://re-raise.ru/");
    const response = await POST(
      new NextRequest("http://127.0.0.1:3000/api/auth/logout", {
        method: "POST",
        headers: {
          origin: "https://re-raise.ru",
          host: "re-raise.ru",
          "x-forwarded-proto": "https",
          cookie: `${COOKIE_NAME}=signed-session`,
        },
      }),
    );

    expect(response.status).toBe(200);
    expect(response.cookies.get(COOKIE_NAME)?.maxAge).toBe(0);
  });

  it("does not trust forwarded host/protocol headers over the configured canonical origin", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://re-raise.ru/");
    const response = await POST(
      new NextRequest("http://127.0.0.1:3000/api/auth/logout", {
        method: "POST",
        headers: {
          origin: "https://evil.example",
          host: "evil.example",
          "x-forwarded-host": "evil.example",
          "x-forwarded-proto": "https",
          cookie: `${COOKIE_NAME}=signed-session`,
        },
      }),
    );

    expect(response.status).toBe(403);
    expect(response.cookies.get(COOKIE_NAME)).toBeUndefined();
  });

  it.each(["", "not a URL", "http://re-raise.ru/"])(
    "fails closed in production when the canonical application URL is invalid: %s",
    async (canonicalUrl) => {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("NEXT_PUBLIC_APP_URL", canonicalUrl);
      const response = await POST(
        new NextRequest("https://re-raise.ru/api/auth/logout", {
          method: "POST",
          headers: {
            origin: "https://re-raise.ru",
            "sec-fetch-site": "same-origin",
            cookie: `${COOKIE_NAME}=signed-session`,
          },
        }),
      );

      expect(response.status).toBe(403);
      expect(response.cookies.get(COOKIE_NAME)).toBeUndefined();
    },
  );

  it("is idempotent when there is no current cookie", async () => {
    const response = await POST(
      new NextRequest("https://reraise.test/api/auth/logout", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin" },
      }),
    );

    expect(response.status).toBe(200);
    expect((await response.json()).ok).toBe(true);
  });

  it("rejects a cross-site POST before clearing the cookie", async () => {
    const response = await POST(
      new NextRequest("https://reraise.test/api/auth/logout", {
        method: "POST",
        headers: {
          origin: "https://evil.example",
          cookie: `${COOKIE_NAME}=signed-session`,
        },
      }),
    );

    expect(response.status).toBe(403);
    expect(response.cookies.get(COOKIE_NAME)).toBeUndefined();
  });

  it("rejects a request marked cross-site even when Origin is omitted", async () => {
    const response = await POST(
      new NextRequest("https://reraise.test/api/auth/logout", {
        method: "POST",
        headers: { "sec-fetch-site": "cross-site" },
      }),
    );

    expect(response.status).toBe(403);
  });
});
