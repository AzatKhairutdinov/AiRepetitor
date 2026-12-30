// The entry of a class learner by the Tutor's link, the sign-in by login and the e-mail after it.
import { env as workerEnv } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cheapPasswordHash } from "./auth.testing.ts";
import { user } from "./db/auth-schema.ts";
import { material, materialDigest, profile, tutorAccess } from "./db/schema.ts";
import app from "./index.ts";
import { createProfile, openClassProfile } from "./scopes/profiles/index.ts";
import type { Env } from "./shared/env.ts";
import {
  LEARNER_NOT_FOUND,
  LINK_DEAD,
  LINK_HAS_ACCOUNT,
  LINK_SIGNS_NOBODY_IN,
  LINK_OTHER_ACCOUNT,
  LINK_OWN_CLASS,
  LOGIN_TAKEN,
} from "./shared/reasons.ts";

// Generated per run so no secret-looking literals live in the repo.
const randomValue = () => `${crypto.randomUUID()}${crypto.randomUUID()}`;
const newLogin = () => `m.${crypto.randomUUID().slice(0, 8)}`;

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

/** The cookies of an answer, as a request sends them back. */
const cookieOf = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");

async function newAccount() {
  const email = `${crypto.randomUUID()}@example.com`;
  const password = randomValue();
  const res = await request("POST", "/api/auth/sign-up/email", undefined, {
    email,
    password,
    name: "Person",
  });
  expect(res.status).toBe(200);
  const [row] = await db.select({ id: user.id }).from(user).where(eq(user.email, email));
  return { id: row!.id, email, cookie: cookieOf(res) };
}

/** A Tutor with one class, and the two things the Tutor does with a link. */
async function newClass() {
  const tutor = await newAccount();
  await db.insert(tutorAccess).values({ email: tutor.email });
  await db.update(user).set({ firstName: "Анна" }).where(eq(user.id, tutor.id));
  const created = await request("POST", "/tutor/classes", tutor.cookie, {
    name: "Испанский A2",
    language: "es",
  });
  const { id } = (await created.json()) as { id: string };
  const learners = `/tutor/classes/${id}/learners`;

  const linkOf = async (learnerId: string) => {
    const res = await request("GET", `${learners}/${learnerId}`, tutor.cookie);
    return ((await res.json()) as { link?: { url: string; expiresAt: string } }).link;
  };
  const addLearner = async (name = "Маша") => {
    const res = await request("POST", learners, tutor.cookie, { name });
    const { id: learnerId } = (await res.json()) as { id: string };
    const link = (await linkOf(learnerId))!;
    return { id: learnerId, token: tokenOf(link.url), link };
  };
  const newLink = async (learnerId: string) => {
    const res = await request("POST", `${learners}/${learnerId}/link`, tutor.cookie);
    expect(res.status).toBe(200);
    return tokenOf(((await res.json()) as { url: string }).url);
  };
  return { tutor, id, learners, linkOf, addLearner, newLink };
}

const tokenOf = (url: string) => new URL(url).pathname.split("/").at(-1)!;

const page = async (token: string) =>
  (await request("GET", `/invitations/${token}`)).json() as Promise<{ state: string }>;

const createAccount = (token: string, login: string, password: string) =>
  request("POST", `/invitations/${token}/account`, undefined, { login, password });

const join = (token: string, cookie: string) =>
  request("POST", `/invitations/${token}/join`, cookie);

const signIn = (username: string, password: string) =>
  request("POST", "/api/auth/sign-in/username", undefined, { username, password });

const profilesOf = async (cookie: string) =>
  (await (await request("GET", "/profiles", cookie)).json()) as {
    items: { id: string }[];
    classes: { id: string }[];
    login?: string;
    email?: string;
    newPasswordFrom?: string;
  };

const accounts = async () => (await db.select({ id: user.id }).from(user)).length;

const lessonsIn = (profileId: string) =>
  db
    .select({ originId: material.originId })
    .from(material)
    .where(eq(material.profileId, profileId));

/** A lesson that the Tutor gave to the whole class. */
async function givenLesson(room: Awaited<ReturnType<typeof newClass>>): Promise<string> {
  const source = await openClassProfile(env, room.tutor.id, room.id);
  const lessonId = crypto.randomUUID();
  await db.insert(material).values({
    id: lessonId,
    profileId: source!.id,
    status: "digestReady",
    givenAt: new Date(),
    givenToAll: true,
  });
  await db.insert(materialDigest).values({
    materialId: lessonId,
    digest: JSON.stringify({ about: "", map: [], blocks: [], words: [] }),
    playbookEdition: "test",
  });
  return lessonId;
}

/** Sends a request while no lesson can be copied to a learner, so the entry stops halfway. */
async function withNoCopy(send: () => Response | Promise<Response>) {
  await env.DB.prepare(
    "CREATE TRIGGER no_lesson BEFORE INSERT ON material BEGIN SELECT RAISE(ABORT, 'no copy'); END",
  ).run();
  try {
    return await send();
  } finally {
    await env.DB.prepare("DROP TRIGGER no_lesson").run();
  }
}

/** A new learner of a class who entered by the link with a login and a password. */
async function newLearner(room: Awaited<ReturnType<typeof newClass>>) {
  const learner = await room.addLearner();
  const login = newLogin();
  const password = randomValue();
  const res = await createAccount(learner.token, login, password);
  expect(res.status).toBe(201);
  const { profileId } = (await res.json()) as { profileId: string };
  return { ...learner, login, password, profileId, cookie: cookieOf(res) };
}

const DAY_MS = 24 * 60 * 60 * 1000;

afterEach(() => {
  vi.useRealTimers();
});

describe("the link of a learner", () => {
  it("is made with the learner, is signed and works 7 days", async () => {
    const room = await newClass();
    const before = Date.now();
    const { link, token } = await room.addLearner();
    expect(link.url).toBe(`http://localhost/join/${token}`);
    const lifetime = Date.parse(link.expiresAt) - before;
    expect(Math.round(lifetime / DAY_MS)).toBe(7);

    expect(await page(token)).toEqual({
      state: "join",
      className: "Испанский A2",
      tutorName: "Анна",
    });
    expect(await page(`${token}x`)).toEqual({ state: "dead" });
    expect(await page("t")).toEqual({ state: "dead" });
  });

  it("stops after 7 days", async () => {
    const room = await newClass();
    const learner = await room.addLearner();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 8 * DAY_MS);
    expect(await page(learner.token)).toEqual({ state: "dead" });
    const res = await createAccount(learner.token, newLogin(), randomValue());
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ message: LINK_DEAD });
  });

  it("stops when a new one is made, and when the learner is removed", async () => {
    const room = await newClass();
    const learner = await room.addLearner();
    const second = await room.newLink(learner.id);
    expect(await page(learner.token)).toEqual({ state: "dead" });
    expect(await page(second)).toMatchObject({ state: "join" });

    await request("DELETE", `${room.learners}/${learner.id}`, room.tutor.cookie);
    expect(await page(second)).toEqual({ state: "dead" });
    const res = await request("POST", `${room.learners}/${learner.id}/link`, room.tutor.cookie);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ message: LEARNER_NOT_FOUND });
  });
});

describe("a new learner", () => {
  it("makes an account without an e-mail and gets the class notebook", async () => {
    const room = await newClass();
    const learner = await newLearner(room);

    const list = await profilesOf(learner.cookie);
    expect(list.classes.map((c) => c.id)).toEqual([learner.profileId]);
    expect(list.login).toBe(learner.login);
    expect(list).not.toHaveProperty("email");
    expect(list.newPasswordFrom).toBe("tutor");
    // The link is used up, and the Tutor sees none.
    expect(await page(learner.token)).toEqual({ state: "dead" });
    expect(await room.linkOf(learner.id)).toBeUndefined();

    expect((await signIn(learner.login.toUpperCase(), learner.password)).status).toBe(200);
    const wrong = await signIn(learner.login, randomValue());
    expect(wrong.status).toBe(401);
    expect(await wrong.json()).toMatchObject({ code: "INVALID_USERNAME_OR_PASSWORD" });
  });

  it("gets the lessons already given to the class", async () => {
    const room = await newClass();
    const lessonId = await givenLesson(room);
    const learner = await newLearner(room);
    expect(await lessonsIn(learner.profileId)).toEqual([{ originId: lessonId }]);
  });

  it("gets them by a new password, after an entry that stopped halfway", async () => {
    const room = await newClass();
    const lessonId = await givenLesson(room);
    const learner = await room.addLearner();
    const login = newLogin();

    const failed = await withNoCopy(() => createAccount(learner.token, login, randomValue()));
    expect(failed.status).toBe(500);
    // The same link works again, and now offers a new password for the account it made.
    expect(await page(learner.token)).toMatchObject({ state: "reset" });
    expect((await createAccount(learner.token, login, randomValue())).status).toBe(403);

    const res = await request("POST", `/invitations/${learner.token}/password`, undefined, {
      password: randomValue(),
    });
    expect(res.status).toBe(204);
    const [notebook] = (await profilesOf(cookieOf(res))).classes;
    expect(await lessonsIn(notebook!.id)).toEqual([{ originId: lessonId }]);
  });

  it("is asked for another login when the login is taken, with the same link", async () => {
    const room = await newClass();
    const first = await newLearner(room);
    const second = await room.addLearner("Петя");
    const before = await accounts();

    const taken = await createAccount(second.token, first.login.toUpperCase(), randomValue());
    expect(taken.status).toBe(409);
    expect(await taken.json()).toEqual({ message: LOGIN_TAKEN });
    expect(await accounts()).toBe(before);
    expect((await createAccount(second.token, newLogin(), randomValue())).status).toBe(201);
  });

  it("gets no account for a login or a password that breaks the rules", async () => {
    const room = await newClass();
    const learner = await room.addLearner();
    const before = await accounts();
    for (const [login, password] of [
      ["ab", randomValue()],
      ["a".repeat(31), randomValue()],
      ["маша", randomValue()],
      ["ma sha", randomValue()],
      ["masha@example.com", randomValue()],
      [newLogin(), "1234567"],
    ]) {
      const res = await createAccount(learner.token, login!, password!);
      expect([login, res.status]).toEqual([login, 400]);
    }
    expect(await accounts()).toBe(before);
    expect(await page(learner.token)).toMatchObject({ state: "join" });
  });

  it("is the only one that a link lets in", async () => {
    const room = await newClass();
    const learner = await room.addLearner();
    const before = await accounts();
    const answers = await Promise.all([
      createAccount(learner.token, newLogin(), randomValue()),
      createAccount(learner.token, newLogin(), randomValue()),
    ]);
    expect(answers.filter((res) => res.status === 201)).toHaveLength(1);
    expect(await accounts()).toBe(before + 1);
  });
});

describe("a person with an account", () => {
  it("adds the class to the account, apart from the own notebooks", async () => {
    const room = await newClass();
    const learner = await room.addLearner();
    const person = await newAccount();
    const own = await createProfile(env, person.id, "es");

    expect((await request("POST", `/invitations/${learner.token}/join`)).status).toBe(401);
    const res = await join(learner.token, person.cookie);
    expect(res.status).toBe(200);
    const { profileId } = (await res.json()) as { profileId: string };

    const list = await profilesOf(person.cookie);
    expect(list.items.map((p) => p.id)).toEqual([own!.id]);
    expect(list.classes.map((c) => c.id)).toEqual([profileId]);
    expect(list.newPasswordFrom).toBe("owner");
    const again = await join(learner.token, person.cookie);
    expect(again.status).toBe(404);
    expect(await again.json()).toEqual({ message: LINK_DEAD });
  });

  it("gets the lessons at the next try, after an entry that stopped halfway", async () => {
    const room = await newClass();
    const lessonId = await givenLesson(room);
    const learner = await room.addLearner();
    const person = await newAccount();

    const failed = await withNoCopy(() => join(learner.token, person.cookie));
    expect(failed.status).toBe(500);
    const res = await join(learner.token, person.cookie);
    expect(res.status).toBe(200);
    const { profileId } = (await res.json()) as { profileId: string };
    expect(await lessonsIn(profileId)).toEqual([{ originId: lessonId }]);
    expect(await page(learner.token)).toEqual({ state: "dead" });
  });

  it("keeps one membership when the person is in the class already", async () => {
    const room = await newClass();
    const learner = await newLearner(room);
    const other = await room.addLearner("Маша С.");

    const res = await join(other.token, learner.cookie);
    expect(await res.json()).toEqual({ profileId: learner.profileId });
    expect(await room.linkOf(other.id)).toBeDefined();
  });

  it("is not the Tutor of the class, and not another learner", async () => {
    const room = await newClass();
    const learner = await room.addLearner();
    const own = await join(learner.token, room.tutor.cookie);
    expect(own.status).toBe(403);
    expect(await own.json()).toEqual({ message: LINK_OWN_CLASS });

    const entered = await newLearner(room);
    const link = await room.newLink(entered.id);
    const person = await newAccount();
    const other = await join(link, person.cookie);
    expect(other.status).toBe(403);
    expect(await other.json()).toEqual({ message: LINK_OTHER_ACCOUNT });
    const account = await createAccount(link, newLogin(), randomValue());
    expect(account.status).toBe(403);
    expect(await account.json()).toEqual({ message: LINK_HAS_ACCOUNT });
  });
});

describe("a new link of a learner who entered", () => {
  const setPassword = (token: string, password: string) =>
    request("POST", `/invitations/${token}/password`, undefined, { password });

  it("sets a new password for an account with class notebooks only and no e-mail", async () => {
    const room = await newClass();
    const learner = await newLearner(room);
    const link = await room.newLink(learner.id);
    expect(await page(link)).toMatchObject({ state: "reset" });

    const password = randomValue();
    const res = await setPassword(link, password);
    expect(res.status).toBe(204);
    expect((await profilesOf(cookieOf(res))).login).toBe(learner.login);
    // The earlier sessions and the earlier password are over, and so is the link.
    expect((await request("GET", "/profiles", learner.cookie)).status).toBe(401);
    expect((await signIn(learner.login, learner.password)).status).toBe(401);
    expect((await signIn(learner.login, password)).status).toBe(200);
    expect(await page(link)).toEqual({ state: "dead" });
  });

  it("asks an account with another notebook to sign in", async () => {
    const room = await newClass();
    const learner = await newLearner(room);
    const [row] = await db
      .select({ userId: profile.userId })
      .from(profile)
      .where(eq(profile.id, learner.profileId));
    await createProfile(env, row!.userId, "en");
    const link = await room.newLink(learner.id);

    expect(await page(link)).toMatchObject({ state: "signIn" });
    const res = await setPassword(link, randomValue());
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ message: LINK_SIGNS_NOBODY_IN });
    expect(res.headers.getSetCookie()).toEqual([]);
    expect((await profilesOf(learner.cookie)).newPasswordFrom).toBe("owner");
    expect((await signIn(learner.login, learner.password)).status).toBe(200);
    expect((await join(link, learner.cookie)).status).toBe(200);
  });

  it("asks an account with a class of another Tutor to sign in", async () => {
    const [room, other] = [await newClass(), await newClass()];
    const learner = await newLearner(room);
    const second = await other.addLearner();
    expect((await join(second.token, learner.cookie)).status).toBe(200);

    expect(await page(await room.newLink(learner.id))).toMatchObject({ state: "signIn" });
    expect((await profilesOf(learner.cookie)).newPasswordFrom).toBe("owner");
  });
});

describe("the e-mail of an account with a login", () => {
  const changeEmail = (cookie: string, newEmail: string) =>
    request("POST", "/api/auth/change-email", cookie, { newEmail });

  it("is saved once, and the link then asks the person to sign in", async () => {
    const room = await newClass();
    const learner = await newLearner(room);
    const email = `${crypto.randomUUID()}@example.com`;

    expect((await changeEmail(learner.cookie, email)).status).toBe(200);
    const list = await profilesOf(learner.cookie);
    expect(list.email).toBe(email);
    expect(list.newPasswordFrom).toBe("owner");
    expect(await page(await room.newLink(learner.id))).toMatchObject({ state: "signIn" });
    const again = await changeEmail(learner.cookie, `x.${email}`);
    expect(again.status).toBe(400);
  });

  it("is not changed for an account that has one", async () => {
    const person = await newAccount();
    const res = await changeEmail(person.cookie, `${crypto.randomUUID()}@example.com`);
    expect(res.status).toBe(400);
    expect((await profilesOf(person.cookie)).email).toBe(person.email);
  });
});
