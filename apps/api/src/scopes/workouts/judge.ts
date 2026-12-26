// The judgement of a written or said answer by the model. Code checks each answer first
// (workouts.ts); the model is asked only about a text that code refuses, because a right answer can be
// worded in another way. A reply of «Ответьте собеседнику» has no right wording, so the model judges
// each one, by its meaning only. A translation of «Переведите вслух» is judged by its meaning too.
// The session pays for each call within its cost limit.
import { z } from "zod";
import type { LanguageCode } from "../../../../../libs/contract/src/server/api.schemas.ts";
import type { Env } from "../../shared/env.ts";
import { tutorModel } from "../../shared/models/roles.ts";
import { TRAINER_WRONG_MEANING } from "../../shared/reasons.ts";
import { type Structured, structured } from "../../shared/structured.ts";
import { SessionLimitReached, ask, fill } from "../digest/index.ts";
import { sessionPays } from "../economy/index.ts";
import { currentEdition, loadPlaybook } from "../playbook/index.ts";
import { languageName } from "../profiles/index.ts";
import { changedWords } from "./parts.ts";
import type { BuiltTask } from "./tasks.ts";

/** Room for one judgement, the reasoning of the model included. */
const JUDGE_MAX_TOKENS = 2_000;
/** The Learner waits for the judgement, so one attempt gets little time. */
const JUDGE_TIMEOUT_MS = 20 * 1000;
/** More characters than a task with its right answers and the longest answer of a Learner take. */
const REQUEST_ROOM = 3_000;

const judged = structured("AnswerJudgement", z.object({ right: z.boolean() }));
/** A wrong translation comes with one line in Russian: what was wrong. */
const translated = structured(
  "TranslationJudgement",
  z.object({ right: z.boolean(), mistake: z.string().optional() }),
);

/** The instructions of each kind of judgement. */
const INSTRUCTIONS = {
  judgeAnswer: "content/tutor/answer.md",
  judgeReply: "content/tutor/reply.md",
  judgeTranslation: "content/tutor/translate.md",
} as const;

type Judging = keyof typeof INSTRUCTIONS;

async function instructions(env: Env, step: Judging, language: string): Promise<string> {
  const p = await loadPlaybook(env, await currentEdition(env));
  return fill(p.file(INSTRUCTIONS[step]), languageName(language as LanguageCode));
}

/** Whether the limit of the session still pays for the judgement of one answer. */
export async function sessionCanJudge(
  env: Env,
  workoutId: string,
  language: string,
  step: Judging = "judgeAnswer",
) {
  const system = await instructions(env, step, language);
  return sessionPays(env, workoutId, {
    step,
    model: tutorModel(env).model,
    inputTokens: system.length + REQUEST_ROOM,
    maxTokens: JUDGE_MAX_TOKENS,
  });
}

/** The words that must change in «Измени предложение», those of each right answer. */
function mustChange(sentence: string, accept: readonly string[], language: string): string[] {
  const each = accept.map((a) => changedWords(sentence, a, language).join(" ")).filter(Boolean);
  return each.length > 0 ? [`Должны измениться слова: ${[...new Set(each)].join(" / ")}`] : [];
}

/** The task, its right answers and the answer of the Learner, for the model. */
function request({ task, shown, accept = [] }: BuiltTask, text: string, language: string): string {
  return [
    ...(task.kind === "change"
      ? [
          "Задание «Измени предложение».",
          `Предложение: ${task.sentence}`,
          `Что изменить: ${task.change}`,
          `Верные ответы: ${accept.join(" / ")}`,
          ...mustChange(task.sentence, accept, language),
        ]
      : [
          "Задание «Напиши слово».",
          `Слово по-русски: ${task.kind === "write" ? task.translation : ""}`,
          `Верные ответы: ${[...new Set([...shown, ...accept])].join(" / ")}`,
        ]),
    // Quoted, so the text of the Learner stays one line and reads as an answer only.
    `Ответ Ученика: ${JSON.stringify(text)}`,
  ].join("\n");
}

/**
 * What the model says about one answer, in the given shape. "atLimit" when the session cannot pay for
 * the call. "noReply" when the model gave no answer that can be read.
 */
async function askJudge<T>(
  env: Env,
  step: Judging,
  workoutId: string,
  language: string,
  user: string,
  shape: Structured<T>,
): Promise<T | "atLimit" | "noReply"> {
  const system = await instructions(env, step, language);
  try {
    const answer = await ask(
      env,
      tutorModel(env),
      { workoutId, maxTokens: JUDGE_MAX_TOKENS },
      step,
      [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      { json: shape.responseFormat(), temperature: 0, timeoutMs: JUDGE_TIMEOUT_MS },
    );
    const read = shape.read(answer);
    if (!read.ok) throw new Error(`Answer outside the judgement schema: ${read.errors.join("; ")}`);
    return read.value;
  } catch (error) {
    if (error instanceof SessionLimitReached) return "atLimit";
    console.error("No judgement of an answer of the session", workoutId, error);
    return "noReply";
  }
}

type Judgement = "right" | "wrong" | "atLimit" | "noReply";

/** The same for a judgement that says right or wrong only. */
async function judge(
  env: Env,
  step: Judging,
  workoutId: string,
  language: string,
  user: string,
): Promise<Judgement> {
  const said = await askJudge(env, step, workoutId, language, user, judged);
  if (typeof said === "string") return said;
  return said.right ? "right" : "wrong";
}

/** Whether the model calls a written answer right. At "atLimit" the check of code stands. */
export const judgeAnswer = (
  env: Env,
  workoutId: string,
  language: string,
  task: BuiltTask,
  text: string,
) => judge(env, "judgeAnswer", workoutId, language, request(task, text, language));

/** Whether a reply fits its question: "right" when it does. Nothing but the model can tell. */
export const judgeReply = (
  env: Env,
  workoutId: string,
  language: string,
  { task, reply }: BuiltTask,
  text: string,
) =>
  judge(
    env,
    "judgeReply",
    workoutId,
    language,
    [
      `Вопрос: ${task.kind === "reply" ? task.question : ""}`,
      `Образец ответа: ${reply!.sample}`,
      // Quoted, as in `request`.
      `Ответ Ученика: ${JSON.stringify(text)}`,
    ].join("\n"),
  );

/**
 * Whether the heard text says the Russian in the learned language, and what was wrong when it does
 * not. `phrase` is the one of the lesson. Nothing when the model cannot judge.
 */
export async function judgeTranslation(
  env: Env,
  workoutId: string,
  language: string,
  { russian, phrase }: { russian: string; phrase: string },
  heard: string,
): Promise<{ right: boolean; mistake?: string } | undefined> {
  const said = await askJudge(
    env,
    "judgeTranslation",
    workoutId,
    language,
    [
      `Русская фраза: ${russian}`,
      `Фраза из урока: ${phrase}`,
      // Quoted, as in `request`.
      `Ответ Ученика: ${JSON.stringify(heard)}`,
    ].join("\n"),
    translated,
  );
  if (typeof said === "string") return undefined;
  if (said.right) return { right: true };
  return { right: false, mistake: said.mistake?.trim() || TRAINER_WRONG_MEANING };
}
