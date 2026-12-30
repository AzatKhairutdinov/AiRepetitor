// The notebooks of a person with classes, and what the app says about the account.
import { env as workerEnv } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { describe, expect, it } from "vitest";
import { cheapPasswordHash } from "./auth.testing.ts";
import { user } from "./db/auth-schema.ts";
import { classroom, material, profile, tutorAccess } from "./db/schema.ts";
import app from "./index.ts";
import {
  createProfile,
  listProfiles,
  openClassProfile,
  releaseClassProfile,
} from "./scopes/profiles/index.ts";
import type { Env } from "./shared/env.ts";
import { TUTOR_ONLY } from "./shared/reasons.ts";

// Generated per run so no secret-looking literals live in the repo.
const randomValue = () => `${crypto.randomUUID()}${crypto.randomUUID()}`;

const env = {
  DB: (workerEnv as unknown as Pick<Env, "DB">).DB,
  BETTER_AUTH_SECRET: randomValue(),
  BETTER_AUTH_URL: "http://localhost",
  TEST_PASSWORD_HASH: cheapPasswordHash,
} as Env;
const db = drizzle(env.DB);

const request = (method: string, path: string, cookie?: string, body?: unknown) =>
  app.request(
    path,
    {
      method,
      headers: {
        origin: "http://localhost",
        ...(cookie && { cookie }),
        ...(body !== undefined && { "content-type": "application/json" }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    },
    env,
  );

async function newAccount() {
  const email = `${crypto.randomUUID()}@example.com`;
  const res = await request("POST", "/api/auth/sign-up/email", undefined, {
    email,
    password: randomValue(),
    name: "Person",
  });
  expect(res.status).toBe(200);
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  const [row] = await db.select({ id: user.id }).from(user).where(eq(user.email, email));
  return { id: row!.id, email, cookie };
}

async function newClass(tutorId: string, name: string) {
  const id = crypto.randomUUID();
  await db.insert(classroom).values({ id, tutorId, name, language: "es" });
  return id;
}

/** A lesson in the notebook: the content that must stay with it. */
async function addLesson(profileId: string) {
  const id = crypto.randomUUID();
  await db.insert(material).values({ id, profileId, status: "digestReady" });
  return id;
}

const lessonsOf = async (profileId: string) =>
  (await db.select().from(material).where(eq(material.profileId, profileId))).map((m) => m.id);

describe("own and class notebooks", () => {
  it("keeps one writable own notebook for each language", async () => {
    const person = await newAccount();
    const both = await Promise.all([
      createProfile(env, person.id, "es"),
      createProfile(env, person.id, "es"),
    ]);
    expect(both.filter(Boolean)).toHaveLength(1);
    await expect(
      db.insert(profile).values({ id: crypto.randomUUID(), userId: person.id, language: "es" }),
    ).rejects.toThrow();
    expect(await createProfile(env, person.id, "en")).not.toBeNull();
  });

  it("keeps one notebook for each class, apart from the own one of the language", async () => {
    const [tutor, person] = [await newAccount(), await newAccount()];
    const own = await createProfile(env, person.id, "es");
    const room = await newClass(tutor.id, "Испанский A2");
    const other = await newClass(tutor.id, "Испанский B1");
    const first = await openClassProfile(env, person.id, room);
    expect(first).toMatchObject({ language: "es", classroomId: room });
    expect(await openClassProfile(env, person.id, room)).toEqual(first);
    const second = await openClassProfile(env, person.id, other);
    expect(new Set([own?.id, first?.id, second?.id]).size).toBe(3);
    expect(await openClassProfile(env, person.id, crypto.randomUUID())).toBeNull();
  });

  it("lists a class notebook under the classes, with the Tutor's name", async () => {
    const [tutor, person] = [await newAccount(), await newAccount()];
    await db
      .update(user)
      .set({ firstName: "Анна", lastName: "Петрова" })
      .where(eq(user.id, tutor.id));
    const room = await newClass(tutor.id, "Испанский A2");
    await openClassProfile(env, tutor.id, room);
    const notebook = await openClassProfile(env, person.id, room);

    expect(await listProfiles(env, person.id)).toEqual({
      items: [],
      classes: [{ ...notebook, className: "Испанский A2", tutorName: "Анна Петрова" }],
      tutor: false,
      email: person.email,
      newPasswordFrom: "owner",
      removalMessageDue: false,
    });
    // The Tutor's notebook of the class is neither an own language nor a class of the Tutor.
    expect(await listProfiles(env, tutor.id)).toMatchObject({ items: [], classes: [] });
  });

  it("tells the Tutor state and the login, and hides the address of a login account", async () => {
    const person = await newAccount();
    await db.insert(tutorAccess).values({ email: person.email });
    expect(await listProfiles(env, person.id)).toMatchObject({ tutor: true, email: person.email });

    await db
      .update(user)
      .set({ username: "masha", displayUsername: "Masha", email: "x@login.invalid" })
      .where(eq(user.id, person.id));
    const list = await listProfiles(env, person.id);
    expect(list.login).toBe("Masha");
    expect(list).not.toHaveProperty("email");
  });

  it("makes a class notebook the own one, with all its content", async () => {
    const [tutor, person] = [await newAccount(), await newAccount()];
    const room = await newClass(tutor.id, "Испанский A2");
    const notebook = await openClassProfile(env, person.id, room);
    const lesson = await addLesson(notebook!.id);

    await releaseClassProfile(env, person.id, room);

    const list = await listProfiles(env, person.id);
    expect(list.classes).toEqual([]);
    expect(list.items).toEqual([
      {
        id: notebook!.id,
        language: "es",
        name: "Испанский",
        createdAt: notebook!.createdAt,
        removalMessageDue: true,
      },
    ]);
    expect(await lessonsOf(notebook!.id)).toEqual([lesson]);
    expect(await createProfile(env, person.id, "es")).toBeNull();
  });

  it("keeps a class notebook apart and read-only beside an own one", async () => {
    const [tutor, person] = [await newAccount(), await newAccount()];
    const own = await createProfile(env, person.id, "es");
    const room = await newClass(tutor.id, "Испанский A2");
    const notebook = await openClassProfile(env, person.id, room);
    const lesson = await addLesson(notebook!.id);

    await releaseClassProfile(env, person.id, room);

    const { items } = await listProfiles(env, person.id);
    expect(items).toHaveLength(2);
    expect(items.find((p) => p.id === own!.id)).toEqual(own);
    expect(items.find((p) => p.id === notebook!.id)).toMatchObject({
      readOnly: true,
      formerClass: "Испанский A2",
    });
    expect(await lessonsOf(notebook!.id)).toEqual([lesson]);
  });

  it("reports the removal message as due until the person reads it", async () => {
    const [tutor, person] = [await newAccount(), await newAccount()];
    const room = await newClass(tutor.id, "Испанский A2");
    await openClassProfile(env, person.id, room);
    await releaseClassProfile(env, person.id, room);
    const due = async () =>
      (await (await request("GET", "/profiles", person.cookie)).json()) as object;
    expect(await due()).toMatchObject({ removalMessageDue: true });

    const read = await request("POST", "/profiles/removal-message/read", person.cookie);
    expect(read.status).toBe(204);
    expect(await due()).toMatchObject({ removalMessageDue: false });
  });

  it("marks each notebook that came from a class until the person reads the message", async () => {
    const [tutor, person] = [await newAccount(), await newAccount()];
    const own = await createProfile(env, person.id, "es");
    const room = await newClass(tutor.id, "Испанский A2");
    const other = await newClass(tutor.id, "Испанский B1");
    const first = await openClassProfile(env, person.id, room);
    const second = await openClassProfile(env, person.id, other);
    const marked = async () =>
      (await listProfiles(env, person.id)).items
        .filter((p) => p.removalMessageDue)
        .map((p) => p.id);

    await releaseClassProfile(env, person.id, room);
    expect(await marked()).toEqual([first!.id]);
    await releaseClassProfile(env, person.id, other);
    expect((await marked()).sort()).toEqual([first!.id, second!.id].sort());

    await request("POST", "/profiles/removal-message/read", person.cookie);
    expect(await marked()).toEqual([]);
    expect((await listProfiles(env, person.id)).items.map((p) => p.id)).toContain(own!.id);
  });
});

const CLASS = "/tutor/classes";
const LEARNER = `${CLASS}/c/learners/l`;
const LESSON = `${CLASS}/c/lessons/m`;

/** Each operation that needs a session, with a body that passes its validator. */
const SIGNED_IN: [string, string, unknown?][] = [
  ["GET", CLASS],
  ["POST", CLASS, { name: "A2", language: "es" }],
  ["POST", `${CLASS}/c/learners`, { name: "Маша" }],
  ["GET", LEARNER],
  ["DELETE", LEARNER],
  ["POST", `${LEARNER}/link`],
  ["GET", `${CLASS}/c/lessons`],
  ["PUT", LESSON, { topic: "", digest: { about: "", map: [], blocks: [], words: [] } }],
  ["POST", `${LESSON}/give`, { learnerIds: [] }],
  ["GET", `${CLASS}/c/journal`],
  ["POST", "/invitations/t/join"],
];

describe("operations of the classes", () => {
  it("refuses each Tutor operation without Tutor access", async () => {
    const person = await newAccount();
    for (const [method, path, body] of SIGNED_IN.filter(([, p]) => p.startsWith("/tutor/"))) {
      const res = await request(method, path, person.cookie, body);
      expect([method, path, res.status]).toEqual([method, path, 403]);
      expect(await res.json()).toEqual({ message: TUTOR_ONLY });
    }
  });

  it("asks to sign in first where an account is needed", async () => {
    for (const [method, path, body] of SIGNED_IN) {
      const res = await request(method, path, undefined, body);
      expect([method, path, res.status]).toEqual([method, path, 401]);
    }
  });
});
