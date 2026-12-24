// The check of each file after the reading: the Tutor model says whether the file is about the
// language of the Profile. Only «doesNotFit» skips a file; in every doubt the file is analysed.
import { and, asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { MaterialProcessingEvent } from "@airepetitor/flows";
import { z } from "zod";
import type { LanguageCode } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { material, profile, source, sourceText } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { type ChatMessage, type ChatOptions, chat } from "../../shared/models/chat.ts";
import { tutorModel } from "../../shared/models/roles.ts";
import { skippedFileReason } from "../../shared/reasons.ts";
import { objectStoreFor } from "../../shared/storage.ts";
import { structured } from "../../shared/structured.ts";
import { type ModelCallRecord, costMicroUsd, costStatements } from "../economy/index.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import { languageName } from "../profiles/index.ts";
import { fill } from "./context.ts";

const INSTRUCTION = "content/tutor/relevance.md";
/** A text up to this length is judged whole. */
const WHOLE_UP_TO = 6_000;
/** The length of the start, the middle and the end that a longer text is judged on first. */
const PART = 2_000;
/** Files judged at once: a Worker has few outgoing connections. */
const AT_ONCE = 4;

export type Verdict = "fits" | "doesNotFit" | "unsure";

const answerShape = structured(
  "FileRelevance",
  z.object({ verdict: z.enum(["fits", "doesNotFit", "unsure"]) }),
);

export const judgeOptions = (): ChatOptions => ({
  json: answerShape.responseFormat(),
  temperature: 0,
  // Room for one word of JSON and the reasoning of the model.
  maxTokens: 4_000,
  timeoutMs: 60_000,
});

// Quoted, so the text of the file stays one line and reads as data only.
const quoted = (title: string, text: string) => `${title}: ${JSON.stringify(text)}`;

function threeParts(text: string): string {
  const middle = Math.floor((text.length - PART) / 2);
  return [
    "Файл длинный. Вот три его части.",
    quoted("Начало файла", text.slice(0, PART)),
    quoted("Середина файла", text.slice(middle, middle + PART)),
    quoted("Конец файла", text.slice(-PART)),
  ].join("\n\n");
}

/**
 * The verdict on the text of one file. A long text is judged on three parts first, and is read
 * whole before it is called «doesNotFit». Throws when the model fails or its answer cannot be read.
 */
export async function judgeText(
  call: (messages: ChatMessage[]) => Promise<string>,
  instruction: string,
  language: string,
  text: string,
): Promise<Verdict> {
  const verdictOn = async (content: string) => {
    const read = answerShape.read(
      await call([
        { role: "system", content: fill(instruction, language) },
        { role: "user", content },
      ]),
    );
    if (!read.ok) throw new Error(`The answer is outside the schema: ${read.errors.join(" ")}`);
    return read.value.verdict;
  };
  const whole = () => verdictOn(quoted("Текст файла", text));
  if (text.length <= WHOLE_UP_TO) return whole();
  const first = await verdictOn(threeParts(text));
  return first === "doesNotFit" ? whole() : first;
}

/**
 * Judges every file of the Material that has a text and no mark yet, and stores each mark at once,
 * so a step that runs again pays only for the files it did not judge. A file that cannot be judged
 * is analysed. Returns the machine's event: how many files fit, and which are skipped.
 */
export async function judgeFiles(env: Env, materialId: string): Promise<MaterialProcessingEvent> {
  const d = drizzle(env.DB);
  const [[row], files] = await d.batch([
    d
      .select({ language: profile.language })
      .from(material)
      .innerJoin(profile, eq(profile.id, material.profileId))
      .where(eq(material.id, materialId)),
    d
      .select({
        id: source.id,
        fileName: source.fileName,
        relevance: source.relevance,
        textKey: sourceText.textKey,
      })
      .from(sourceText)
      .innerJoin(source, eq(source.id, sourceText.sourceId))
      .where(eq(source.materialId, materialId))
      .orderBy(asc(source.position)),
  ]);
  if (!row) throw new Error(`Material ${materialId} not found`);
  const language = languageName(row.language as LanguageCode);

  // The current Playbook: the edition of an older Material has no such instruction.
  const playbook = embeddedPlaybook();
  const instruction = playbook.has(INSTRUCTION) ? playbook.file(INSTRUCTION) : null;
  const store = objectStoreFor(env);
  const model = tutorModel(env);

  const judge = async (file: (typeof files)[number]) => {
    if (file.relevance) return file;
    const text = await store.readText(file.textKey);
    if (text === null) throw new Error(`The text of ${file.fileName} is not in storage`);
    const calls: ModelCallRecord[] = [];
    const call = async (messages: ChatMessage[]) => {
      const result = await chat(model, messages, judgeOptions());
      calls.push({
        step: "relevance",
        model: model.model,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        reasoningTokens: result.reasoningTokens,
        costMicroUsd: costMicroUsd(model.model, result.inputTokens, result.outputTokens),
      });
      return result.text;
    };
    let verdict: Verdict = "unsure";
    try {
      if (instruction) verdict = await judgeText(call, instruction, language, text);
    } catch (error) {
      console.warn("Could not check a file, so it is analysed", materialId, file.id, error);
    }
    const relevance = verdict === "doesNotFit" ? ("skipped" as const) : ("fits" as const);
    // The mark and the cost of the calls are one D1 call.
    await d.batch([
      d.update(source).set({ relevance }).where(eq(source.id, file.id)),
      ...costStatements(d, materialId, calls),
    ]);
    return { ...file, relevance };
  };
  const judged: typeof files = [];
  for (let i = 0; i < files.length; i += AT_ONCE)
    judged.push(...(await Promise.all(files.slice(i, i + AT_ONCE).map(judge))));

  const reason = skippedFileReason(language);
  return {
    type: "JUDGED",
    fit: judged.filter((f) => f.relevance === "fits").length,
    skippedFiles: judged
      .filter((f) => f.relevance === "skipped")
      .map((f) => ({ sourceId: f.id, fileName: f.fileName, reason })),
  };
}

/** No file fits: the marks of the skipped files go, so all files are analysed. */
export async function clearSkipMarks(env: Env, materialId: string): Promise<void> {
  await drizzle(env.DB)
    .update(source)
    .set({ relevance: null })
    .where(and(eq(source.materialId, materialId), eq(source.relevance, "skipped")));
}
