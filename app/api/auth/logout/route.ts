import { type NextRequest, NextResponse } from "next/server";
import { COOKIE_NAME } from "@/lib/telegram-web-session";

function getCanonicalApplicationOrigin(request: NextRequest): string | null {
  const configuredUrl = process.env.NEXT_PUBLIC_APP_URL;

  if (configuredUrl) {
    try {
      const url = new URL(configuredUrl);
      if (url.protocol !== "https:" && process.env.NODE_ENV === "production") {
        return null;
      }
      return url.origin;
    } catch {
      return null;
    }
  }

  // Only local development and isolated tests may fall back to request.url.
  // Production logout fails closed if the canonical public URL is missing.
  if (process.env.NODE_ENV === "production") return null;

  try {
    return new URL(request.url).origin;
  } catch {
    return null;
  }
}

function isSameOriginLogout(request: NextRequest): boolean {
  const canonicalOrigin = getCanonicalApplicationOrigin(request);
  if (!canonicalOrigin) return false;

  const fetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (fetchSite === "cross-site" || fetchSite === "same-site") return false;

  const origin = request.headers.get("origin");

  if (origin !== null) {
    try {
      const parsed = new URL(origin);
      return parsed.origin === origin.trim() && parsed.origin === canonicalOrigin;
    } catch {
      return false;
    }
  }

  return fetchSite === "same-origin" || fetchSite === "none";
}

export async function POST(request: NextRequest) {
  if (!isSameOriginLogout(request)) {
    return NextResponse.json({ error: "Недопустимый источник запроса" }, { status: 403 });
  }

  const response = NextResponse.json({ ok: true }, {
    headers: { "Cache-Control": "no-store, max-age=0" },
  });

  // Clearing the HttpOnly cookie must happen on the server. The path and
  // security attributes match the session cookies issued by web login and
  // the Mini App; repeating the request is intentionally harmless.
  response.cookies.set(COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    maxAge: 0,
    expires: new Date(0),
    path: "/",
  });

  return response;
}
