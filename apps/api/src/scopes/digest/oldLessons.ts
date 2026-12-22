// The main phrases of old lessons: Digests written before the yellow marker have no `keyPhrases`.
// Each one gets one paid model request at most. The lesson is claimed with an empty list before
// the request, and only a refusal of the provider, which costs nothing, gives the claim back.
import { phraseStarts } from "@airepetitor/formats/phrases";
import type { WorkflowStep } from "cloudflare:workers";
import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { Digest } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { MaterialsGetDigestResponse as DigestSchema } from "../../../../../libs/contract/src/server/api.zod.ts";
import { materialDigest } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { ModelUnavailable } from "../../shared/models/chat.ts";
import { tutorModel } from "../../shared/models/roles.ts";
import { structured } from "../../shared/structured.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import { ask } from "./context.ts";
import { TUTOR_MAX_TOKENS } from "./tutor.ts";

/** The Tutor's answer: the field of the Digest alone. */
const answerShape = structured<Required<Pick<Digest, "keyPhrases">>>(
  "keyPhrases",
  DigestSchema.pick({ keyPhrases: true }).required(),
);

/** An empty list counts as a list: such a lesson was asked about already. */
const WITHOUT_PHRASES = sql`json_type(${materialDigest.digest}, '$.keyPhrases') is null`;

/** The stored Digest with these main phrases; nothing else of it changes. */
const withPhrases = (phrases: string[]) =>
  sql`json_set(${materialDigest.digest}, '$.keyPhrases', json(${JSON.stringify(phrases)}))`;

const oldLessons = (env: Env) =>
  drizzle(env.DB)
    .select({ materialId: materialDigest.materialId })
    .from(materialDigest)
    .where(WITHOUT_PHRASES);

export const hasOldLessons = async (env: Env) => (await oldLessons(env).limit(1)).length > 0;

async function markOldLesson(env: Env, materialId: string): Promise<void> {
  // The current Playbook: the edition of an old lesson has no such instruction.
  const instruction = embeddedPlaybook().file("content/tutor/key-phrases.md");
  const d = drizzle(env.DB);
  const [claimed] = await d
    .update(materialDigest)
    .set({ digest: withPhrases([]) })
    .where(and(eq(materialDigest.materialId, materialId), WITHOUT_PHRASES))
    .returning({ digest: materialDigest.digest, createdAt: materialDigest.createdAt });
  if (!claimed) return;
  // A lesson that is processed again meanwhile gets a new row time: nothing is written to it.
  const sameLesson = and(
    eq(materialDigest.materialId, materialId),
    eq(materialDigest.createdAt, claimed.createdAt),
  );
  try {
    const lesson = JSON.parse(claimed.digest) as Digest;
    const rules = lesson.blocks.flatMap((block) => block.rules);
    const answer = await ask(
      env,
      tutorModel(env),
      materialId,
      "keyPhrases",
      [
        { role: "system", content: instruction },
        {
          role: "user",
          content: `# О чём материал\n\n${lesson.about}\n\n# Правила\n\n${rules.join("\n\n")}`,
        },
      ],
      {
        json: answerShape.responseFormat(),
        maxTokens: TUTOR_MAX_TOKENS,
        retryRefusalsOnly: true,
      },
    );
    const read = answerShape.read(answer);
    if (!read.ok) {
      console.warn("The main phrases are outside the schema", materialId, read.errors);
      return;
    }
    const found = read.value.keyPhrases
      .map((phrase) => phrase.trim())
      .filter((phrase) => [lesson.about, ...rules].some((t) => phraseStarts(t, phrase).length > 0));
    await d
      .update(materialDigest)
      .set({ digest: withPhrases(found) })
      .where(sameLesson);
  } catch (error) {
    console.error("Could not pick the main phrases of a lesson", materialId, error);
    if (error instanceof ModelUnavailable && error.refused)
      await d
        .update(materialDigest)
        .set({ digest: sql`json_remove(${materialDigest.digest}, '$.keyPhrases')` })
        .where(sameLesson);
  }
}

/**
 * Picks the main phrases of every old lesson, one durable step for each. A step is never retried:
 * the next run takes the lessons that are still without a list.
 */
export async function markOldLessons(env: Env, step: Pick<WorkflowStep, "do">): Promise<void> {
  const ids = await step.do("old lessons", async () =>
    (await oldLessons(env)).map((row) => row.materialId),
  );
  for (const id of ids)
    await step.do(`main phrases of ${id}`, { retries: { limit: 0, delay: 0 } }, () =>
      markOldLesson(env, id),
    );
}
