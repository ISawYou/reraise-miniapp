export async function ensureWrappedAvailable(initData: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  if (initData) {
    const session = await fetcher("/api/auth/telegram/mini-app-session", {
      method: "POST",
      cache: "no-store",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ initData }),
    });
    if (!session.ok) throw new Error("Не удалось подтвердить сессию Telegram");
  }
  const wrapped = await fetcher("/api/wrapped/2026", { cache: "no-store", credentials: "include" });
  return wrapped.ok;
}
