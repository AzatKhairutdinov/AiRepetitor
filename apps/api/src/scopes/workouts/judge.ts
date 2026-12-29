// The judgement of a written or said answer by the model. Code checks each answer first
// (workouts.ts); the model is asked only about a text that code refuses, because a right answer can be
// worded in another way. A reply of «Ответьте собеседнику» has no right wording, so the model judges
// each one, by its meaning only. A translation of «Переведите вслух» is judged by its meaning too.
// The same call writes a right reply or translation that has a slip in its right form, with a short
// reason; code checks both (correction.ts). The session pays for each call within its cost limit.
import { z } from "zod";
import type { LanguageCode } from "../../../../../libs/contract/src/server/api.schemas.ts";
import type { Env } from "../../shared/env.ts";
import { tutorModel } from "../../shared/models/roles.ts";
import { TRAINER_WRONG_MEANING } from "../../shared/reasons.ts";
import { type Structured, structured } from "../../shared/structured.ts";
import { SessionLimitReached, ask, fill } from "../digest/index.ts";
import { sessionPays, sessionPaysRecording } from "../economy/index.ts";
import { currentEdition, loadPlaybook, withVariants } from "../playbook/index.ts";
import { languageName } from "../profiles/index.ts";
import { hearingCall } from "./hear.ts";
import { changedWords } from "./parts.ts";
import type { BuiltTask } from "./tasks.ts";

/** Room for one judgement, the reasoning of the model included. */
const JUDGE_MAX_TOKENS = 2_000;
/** The Learner waits for the judgement, so one attempt gets little time. */
const JUDGE_TIMEOUT_MS = 20 * 1000;
/** More characters than a task with its right answers and the longest answer of a Learner take. */
const REQUEST_ROOM = 3_000;
/**
 * More characters than the check of what was said takes: a sentence, a phrase and 30 seconds of
 * speech. The voice money of a session is counted for a request of this size.
 */
const SPOKEN_REQUEST_ROOM = 1_000;

const judged = structured("AnswerJudgement", z.object({ right: z.boolean() }));

/** A field that comes wrong is left out: it never takes the judgement with it. */
const extra = z.string().optional().catch(undefined);
/** A right answer with a slip: the sentence in its right form and, at best, a reason in Russian. */
const slip = { corrected: extra, reason: extra };

export const replyShape = structured("ReplyJudgement", z.object({ right: z.boolean(), ...slip }));
/** A wrong translation comes with one line in Russian: what was wrong. */
const translated = structured(
  "TranslationJudgement",
  z.object({ right: z.boolean(), mistake: z.string().optional(), ...slip }),
);

/** How the model of a judgement is called. */
export const judgeOptions = (shape: Structured<unknown>) => ({
  json: shape.responseFormat(),
  maxTokens: JUDGE_MAX_TOKENS,
  temperature: 0,
  timeoutMs: JUDGE_TIMEOUT_MS,
});

/** The instructions of each kind of judgement. */
const INSTRUCTIONS = {
  judgeAnswer: "content/tutor/answer.md",
  judgeReply: "content/tutor/reply.md",
  judgeTranslation: "content/tutor/translate.md",
} as const;

type Judging = keyof typeof INSTRUCTIONS;

async function instructions(env: Env, step: Judging, language: string): Promise<string> {
  const p = await loadPlaybook(env, await currentEdition(env));
  return fill(withVariants(p, INSTRUCTIONS[step]), languageName(language as LanguageCode));
}

/** The judgement of one answer before it is made, for a request of this many characters more. */
async function judgement(env: Env, step: Judging, language: string, room: number) {
  const system = await instructions(env, step, language);
  return {
    step,
    model: tutorModel(env).model,
    inputTokens: system.length + room,
    maxTokens: JUDGE_MAX_TOKENS,
  };
}

/** Whether the limit of the session still pays for the judgement of one answer. */
export async function sessionCanJudge(
  env: Env,
  workoutId: string,
  language: string,
  step: Judging = "judgeAnswer",
) {
  return sessionPays(env, workoutId, await judgement(env, step, language, REQUEST_ROOM));
}

/** Whether the limit of the session still pays for one recording and the judgement of what it says. */
export async function sessionCanHear(
  env: Env,
  workoutId: string,
  language: string,
  step: "judgeReply" | "judgeTranslation",
) {
  const check = await judgement(env, step, language, SPOKEN_REQUEST_ROOM);
  return sessionPaysRecording(env, workoutId, hearingCall(env), check);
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
      judgeOptions(shape),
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

/** Whether the model calls a written answer right. At "atLimit" the check of code stands. */
export async function judgeAnswer(
  env: Env,
  workoutId: string,
  language: string,
  task: BuiltTask,
  text: string,
): Promise<"right" | "wrong" | "atLimit" | "noReply"> {
  const user = request(task, text, language);
  const said = await askJudge(env, "judgeAnswer", workoutId, language, user, judged);
  if (typeof said === "string") return said;
  return said.right ? "right" : "wrong";
}

/** The right form of a right answer and its reason, as the model wrote them: not checked yet. */
export interface Slip {
  corrected?: string;
  reason?: string;
}

/** The question of «Ответьте собеседнику», its sample and the reply of the Learner, for the model. */
export const replyRequest = (
  { question, sample }: { question: string; sample: string },
  { text, spoken }: { text: string; spoken: boolean },
) =>
  [
    `Вопрос: ${question}`,
    `Образец ответа: ${sample}`,
    spoken ? "Ответ сказан вслух." : "Ответ написан.",
    // Quoted, as in `request`.
    `Ответ Ученика: ${JSON.stringify(text)}`,
  ].join("\n");

/**
 * Whether a reply fits its question, and its right form when it has a slip. Nothing but the model
 * can tell. `spoken` says that the text is what the app heard.
 */
export const judgeReply = (
  env: Env,
  workoutId: string,
  language: string,
  { task, reply }: BuiltTask,
  said: { text: string; spoken: boolean },
) =>
  askJudge(
    env,
    "judgeReply",
    workoutId,
    language,
    replyRequest(
      { question: task.kind === "reply" ? task.question : "", sample: reply!.sample },
      said,
    ),
    replyShape,
  );

/**
 * Whether the heard text says the Russian in the learned language: what was wrong when it does not,
 * and its right form when it does with a slip. `phrase` is the one of the lesson. Nothing when the
 * model cannot judge.
 */
export async function judgeTranslation(
  env: Env,
  workoutId: string,
  language: string,
  { russian, phrase }: { russian: string; phrase: string },
  heard: string,
): Promise<(Slip & { right: boolean; mistake?: string }) | undefined> {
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
  if (said.right) return { right: true, corrected: said.corrected, reason: said.reason };
  return { right: false, mistake: said.mistake?.trim() || TRAINER_WRONG_MEANING };
}
