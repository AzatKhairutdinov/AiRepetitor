// The check of the files after the reading: the model of the lesson says for each file whether it is
// about the language of the Profile. Only «doesNotFit» skips a file; in every doubt the file is
// analysed. With no answer of the model no file is marked, and Processing stops.
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { MaterialProcessingEvent } from "@airepetitor/flows";
import { z } from "zod";
import type { LanguageCode } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { material, profile, source, sourceText } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import {
  type ChatMessage,
  type ChatOptions,
  ModelUnavailable,
  chat,
} from "../../shared/models/chat.ts";
import { lessonModel } from "../../shared/models/roles.ts";
import { skippedFileReason } from "../../shared/reasons.ts";
import { objectStoreFor } from "../../shared/storage.ts";
import { structured } from "../../shared/structured.ts";
import {
  type ModelCallRecord,
  costMicroUsd,
  costStatements,
  recordCall,
} from "../economy/index.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import { languageName } from "../profiles/index.ts";
import { fill } from "./context.ts";

const INSTRUCTION = "content/tutor/relevance.md";
/** A text up to this length is judged whole. */
const WHOLE_UP_TO = 6_000;
/** The length of the start, the middle and the end that a longer text is judged on first. */
const PART = 2_000;
/** Texts read from storage at once: a Worker has few outgoing connections. */
const AT_ONCE = 4;

export type Verdict = "fits" | "doesNotFit" | "unsure";

const answerShape = structured(
  "FileRelevance",
  z.object({
    files: z.array(
      z.object({ number: z.number().int(), verdict: z.enum(["fits", "doesNotFit", "unsure"]) }),
    ),
  }),
);

export const judgeOptions = (): ChatOptions => ({
  json: answerShape.responseFormat(),
  reasoningEffort: "low",
  promptCache: "explicit",
  // Room for one verdict per file and the reasoning of the model.
  maxTokens: 16_000,
  timeoutMs: 2 * 60_000,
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
 * The verdicts on the texts of the files, in their order, from one request. A long text is judged
 * on three parts first. The long texts that the parts reject are read whole, in one more request,
 * before they are called «doesNotFit». A file with no verdict that can be read is «unsure». Throws
 * when the model gives no answer.
 */
export async function judgeTexts(
  call: (messages: ChatMessage[]) => Promise<string>,
  instruction: string,
  language: string,
  texts: string[],
): Promise<Verdict[]> {
  const verdictsOn = async (files: string[]): Promise<Verdict[]> => {
    const read = answerShape.read(
      await call([
        { role: "system", content: fill(instruction, language) },
        { role: "user", content: files.map((f, i) => `## Файл ${i + 1}\n\n${f}`).join("\n\n") },
      ]),
    );
    if (!read.ok)
      console.warn("The check of the files got an answer outside the schema", read.errors);
    const byNumber = new Map(read.ok ? read.value.files.map((f) => [f.number, f.verdict]) : []);
    return files.map((_, i) => byNumber.get(i + 1) ?? "unsure");
  };
  const whole = (text: string) => quoted("Текст файла", text);
  const long = (text: string) => text.length > WHOLE_UP_TO;

  const verdicts = await verdictsOn(texts.map((t) => (long(t) ? threeParts(t) : whole(t))));
  const again = texts.flatMap((t, i) => (long(t) && verdicts[i] === "doesNotFit" ? [i] : []));
  if (again.length > 0) {
    const second = await verdictsOn(again.map((i) => whole(texts[i]!)));
    again.forEach((file, i) => (verdicts[file] = second[i]!));
  }
  return verdicts;
}

/**
 * Judges every file of the Material that has a text and no mark yet, all in one request, and stores
 * the marks with the cost of the calls in one D1 call. A file that cannot be judged is analysed.
 * With no answer of the model it stores the cost only and returns `MODEL_FAILED`, so «Повторить»
 * checks the same files and does not read them again. Else returns the machine's event: how many
 * files fit, and which are skipped.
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
  const model = lessonModel(env);

  const unjudged = files.filter((f) => !f.relevance);
  const read = async (file: (typeof files)[number]) => {
    const text = await store.readText(file.textKey);
    if (text === null) throw new Error(`The text of ${file.fileName} is not in storage`);
    return text;
  };
  const texts: string[] = [];
  for (let i = 0; i < unjudged.length; i += AT_ONCE)
    texts.push(...(await Promise.all(unjudged.slice(i, i + AT_ONCE).map(read))));

  const calls: ModelCallRecord[] = [];
  const call = async (messages: ChatMessage[]) => {
    const result = await chat(model, messages, judgeOptions());
    calls.push({
      step: "relevance",
      model: model.model,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      reasoningTokens: result.reasoningTokens,
      costMicroUsd: costMicroUsd(model.model, result.inputTokens, result.outputTokens, result),
    });
    return result.text;
  };
  let verdicts: Verdict[] = [];
  try {
    if (instruction && texts.length > 0)
      verdicts = await judgeTexts(call, instruction, language, texts);
  } catch (error) {
    if (!(error instanceof ModelUnavailable)) throw error;
    console.warn("The model gave no answer to the check of the files", materialId, error);
    // The first request may be answered and paid, and the second not.
    for (const answered of calls) await recordCall(env, materialId, answered);
    return { type: "MODEL_FAILED" };
  }

  const marks = new Map(
    unjudged.map((f, i) => [
      f.id,
      verdicts[i] === "doesNotFit" ? ("skipped" as const) : ("fits" as const),
    ]),
  );
  const [first, ...rest] = [
    ...[...marks].map(([id, relevance]) =>
      d.update(source).set({ relevance }).where(eq(source.id, id)),
    ),
    ...costStatements(d, materialId, calls),
  ];
  // The marks and the cost of the calls are one D1 call.
  if (first) await d.batch([first, ...rest]);
  const judged = files.map((f) => ({ ...f, relevance: f.relevance ?? marks.get(f.id) }));

  const reason = skippedFileReason(language);
  return {
    type: "JUDGED",
    fit: judged.filter((f) => f.relevance === "fits").length,
    skippedFiles: judged
      .filter((f) => f.relevance === "skipped")
      .map((f) => ({ sourceId: f.id, fileName: f.fileName, reason })),
  };
}
