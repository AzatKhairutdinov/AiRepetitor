import { hashPassword } from "better-auth/crypto";
import { env as workerEnv } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { passwordStatements } from "../scripts/password-sql.ts";
import { cheapPasswordHash, isCheapHash } from "./auth.testing.ts";
import type { Env } from "./shared/env.ts";
import app from "./index.ts";

// Generated per run so no secret-looking literals live in the repo.
const randomValue = () => `${crypto.randomUUID()}${crypto.randomUUID()}`;

// The real migrations are applied to the test database by `src/test-setup.ts`.
const env: Pick<Env, "DB" | "BETTER_AUTH_SECRET" | "BETTER_AUTH_URL" | "TEST_PASSWORD_HASH"> = {
  DB: (workerEnv as unknown as Pick<Env, "DB">).DB,
  BETTER_AUTH_SECRET: randomValue(),
  BETTER_AUTH_URL: "http://localhost",
  TEST_PASSWORD_HASH: cheapPasswordHash,
};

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

/** The cookies of an answer, as a request sends them back. */
const cookieOf = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");

const newAccount = async () => {
  const credentials = {
    email: `${crypto.randomUUID()}@example.com`,
    password: randomValue(),
    name: "Student",
  };
  const signUp = await app.request("/api/auth/sign-up/email", json(credentials), env);
  expect(signUp.status).toBe(200);
  return { ...credentials, cookie: cookieOf(signUp) };
};

const post = (path: string, cookie: string, body: unknown) => {
  const init = json(body);
  return app.request(`/api/auth/${path}`, { ...init, headers: { ...init.headers, cookie } }, env);
};

/** The account of a session, or null when the session is over. */
const account = async (cookie: string) => {
  const res = await app.request("/api/auth/get-session", { headers: { cookie } }, env);
  return ((await res.json()) as { user: Record<string, unknown> } | null)?.user ?? null;
};

describe("the fields of «Мои данные»", () => {
  const filled = { firstName: "Анна", lastName: "Петрова", phone: "+7 900 000", country: "Россия" };
  const empty = { firstName: "", lastName: "", phone: "", country: "" };

  it("keeps the saved values", async () => {
    const { cookie } = await newAccount();
    expect((await post("update-user", cookie, filled)).status).toBe(200);
    expect(await account(cookie)).toMatchObject(filled);
  });

  it("accepts empty values", async () => {
    const { cookie } = await newAccount();
    await post("update-user", cookie, filled);
    expect((await post("update-user", cookie, empty)).status).toBe(200);
    expect(await account(cookie)).toMatchObject(empty);
  });

  it.each([
    ["firstName", 100],
    ["lastName", 100],
    ["phone", 32],
    ["country", 100],
  ])("does not save %s longer than %i characters", async (field, limit) => {
    const { cookie } = await newAccount();
    const longest = "a".repeat(limit);
    expect((await post("update-user", cookie, { [field]: longest })).status).toBe(200);
    expect((await post("update-user", cookie, { [field]: `${longest}a` })).status).toBe(400);
    expect(await account(cookie)).toMatchObject({ [field]: longest });
  });
});

describe("password change", () => {
  const change = (cookie: string, currentPassword: string, newPassword: string) =>
    post("change-password", cookie, { currentPassword, newPassword, revokeOtherSessions: false });

  const signIn = (email: string, password: string) =>
    app.request("/api/auth/sign-in/email", json({ email, password }), env);

  it("changes the password and keeps the other device signed in", async () => {
    const { email, password, cookie } = await newAccount();
    const otherDevice = cookieOf(await signIn(email, password));
    const next = randomValue().slice(0, 8);

    expect((await change(cookie, password, next)).status).toBe(200);
    expect(await account(otherDevice)).toMatchObject({ email });
    expect(await account(cookie)).toMatchObject({ email });
    expect((await signIn(email, password)).status).toBe(401);
    expect((await signIn(email, next)).status).toBe(200);
  });

  // The page turns these codes into its Russian errors.
  it.each([
    ["INVALID_PASSWORD", randomValue(), randomValue()],
    ["PASSWORD_TOO_SHORT", null, randomValue().slice(0, 7)],
  ])("refuses a change with %s and keeps the password", async (code, current, next) => {
    const { email, password, cookie } = await newAccount();
    const res = await change(cookie, current ?? password, next);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe(code);
    expect((await signIn(email, password)).status).toBe(200);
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

describe("the password command", () => {
  // The command writes the hash of Better Auth, so no cheap hash of the tests here.
  const real = { ...env, TEST_PASSWORD_HASH: undefined };
  const signIn = async (email: string, password: string) =>
    (await app.request("/api/auth/sign-in/email", json({ email, password }), real)).status;
  const setPassword = async (who: string, password: string) => {
    const statements = passwordStatements(who, await hashPassword(password), Date.now());
    const results = await env.DB.batch(statements.map((sql) => env.DB.prepare(sql)));
    return results.at(-1)!.results.length;
  };
  const credentials = { email: "Forgetful@example.com", password: randomValue(), name: "Student" };

  it("sets a new password for an e-mail and for a login", async () => {
    const signUp = await app.request("/api/auth/sign-up/email", json(credentials), real);
    expect(signUp.status).toBe(200);
    const [byEmail, byLogin] = [randomValue().slice(0, 40), randomValue().slice(0, 40)];

    expect(await setPassword("FORGETFUL@example.com", byEmail)).toBe(1);
    expect(await signIn(credentials.email, byEmail)).toBe(200);
    expect(await signIn(credentials.email, credentials.password)).toBe(401);

    await env.DB.prepare("UPDATE user SET username = 'masha' WHERE email = ?")
      .bind(credentials.email.toLowerCase())
      .run();
    expect(await setPassword("Masha", byLogin)).toBe(1);
    expect(await signIn(credentials.email, byLogin)).toBe(200);
  });

  it("gives an account without a password one", async () => {
    await env.DB.prepare("DELETE FROM account WHERE provider_id = 'credential'").run();
    const password = randomValue().slice(0, 40);
    expect(await setPassword(credentials.email, password)).toBe(1);
    expect(await signIn(credentials.email, password)).toBe(200);
  });

  it("finds no account for another name, however it is written", async () => {
    expect(await setPassword("nobody' OR '1' = '1", randomValue())).toBe(0);
  });
});
