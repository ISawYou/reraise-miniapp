import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";

const testUrl = process.env.EMAIL_OTP_POSTGRES_TEST_URL;
const integration = testUrl ? describe : describe.skip;

if (testUrl) {
  const parsed = new URL(testUrl);
  if (!["localhost", "127.0.0.1"].includes(parsed.hostname) || !parsed.pathname.includes("test")) {
    throw new Error("Email OTP integration tests require a disposable localhost test database");
  }
}

integration("PostgreSQL email OTP repository", () => {
  const email = `otp-cleanup-${process.pid}-${Date.now()}@example.invalid`;
  let client: ReturnType<typeof postgres>;
  let repository: import("../PostgresEmailOtpRepository").PostgresEmailOtpRepository;

  beforeAll(async () => {
    process.env.DATABASE_URL = testUrl!;
    client = postgres(testUrl!, { max: 2 });
    const { PostgresEmailOtpRepository } = await import("../PostgresEmailOtpRepository");
    repository = new PostgresEmailOtpRepository();
  });

  afterAll(async () => {
    if (client) {
      await client`DELETE FROM email_otp_codes WHERE email = ${email}`;
      await client.end();
    }
  });

  it("persists, finds, counts attempts, consumes, and invalidates one-time codes", async () => {
    const now = Date.now();
    const insert = (codeHash: string) => repository.create({
      email,
      purpose: "login",
      player_id: null,
      code_hash: codeHash,
      expires_at: new Date(now + 5 * 60_000).toISOString(),
      resend_after_at: new Date(now + 60_000).toISOString(),
      failed_attempts: 0,
    });

    await insert("synthetic-code-hash");
    const first = await repository.findLatestActive(email, "login");
    expect(first).toMatchObject({ email, purpose: "login", code_hash: "synthetic-code-hash", consumed_at: null });

    await repository.incrementFailedAttempts(first!.id, 1);
    expect((await repository.findLatestActive(email, "login"))?.failed_attempts).toBe(1);

    await repository.markConsumed(first!.id);
    expect(await repository.findLatestActive(email, "login")).toBeNull();

    await insert("replacement-code-hash");
    await repository.invalidateActive(email, "login");
    expect(await repository.findLatestActive(email, "login")).toBeNull();
  });
});
