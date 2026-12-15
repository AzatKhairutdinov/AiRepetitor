import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getPlatformProxy } from "wrangler";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cheapPasswordHash, isCheapHash } from "./auth.testing.ts";
import type { Env } from "./env.ts";
import app from "./index.ts";

// Generated per run so no secret-looking literals live in the repo.
const randomValue = () => `${crypto.randomUUID()}${crypto.randomUUID()}`;

let env: Pick<Env, "DB" | "BETTER_AUTH_SECRET" | "BETTER_AUTH_URL" | "TEST_PASSWORD_HASH">;
let dispose: () => Promise<void>;

beforeAll(async () => {
  const proxy = await getPlatformProxy<Pick<Env, "DB">>({
    configPath: join(import.meta.dirname, "../wrangler.toml"),
    persist: false,
  });
  dispose = proxy.dispose;

  // Apply the real migrations to the throwaway local D1.
  const dir = join(import.meta.dirname, "../migrations");
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    const statements = readFileSync(join(dir, file), "utf-8")
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const statement of statements) {
      await proxy.env.DB.prepare(statement).run();
    }
  }

  env = {
    DB: proxy.env.DB,
    BETTER_AUTH_SECRET: randomValue(),
    BETTER_AUTH_URL: "http://localhost",
    TEST_PASSWORD_HASH: cheapPasswordHash,
  };
});

afterAll(async () => {
  await dispose();
});

const json = (body: unknown) => ({
  method: "POST",
  headers: { "content-type": "application/json", origin: "http://localhost" },
  body: JSON.stringify(body),
});

describe("auth", () => {
  const credentials = {
    email: "student@example.com",
    password: randomValue(),
    name: "Student",
  };

  it("signs up, signs in and returns the session", async () => {
    const signUp = await app.request("/api/auth/sign-up/email", json(credentials), env);
    expect(signUp.status).toBe(200);

    const signIn = await app.request(
      "/api/auth/sign-in/email",
      json({ email: credentials.email, password: credentials.password }),
      env,
    );
    expect(signIn.status).toBe(200);
    const cookie = signIn.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
    expect(cookie).toContain("session_token");

    const session = await app.request("/api/auth/get-session", { headers: { cookie } }, env);
    const body = (await session.json()) as { user: { email: string } };
    expect(body.user.email).toBe(credentials.email);
  });

  it("rejects a wrong password", async () => {
    const res = await app.request(
      "/api/auth/sign-in/email",
      json({ email: credentials.email, password: randomValue() }),
      env,
    );
    expect(res.status).toBe(401);
  });
});

// The real hash is slow on purpose, so each test here does as few hash runs as it can.
describe("production hashing", () => {
  /** The Env of the app without the test hash, as a deployment has it. */
  const productionEnv = (extra: Partial<Pick<Env, "TEST_PASSWORD_HASH">> = {}) => ({
    DB: env.DB,
    BETTER_AUTH_SECRET: env.BETTER_AUTH_SECRET,
    BETTER_AUTH_URL: env.BETTER_AUTH_URL,
    ...extra,
  });

  const storedHash = async (email: string) =>
    (
      await env.DB.prepare(
        "SELECT account.password AS hash FROM account JOIN user ON user.id = account.user_id WHERE user.email = ?",
      )
        .bind(email)
        .first<{ hash: string }>()
    )?.hash ?? "";

  const newCredentials = () => ({
    email: `${crypto.randomUUID()}@example.com`,
    password: randomValue(),
    name: "Student",
  });

  it("stores a real hash, not the test hash, when the Env has none", async () => {
    const credentials = newCredentials();
    const signUp = await app.request("/api/auth/sign-up/email", json(credentials), productionEnv());
    expect(signUp.status).toBe(200);
    const stored = await storedHash(credentials.email);
    expect(stored).not.toBe("");
    expect(isCheapHash(stored)).toBe(false);
    expect(stored).not.toContain(credentials.password);
  });

  it("ignores a test hash that is not a pair of functions", async () => {
    const credentials = newCredentials();
    const notFunctions = { hash: "fast", verify: true } as unknown as Env["TEST_PASSWORD_HASH"];
    const signUp = await app.request(
      "/api/auth/sign-up/email",
      json(credentials),
      productionEnv({ TEST_PASSWORD_HASH: notFunctions }),
    );
    expect(signUp.status).toBe(200);
    expect(isCheapHash(await storedHash(credentials.email))).toBe(false);
  });

  it("refuses a wrong password against a real hash", async () => {
    const credentials = newCredentials();
    const signUp = await app.request("/api/auth/sign-up/email", json(credentials), productionEnv());
    expect(signUp.status).toBe(200);

    const wrong = await app.request(
      "/api/auth/sign-in/email",
      json({ email: credentials.email, password: randomValue() }),
      productionEnv(),
    );
    expect(wrong.status).toBe(401);
  });
});
