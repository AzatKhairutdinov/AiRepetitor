// «Здесь ошибка» with a real D1: the test runs inside workerd (apps/api/vitest.config.ts). The model
// is faked.
import { env as workerEnv } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type {
  CheckedRule,
  RuleCheckAnswer,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import {
  material,
  materialDigest,
  modelCall,
  profile,
  ruleCheck,
  textbookAngle,
  textbookEntry,
  textbookEntrySource,
  textbookTopic,
  user,
} from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import {
  RULE_CHANGED_SINCE,
  RULE_CHECK_FAILED,
  RULE_CHECK_LIMIT,
  RULE_CHECK_RUNNING,
  RULE_TAKE_BACK_FAILED,
} from "../../shared/reasons.ts";
import { getDigest } from "../intake/index.ts";
import { deleteMaterial } from "../lifecycle/index.ts";
import { checkRule, takeBackRuleFix } from "./ruleCheck.ts";
import { getTextbook } from "./textbook.ts";

const db = () => drizzle((workerEnv as unknown as Pick<Env, "DB">).DB);
const env = {
  ...(workerEnv as object),
  OPENAI_API_KEY: "test",
  LESSON_BASE_URL: "https://models.test/v1",
} as Env;

const WRONG = "Глагол soy говорит о месте.";
const RIGHT = "Глагол estoy говорит о месте.";
const EXAMPLE = { target: "Está en casa.", translation: "Он дома.", marked: ["Está"] };
const TABLE = {
  columns: ["Кто", "Форма"],
  rows: [
    [
      { segments: [{ text: "él", changed: false }] },
      { segments: [{ text: "está", changed: true }] },
    ],
  ],
};

/** The rules that a request holds, the pressed one first. */
const rulesOf = (request: string) =>
  request
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line) as CheckedRule);

/** An answer that writes estoy in place of soy in every rule that says it. */
const fixesAll = (rules: CheckedRule[]): RuleCheckAnswer => ({
  mistake: true,
  reply: "О месте говорит estoy.",
  rules: rules
    .filter((r) => JSON.stringify(r).includes(" soy "))
    .map((r) => JSON.parse(JSON.stringify(r).replaceAll(" soy ", " estoy ")) as CheckedRule),
});

const model = {
  requests: [] as string[],
  down: false,
  answer: fixesAll as (rules: CheckedRule[]) => RuleCheckAnswer | Promise<RuleCheckAnswer>,
};

const realFetch = globalThis.fetch;
beforeAll(() => {
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(init!.body as string) as { messages: { content: string }[] };
    const request = body.messages[1]!.content;
    model.requests.push(request);
    if (model.down) return new Response("no", { status: 400 });
    const content = JSON.stringify(await model.answer(rulesOf(request)));
    return Response.json({
      choices: [{ message: { content } }],
      usage: { prompt_tokens: 1000, completion_tokens: 200 },
    });
  }) as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = realFetch;
});
beforeEach(() => {
  model.requests = [];
  model.down = false;
  model.answer = fixesAll;
});

let seeded = 0;

/** A Learner with one lesson, and the Entry of its rule in «Учебник». */
async function seed() {
  const id = `rc${++seeded}`;
  const ids = {
    userId: `${id}-u`,
    profileId: `${id}-p`,
    materialId: `${id}-m`,
    entryId: `${id}-e`,
  };
  await db()
    .insert(user)
    .values({ id: ids.userId, name: "Ученик", email: `${id}@example.com` });
  await db().insert(profile).values({ id: ids.profileId, userId: ids.userId, language: "es" });
  await db().insert(material).values({
    id: ids.materialId,
    profileId: ids.profileId,
    status: "digestReady",
    textbookStatus: "done",
  });
  const digest = {
    about: "Урок о месте.",
    map: [{ blockId: "b1", title: "Место" }],
    blocks: [
      {
        id: "b1",
        title: "Место",
        rules: [WRONG],
        view: { kind: "table", table: TABLE },
        examples: [EXAMPLE],
      },
    ],
  };
  await db()
    .insert(materialDigest)
    .values({
      materialId: ids.materialId,
      digest: JSON.stringify(digest),
      playbookEdition: "1",
    });
  await db()
    .insert(textbookTopic)
    .values({
      id: `${id}-t`,
      profileId: ids.profileId,
      section: "grammar",
      title: "Глаголы",
      position: 0,
    });
  await db()
    .insert(textbookEntry)
    .values({
      id: ids.entryId,
      topicId: `${id}-t`,
      title: "Место",
      rule: JSON.stringify([WRONG]),
      examples: JSON.stringify([EXAMPLE]),
      tenses: "[]",
      position: 0,
    });
  await db()
    .insert(textbookEntrySource)
    .values({ entryId: ids.entryId, materialId: ids.materialId });
  await db().insert(textbookAngle).values({
    entryId: ids.entryId,
    materialId: ids.materialId,
    heading: "Где он",
    text: "Здесь нужен soy для места.",
  });
  return ids;
}

type Ids = Awaited<ReturnType<typeof seed>>;

/** The stored texts of the rule in both places. */
async function stored({ entryId, materialId }: Ids) {
  const [entry] = await db().select().from(textbookEntry).where(eq(textbookEntry.id, entryId));
  const [angle] = await db().select().from(textbookAngle).where(eq(textbookAngle.entryId, entryId));
  const [lesson] = await db()
    .select()
    .from(materialDigest)
    .where(eq(materialDigest.materialId, materialId));
  return { entry: entry!, angle: angle!.text, digest: lesson!.digest };
}

const press = (ids: Ids, note?: string) =>
  checkRule(env, ids.userId, ids.profileId, { entryId: ids.entryId, note });

/** The id of the check that «Учебник» can still take back. */
async function openCheck({ userId, profileId }: Ids) {
  const textbook = await getTextbook(env, userId, profileId);
  return textbook!.sections[0]!.topics[0]!.entries[0]!.checkId;
}

/** The fixes that the read of the lesson names, by the block of «Конспект». */
const lessonFixes = async ({ userId, materialId }: Ids) =>
  (await getDigest(env, userId, materialId))!.openFixes;

const pressLesson = (ids: Ids) =>
  checkRule(env, ids.userId, ids.profileId, { materialId: ids.materialId, blockId: "b1" });

const checksOf = ({ profileId }: Ids) =>
  db().select().from(ruleCheck).where(eq(ruleCheck.profileId, profileId));

/** `count` checks of the Profile, as they were started at that time. */
async function started(
  ids: Ids,
  count: number,
  createdAt: Date,
  status = "right",
  ruleRef = "other",
) {
  // One row at a time: a D1 statement takes at most 100 parameters.
  for (let i = 0; i < count; i++)
    await db()
      .insert(ruleCheck)
      .values({
        id: `${ids.profileId}-${ruleRef}-${createdAt.getTime()}-${i}`,
        profileId: ids.profileId,
        materialId: ids.materialId,
        ruleRef,
        status,
        createdAt,
      });
}

describe("the check of one rule", () => {
  it("fixes the rule in «Учебник» and «Конспект» with its notes, and takes the fix back", async () => {
    const ids = await seed();
    const before = await stored(ids);

    const result = await press(ids);
    expect(result).toMatchObject({ status: "fixed", text: "О месте говорит estoy." });
    const { changes, checkId } = result as Exclude<typeof result, string>;
    expect(changes).toContainEqual({ before: WRONG, after: RIGHT });
    expect(changes).toContainEqual({
      before: "Где он: Здесь нужен soy для места.",
      after: "Где он: Здесь нужен estoy для места.",
    });
    const fixed = await stored(ids);
    expect(JSON.parse(fixed.entry.rule)).toEqual([RIGHT]);
    // The tenses are read from the fixed rule again.
    expect(fixed.entry.tenses).toBeNull();
    expect(fixed.angle).toBe("Здесь нужен estoy для места.");
    expect(JSON.parse(fixed.digest)).toEqual(
      JSON.parse(before.digest.replace(WRONG, RIGHT)) as unknown,
    );
    expect(await openCheck(ids)).toBe(checkId);
    const calls = await db()
      .select()
      .from(modelCall)
      .where(eq(modelCall.materialId, ids.materialId));
    expect(calls).toMatchObject([{ step: "checkRule" }]);

    expect(await takeBackRuleFix(env, ids.userId, ids.profileId, checkId!)).toEqual({
      status: "restored",
    });
    const restored = await stored(ids);
    expect({ ...restored, entry: { ...restored.entry, tenses: "[]" } }).toEqual(before);
    expect(await openCheck(ids)).toBeUndefined();
    expect(await takeBackRuleFix(env, ids.userId, ids.profileId, checkId!)).toEqual({
      status: "restored",
    });
  });

  it("fixes the Entry too when the rule of «Конспект» is pressed", async () => {
    const ids = await seed();
    const result = await pressLesson(ids);
    expect(result).toMatchObject({ status: "fixed" });
    expect(model.requests[0]).toContain("## Правила тех же уроков из «Учебника»");
    expect(JSON.parse((await stored(ids)).entry.rule)).toEqual([RIGHT]);
  });

  it.each([
    ["«Конспект»", pressLesson],
    ["«Учебник»", press],
  ])("names a fix of %s in the lesson until it is taken back", async (_place, start) => {
    const ids = await seed();
    expect(await lessonFixes(ids)).toBeUndefined();

    const { checkId } = (await start(ids)) as { checkId: string };
    expect(await lessonFixes(ids)).toEqual({ b1: checkId });

    await takeBackRuleFix(env, ids.userId, ids.profileId, checkId);
    expect(await lessonFixes(ids)).toBeUndefined();
  });

  it("names a fix at the pressed rule of «Конспект» that changed «Учебник» only", async () => {
    const ids = await seed();
    const { digest } = await stored(ids);
    await db()
      .update(materialDigest)
      .set({ digest: digest.replace(WRONG, RIGHT) })
      .where(eq(materialDigest.materialId, ids.materialId));

    const { checkId } = (await pressLesson(ids)) as { checkId: string };
    expect(await lessonFixes(ids)).toEqual({ b1: checkId });

    // A redo writes the lesson anew.
    await db()
      .update(materialDigest)
      .set({ createdAt: new Date(Date.now() + 1000) })
      .where(eq(materialDigest.materialId, ids.materialId));
    expect(await lessonFixes(ids)).toBeUndefined();
  });

  it("names no fix in the lesson after the rule changed again", async () => {
    const ids = await seed();
    await pressLesson(ids);
    const { digest } = await stored(ids);
    await db()
      .update(materialDigest)
      .set({ digest: digest.replace(RIGHT, "Новое правило.") })
      .where(eq(materialDigest.materialId, ids.materialId));

    expect(await lessonFixes(ids)).toBeUndefined();
  });

  it("explains why a right rule is right, and does not store the note", async () => {
    const ids = await seed();
    const before = await stored(ids);
    model.answer = () => ({ mistake: false, reply: "Так и говорят.", rules: [] });

    expect(await press(ids, "кажется, нужен hay")).toEqual({
      status: "right",
      text: "Так и говорят.",
      changes: [],
    });
    expect(model.requests[0]).toContain("кажется, нужен hay");
    expect(await stored(ids)).toEqual(before);
    expect(JSON.stringify(await checksOf(ids))).not.toContain("hay");
  });

  it.each([
    ["the model gives no answer", () => (model.down = true)],
    [
      "the model finds a mistake and gives no fix",
      () => (model.answer = () => ({ mistake: true, reply: "Ошибка.", rules: [] })),
    ],
    [
      "the fix breaks the view of the rule",
      () =>
        (model.answer = (rules) => {
          const answer = fixesAll(rules);
          const block = answer.rules.find((r) => r.view)!;
          block.view!.table!.columns[0] = "Очень длинная подпись из семи разных слов";
          return answer;
        }),
    ],
  ])("keeps the rule when %s", async (_, break_) => {
    const ids = await seed();
    const before = await stored(ids);
    break_();
    expect(await press(ids)).toEqual({ status: "failed", text: RULE_CHECK_FAILED, changes: [] });
    expect(await stored(ids)).toEqual(before);
    expect(await checksOf(ids)).toMatchObject([{ status: "failed" }]);
  });

  it("keeps the rule when a lesson edit of the Profile runs", async () => {
    const ids = await seed();
    const { checkId } = (await press(ids)) as { checkId: string };
    const fixed = await stored(ids);
    await db()
      .update(material)
      .set({ textbookStatus: "pending" })
      .where(eq(material.id, ids.materialId));
    await db()
      .update(profile)
      .set({ activeMaterialId: ids.materialId })
      .where(eq(profile.id, ids.profileId));

    expect(await takeBackRuleFix(env, ids.userId, ids.profileId, checkId)).toEqual({
      status: "failed",
      text: RULE_TAKE_BACK_FAILED,
    });
    model.answer = (rules) => ({
      mistake: true,
      reply: "Нет.",
      rules: [{ ...rules[0]!, rules: ["Другое правило."] }],
    });
    expect(await press(ids)).toMatchObject({ status: "failed" });
    expect(await stored(ids)).toEqual(fixed);
  });

  it("keeps both places when a rule changed while the check ran", async () => {
    const ids = await seed();
    const before = await stored(ids);
    model.answer = async (rules) => {
      await db()
        .update(textbookEntry)
        .set({ rule: JSON.stringify(["Новое правило."]) })
        .where(eq(textbookEntry.id, ids.entryId));
      return fixesAll(rules);
    };
    expect(await press(ids)).toMatchObject({ status: "failed" });
    const after = await stored(ids);
    expect(after.digest).toBe(before.digest);
    expect(after.angle).toBe(before.angle);
    expect(JSON.parse(after.entry.rule)).toEqual(["Новое правило."]);
  });

  it("does not take a fix back after the rule changed", async () => {
    const ids = await seed();
    const { checkId } = (await press(ids)) as { checkId: string };
    await db()
      .update(textbookEntry)
      .set({ rule: JSON.stringify(["Новое правило."]) })
      .where(eq(textbookEntry.id, ids.entryId));
    const changed = await stored(ids);

    expect(await takeBackRuleFix(env, ids.userId, ids.profileId, checkId)).toEqual({
      status: "changed",
      text: RULE_CHANGED_SINCE,
    });
    expect(await stored(ids)).toEqual(changed);
    expect(await openCheck(ids)).toBeUndefined();
  });

  it("does not start a second check of a rule while one runs", async () => {
    const ids = await seed();
    await started(ids, 1, new Date(), "running", ids.entryId);
    expect(await press(ids)).toEqual({ status: "failed", text: RULE_CHECK_RUNNING, changes: [] });
    expect(model.requests).toHaveLength(0);
  });

  it("starts a check after one that never ended", async () => {
    const ids = await seed();
    await started(ids, 1, new Date(Date.now() - 6 * 60 * 1000), "running", ids.entryId);
    expect(await press(ids)).toMatchObject({ status: "fixed" });
  });

  it("starts no more than 20 checks a day, over all Profiles of the Learner", async () => {
    const ids = await seed();
    const other = { ...ids, profileId: `${ids.profileId}-de` };
    await db().insert(profile).values({ id: other.profileId, userId: ids.userId, language: "de" });
    await started(ids, 3, new Date(Date.now() - 24 * 60 * 60 * 1000));
    await started(other, 19, new Date());

    expect(await press(ids)).toMatchObject({ status: "fixed" });
    expect(await press(ids)).toEqual({ status: "limit", text: RULE_CHECK_LIMIT, changes: [] });
    expect(model.requests).toHaveLength(1);
  });

  it("refuses the check and the take-back to another Learner", async () => {
    const ids = await seed();
    const stranger = await seed();
    const { checkId } = (await press(ids)) as { checkId: string };
    const request = { entryId: ids.entryId };

    expect(await checkRule(env, stranger.userId, ids.profileId, request)).toBe("notFound");
    expect(await checkRule(env, stranger.userId, stranger.profileId, request)).toBe("notFound");
    expect(await takeBackRuleFix(env, stranger.userId, ids.profileId, checkId)).toBe("notFound");
    expect(await takeBackRuleFix(env, stranger.userId, stranger.profileId, checkId)).toBe(
      "notFound",
    );
    expect(await checkRule(env, ids.userId, ids.profileId, {})).toBe("badRequest");
  });

  it("deletes the stored checks of a deleted lesson", async () => {
    const ids = await seed();
    // The check counts on the first lesson of the rule, and fixes a text of this one too.
    const second = `${ids.materialId}-2`;
    await db()
      .insert(material)
      .values({
        id: second,
        profileId: ids.profileId,
        status: "digestReady",
        textbookStatus: "done",
        // Later than the first lesson, so the cost counts on the first one.
        createdAt: new Date(Date.now() + 1000),
      });
    const { digest } = await stored(ids);
    await db().insert(materialDigest).values({ materialId: second, digest, playbookEdition: "1" });
    await db().insert(textbookEntrySource).values({ entryId: ids.entryId, materialId: second });
    expect(await press(ids)).toMatchObject({ status: "fixed" });
    expect(await checksOf(ids)).toMatchObject([{ materialId: ids.materialId }]);

    expect(await deleteMaterial(env, ids.userId, second)).toBe("ok");
    expect(await checksOf(ids)).toEqual([]);
  });
});
