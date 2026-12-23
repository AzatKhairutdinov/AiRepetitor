// The judgement of a written answer by the model. Code checks each answer first (workouts.ts); the
// model is asked only about a text that code refuses, because a right answer can be worded in another
// way. The session pays for the call within its cost limit.
import { z } from "zod";
import type { LanguageCode } from "../../../../../libs/contract/src/server/api.schemas.ts";
import type { Env } from "../../shared/env.ts";
import { tutorModel } from "../../shared/models/roles.ts";
import { structured } from "../../shared/structured.ts";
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

async function instructions(env: Env, language: string): Promise<string> {
  const p = await loadPlaybook(env, await currentEdition(env));
  return fill(p.file("content/tutor/answer.md"), languageName(language as LanguageCode));
}

/** Whether the limit of the session still pays for the judgement of one answer. */
export async function sessionCanJudge(env: Env, workoutId: string, language: string) {
  const system = await instructions(env, language);
  return sessionPays(env, workoutId, {
    step: "judgeAnswer",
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
 * Whether the model calls the answer right. "atLimit" when the session cannot pay for the call, so
 * the check of code stands. "noReply" when the model gave no answer that can be read.
 */
export async function judgeAnswer(
  env: Env,
  workoutId: string,
  language: string,
  task: BuiltTask,
  text: string,
): Promise<"right" | "wrong" | "atLimit" | "noReply"> {
  const system = await instructions(env, language);
  try {
    const answer = await ask(
      env,
      tutorModel(env),
      { workoutId, maxTokens: JUDGE_MAX_TOKENS },
      "judgeAnswer",
      [
        { role: "system", content: system },
        { role: "user", content: request(task, text, language) },
      ],
      { json: judged.responseFormat(), temperature: 0, timeoutMs: JUDGE_TIMEOUT_MS },
    );
    const read = judged.read(answer);
    if (!read.ok) throw new Error(`Answer outside the judgement schema: ${read.errors.join("; ")}`);
    return read.value.right ? "right" : "wrong";
  } catch (error) {
    if (error instanceof SessionLimitReached) return "atLimit";
    console.error("No judgement of an answer of the session", workoutId, error);
    return "noReply";
  }
}
