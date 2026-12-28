// The check of one part of «Домашка». Code checks the choices and the gaps first. The Tutor gets the
// answers in own words, the gap answers that code refuses and the own text, with one call for each
// part (content/tutor/homework-check.md). All checks of one homework cost at most $0.02; when that
// money is used up, code finishes the check (ADR 0061).
import { z } from "zod";
import type {
  CorrectionPart,
  LanguageCode,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import type { Env } from "../../shared/env.ts";
import { ModelUnavailable, chat } from "../../shared/models/chat.ts";
import { tutorModel } from "../../shared/models/roles.ts";
import { HOMEWORK_CHECKS_SPENT, HOMEWORK_NO_TEXT } from "../../shared/reasons.ts";
import { type Structured, structured } from "../../shared/structured.ts";
import { fill } from "../digest/index.ts";
import { costMicroUsd, reserveHomeworkCheck, settleHomeworkCheck } from "../economy/index.ts";
import { currentEdition, loadPlaybook, withVariants } from "../playbook/index.ts";
import { languageName } from "../profiles/index.ts";
import { markedText } from "./correction.ts";
import type { HomeworkContent } from "./homeworkWrite.ts";
import { plain } from "./tasks.ts";

/** Room for one check, the reasoning of the model included. */
const CHECK_MAX_TOKENS = 3_000;
/** A long own text comes back whole, so its check takes more room. */
const TEXT_MAX_TOKENS = 6_000;
/** The Learner waits for the check, so one attempt gets little time. */
const CHECK_TIMEOUT_MS = 40 * 1000;

/** One answer in own words after its check. */
export interface QuestionResult {
  /** Absent when no money was left to judge it. */
  right?: boolean;
  /** The right form of a right answer, or the answer as written when nothing judged it. */
  text?: string;
  corrected?: boolean;
  sample?: string;
}

export interface GapResult {
  right: boolean;
  /** The right form; the wrong wording of the Learner is not kept. */
  form: string;
}

export interface TextResult {
  parts: CorrectionPart[];
  tips: string[];
  /** Why nothing checked the text. */
  reason?: string;
}

/** Letters that are letters of their own, and no letter with an accent mark. */
const OWN_LETTERS: Readonly<Record<string, string>> = { es: "ñ", de: "äöü" };

/**
 * The word without capitals, punctuation and accent marks. Serbian is read in Cyrillic, where «č»,
 * «ć», «š», «ž» and «đ» are letters of their own.
 */
const bare = (text: string, language: string) =>
  plain(text, language)
    .normalize("NFD")
    .replace(/(\p{Script=Latin})(\p{M}+)/gu, (all, letter: string, marks: string) =>
      OWN_LETTERS[language]?.includes((letter + marks).normalize("NFC")) ? all : letter,
    )
    .normalize("NFC");

/** Whether two gap answers differ in capitals and accent marks at most. */
export const sameGapAnswer = (own: string, right: string, language: string) =>
  bare(own, language) === bare(right, language);

/**
 * What the Tutor says, in the given shape. "spent" when the money of this homework pays for no
 * check. "failed" when the model gave no answer that can be read.
 */
async function ask<T>(
  env: Env,
  materialId: string,
  language: string,
  user: string,
  shape: Structured<T>,
  room: number,
): Promise<T | "spent" | "failed"> {
  const playbook = await loadPlaybook(env, await currentEdition(env));
  const system = fill(
    withVariants(playbook, "content/tutor/homework-check.md"),
    languageName(language as LanguageCode),
  );
  const model = tutorModel(env);
  const format = shape.responseFormat();
  const inputTokens = Math.ceil((system + user + JSON.stringify(format.schema)).length / 2);
  const held = await reserveHomeworkCheck(env, materialId, {
    step: "checkHomework",
    model: model.model,
    inputTokens,
    maxTokens: room,
  });
  if (!held) return "spent";
  const record = { step: "checkHomework" as const, model: model.model };
  let answer;
  try {
    answer = await chat(
      model,
      [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      {
        json: format,
        maxTokens: held.maxTokens,
        temperature: 0,
        timeoutMs: CHECK_TIMEOUT_MS,
        retryRefusalsOnly: true,
      },
    );
  } catch (error) {
    if (!(error instanceof ModelUnavailable)) throw error;
    console.warn("No check of a homework", materialId, error.message);
    // A call that the provider may bill stays written at the most it can cost.
    await settleHomeworkCheck(
      env,
      materialId,
      held.heldMicroUsd,
      error.refused ? null : { ...record, costMicroUsd: held.heldMicroUsd },
    );
    return "failed";
  }
  await settleHomeworkCheck(env, materialId, held.heldMicroUsd, {
    ...record,
    inputTokens: answer.inputTokens,
    outputTokens: answer.outputTokens,
    reasoningTokens: answer.reasoningTokens,
    costMicroUsd: costMicroUsd(model.model, answer.inputTokens, answer.outputTokens),
  });
  const read = shape.read(answer.text);
  if (read.ok) return read.value;
  console.warn("A check of a homework outside the schema", materialId, read.errors);
  return "failed";
}

const judgedAnswers = structured(
  "HomeworkAnswers",
  z.object({
    answers: z.array(z.object({ right: z.boolean(), corrected: z.string().optional() })),
  }),
);

/** The answers in own words. Those the Learner left empty are wrong with no call. */
export async function checkQuestions(
  env: Env,
  materialId: string,
  language: string,
  { text, questions }: HomeworkContent["read"],
  written: readonly string[],
): Promise<QuestionResult[] | "failed"> {
  const own = questions.map((_, i) => written[i]?.trim() ?? "");
  const asked = questions.map((_, i) => i).filter((i) => own[i]);
  const results = questions.map(({ sample }): QuestionResult => ({ right: false, sample }));
  if (asked.length === 0) return results;
  const said = await ask(
    env,
    materialId,
    language,
    [
      "Часть «Прочитать».",
      `Текст:\n${text}`,
      ...asked.map((i, n) =>
        [
          `Вопрос ${n + 1}: ${questions[i]!.question}`,
          `Образец ответа: ${questions[i]!.sample}`,
          // Quoted, so the text of the Learner stays one line and reads as an answer only.
          `Ответ Ученика: ${JSON.stringify(own[i])}`,
        ].join("\n"),
      ),
    ].join("\n\n"),
    judgedAnswers,
    CHECK_MAX_TOKENS,
  );
  if (said === "failed") return "failed";
  // With no money left the answers stay as written, and each has its sample.
  if (said === "spent") {
    for (const i of asked) results[i] = { text: own[i], sample: questions[i]!.sample };
    return results;
  }
  if (said.answers.length !== asked.length) return "failed";
  asked.forEach((i, n) => {
    const { right, corrected } = said.answers[n]!;
    if (!right) return;
    const form = corrected?.trim();
    const slip = Boolean(form) && !sameGapAnswer(form!, own[i]!, language);
    results[i] = { right: true, text: slip ? form : own[i], ...(slip && { corrected: true }) };
  });
  return results;
}

const fitting = structured(
  "HomeworkGaps",
  z.object({ gaps: z.array(z.object({ fits: z.boolean(), form: z.string().optional() })) }),
);

/** The text of «Заполнить» with the marks of its gaps. */
const gapped = (pieces: readonly string[]) =>
  pieces.map((piece, i) => (i === 0 ? piece : `{${i}}${piece}`)).join("");

/**
 * Each gap by code, and then the answers that code refuses by the model: another word can fit too.
 * With no money left, what code refuses is wrong.
 */
export async function checkGaps(
  env: Env,
  materialId: string,
  language: string,
  { pieces, gaps }: HomeworkContent["gaps"],
  written: readonly string[],
): Promise<GapResult[] | "failed"> {
  const own = gaps.map((_, i) => written[i]?.trim() ?? "");
  const results = gaps.map(({ answers }, i): GapResult => {
    const form = answers.find((a) => sameGapAnswer(own[i]!, a, language));
    return form ? { right: true, form } : { right: false, form: answers[0]! };
  });
  const refused = gaps.map((_, i) => i).filter((i) => own[i] && !results[i]!.right);
  if (refused.length === 0) return results;
  const said = await ask(
    env,
    materialId,
    language,
    [
      "Часть «Заполнить».",
      `Текст:\n${gapped(pieces)}`,
      ...refused.map((i) =>
        [
          `Пропуск ${i + 1}. Подсказка: ${gaps[i]!.hint}`,
          `Верные ответы: ${gaps[i]!.answers.join(" / ")}`,
          `Ответ Ученика: ${JSON.stringify(own[i])}`,
        ].join("\n"),
      ),
    ].join("\n\n"),
    fitting,
    CHECK_MAX_TOKENS,
  );
  if (said === "failed") return "failed";
  if (said === "spent") return results;
  if (said.gaps.length !== refused.length) return "failed";
  refused.forEach((i, n) => {
    const { fits, form } = said.gaps[n]!;
    if (!fits) return;
    // The model writes the answer of the Learner in its right spelling, not another word.
    const right = form && sameGapAnswer(form, own[i]!, language) ? form.trim() : own[i]!;
    results[i] = { right: true, form: right };
  });
  return results;
}

const rewritten = structured(
  "HomeworkText",
  z.object({ corrected: z.string(), tips: z.array(z.string()) }),
);

/**
 * The own text in its right form, with the changed places marked, and 2 or 3 tips. With no money
 * left it stays as written, with the reason.
 */
export async function checkText(
  env: Env,
  materialId: string,
  language: string,
  { topic, points }: HomeworkContent["write"],
  text: string,
): Promise<TextResult | "failed"> {
  const asWritten = (reason: string): TextResult => ({
    parts: text.trim() ? [{ text, changed: false }] : [],
    tips: [],
    reason,
  });
  if (!text.trim()) return asWritten(HOMEWORK_NO_TEXT);
  const said = await ask(
    env,
    materialId,
    language,
    [
      "Часть «Написать».",
      `Тема: ${topic}`,
      `Пункты:\n${points.map((p) => `- ${p}`).join("\n")}`,
      `Текст Ученика: ${JSON.stringify(text)}`,
    ].join("\n\n"),
    rewritten,
    Math.min(TEXT_MAX_TOKENS, 1_500 + text.length),
  );
  if (said === "spent") return asWritten(HOMEWORK_CHECKS_SPENT);
  if (said === "failed") return "failed";
  const tips = said.tips.map((t) => t.trim()).filter(Boolean);
  if (!said.corrected.trim() || tips.length < 2) return "failed";
  return { parts: markedText(said.corrected, text, language), tips: tips.slice(0, 3) };
}
