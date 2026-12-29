// GET and PUT /onboarding with a real D1: the test runs inside workerd (apps/api/vitest.config.ts).
import { env as workerEnv } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { describe, expect, it } from "vitest";
import { cheapPasswordHash } from "./auth.testing.ts";
import { material, onboarding } from "./db/schema.ts";
import type { Env } from "./shared/env.ts";
import app from "./index.ts";

// Generated per run so no secret-looking literals live in the repo.
const randomValue = () => `${crypto.randomUUID()}${crypto.randomUUID()}`;
const ORIGIN = "http://localhost";

// The real migrations are applied to the test database by `src/test-setup.ts`.
const env: Pick<Env, "DB" | "BETTER_AUTH_SECRET" | "BETTER_AUTH_URL" | "TEST_PASSWORD_HASH"> = {
  DB: (workerEnv as unknown as Pick<Env, "DB">).DB,
  BETTER_AUTH_SECRET: randomValue(),
  BETTER_AUTH_URL: ORIGIN,
  TEST_PASSWORD_HASH: cheapPasswordHash,
};

const db = () => drizzle(env.DB);

const call = (cookie: string, path: string, method = "GET", body?: unknown) =>
  app.request(
    path,
    {
      method,
      headers: { cookie, origin: ORIGIN, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
    env,
  );

/** A new account and its calls of /onboarding. */
async function newLearner() {
  const signUp = await call("", "/api/auth/sign-up/email", "POST", {
    email: `${crypto.randomUUID()}@example.com`,
    password: randomValue(),
    name: "Ученик",
  });
  expect(signUp.status).toBe(200);
  const { user } = (await signUp.json()) as { user: { id: string } };
  const cookie = signUp.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");

  return {
    userId: user.id,
    save: (body: unknown) => call(cookie, "/onboarding", "PUT", body),
    read: () => call(cookie, "/onboarding"),
    record: async () => (await call(cookie, "/onboarding")).json(),
    /** A lesson of a new Profile of this account. */
    async lesson() {
      const res = await call(cookie, "/profiles", "POST", { language: "es" });
      const { id: profileId } = (await res.json()) as { id: string };
      const id = crypto.randomUUID();
      await db().insert(material).values({ id, profileId, status: "uploading" });
      return id;
    },
  };
}

const rowsOf = (userId: string) =>
  db().select().from(onboarding).where(eq(onboarding.userId, userId));

describe("/onboarding", () => {
  it("answers that there is no record before the first save", async () => {
    const learner = await newLearner();
    expect((await learner.read()).status).toBe(404);
  });

  it("returns the saved step, language and lesson on the next read", async () => {
    const learner = await newLearner();
    const sent = { step: "wait", language: "es", materialId: await learner.lesson() };

    const saved = await learner.save(sent);
    expect(saved.status).toBe(200);
    expect(await saved.json()).toEqual(sent);
    expect(await learner.record()).toEqual(sent);
  });

  it("changes the one record of the account on a new save", async () => {
    const learner = await newLearner();
    await learner.save({ step: "lang" });
    expect(await learner.record()).toEqual({ step: "lang" });

    const materialId = await learner.lesson();
    await learner.save({ step: "wait", language: "sr", materialId });
    expect(await learner.record()).toEqual({ step: "wait", language: "sr", materialId });

    // The whole record is replaced: what the body leaves out is empty.
    await learner.save({ step: "finished" });
    expect(await learner.record()).toEqual({ step: "finished" });
    expect(await rowsOf(learner.userId)).toHaveLength(1);
  });

  it("refuses a signed-out caller", async () => {
    expect((await call("", "/onboarding")).status).toBe(401);
    expect((await call("", "/onboarding", "PUT", { step: "lang" })).status).toBe(401);
  });

  it("keeps the record of each account apart", async () => {
    const first = await newLearner();
    const second = await newLearner();
    await first.save({ step: "first", language: "fr" });
    expect((await second.read()).status).toBe(404);

    await second.save({ step: "lang" });
    expect(await first.record()).toEqual({ step: "first", language: "fr" });
    expect(await second.record()).toEqual({ step: "lang" });
  });

  it("refuses a lesson of another account, as it refuses a missing one", async () => {
    const owner = await newLearner();
    const other = await newLearner();
    const materialId = await owner.lesson();
    await other.save({ step: "first", language: "de" });

    for (const id of [materialId, crypto.randomUUID(), ""]) {
      const res = await other.save({ step: "wait", language: "de", materialId: id });
      expect(res.status).toBe(404);
    }
    expect(await other.record()).toEqual({ step: "first", language: "de" });
  });

  it("refuses an unknown step and saves nothing", async () => {
    const learner = await newLearner();
    expect((await learner.save({ step: "example" })).status).toBe(400);
    expect((await learner.save({ language: "es" })).status).toBe(400);
    expect(await rowsOf(learner.userId)).toEqual([]);
  });

  it("keeps the step and forgets the lesson when the lesson is deleted", async () => {
    const learner = await newLearner();
    const materialId = await learner.lesson();
    await learner.save({ step: "wait", language: "es", materialId });

    await db().delete(material).where(eq(material.id, materialId));
    expect(await learner.record()).toEqual({ step: "wait", language: "es" });
  });
});
