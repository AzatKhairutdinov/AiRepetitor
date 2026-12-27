// The model of the lesson writes «Домашка»: its three parts at once, from the rules and the words of
// the lesson only (content/tutor/homework.md). Code checks the shape of each part, and the model
// fixes once the parts that fail. One try costs at most $0.06 (ADR 0061).
import { z } from "zod";
import type { LanguageCode } from "../../../../../libs/contract/src/server/api.schemas.ts";
import type { Env } from "../../shared/env.ts";
import { type ChatMessage, ModelUnavailable, chat } from "../../shared/models/chat.ts";
import { lessonModel } from "../../shared/models/roles.ts";
import { HOMEWORK_BROKEN, HOMEWORK_NO_ANSWER } from "../../shared/reasons.ts";
import { type Structured, structured } from "../../shared/structured.ts";
import { fill, ruleTable, tableLines } from "../digest/index.ts";
import { costMicroUsd, recordCall, tokensWithin } from "../economy/index.ts";
import { currentEdition, loadPlaybook, withVariants } from "../playbook/index.ts";
import { languageName } from "../profiles/index.ts";
import type { TextbookRule } from "../textbook/index.ts";

/** The most one try costs (request 4c9ccfc0). */
const TRY_LIMIT_MICRO_USD = 60_000;
/** Room for one answer, the reasoning of the model included. */
const MAX_TOKENS = 8_000;
/** Fewer tokens than this hold no fix. */
const MIN_FIX_TOKENS = 1_000;
/** Both calls end before the claim of the try is old (homework.ts). */
const WRITE_TIMEOUT_MS = 110 * 1000;
const FIX_TIMEOUT_MS = 50 * 1000;

/** How much of the lesson the request holds, so that its cost has a limit. */
const RULE_CHARACTERS = 9_000;
export const LESSON_WORDS = 60;
export const EARLIER_WORDS = 80;

/** What the homework is made from: nothing private of the Learner. */
export interface LessonInput {
  language: LanguageCode;
  rules: readonly TextbookRule[];
  words: readonly { id: string; text: string; translation: string }[];
  /** Words of earlier lessons. */
  earlier: readonly string[];
}

/** One gap with its right answers, the best first, and what it checks. */
export interface Gap {
  hint: string;
  answers: string[];
  wordId?: string;
  ruleId?: string;
  reason: string;
}

/** The three parts with their right answers, as `homework.content` keeps them. */
export interface HomeworkContent {
  read: {
    title: string;
    text: string;
    choices: { question: string; options: string[]; answer: number }[];
    questions: { question: string; sample: string }[];
  };
  /** `pieces` is the text around the gaps: one more than gaps. */
  gaps: { title: string; pieces: string[]; gaps: Gap[] };
  write: { topic: string; points: string[] };
}

const reading = z.object({
  title: z.string(),
  text: z.string(),
  choices: z.array(
    z.object({ question: z.string(), options: z.array(z.string()), answer: z.number() }),
  ),
  open: z.array(z.object({ question: z.string(), sample: z.string() })),
});
const gapText = z.object({
  title: z.string(),
  text: z.string(),
  gaps: z.array(
    z.object({
      hint: z.string(),
      answers: z.array(z.string()),
      word: z.number().optional(),
      rule: z.number().optional(),
      reason: z.string(),
    }),
  ),
});
const writing = z.object({ topic: z.string(), points: z.array(z.string()) });

const written = structured("Homework", z.object({ reading, gaps: gapText, writing }));
const fixed = structured(
  "HomeworkFix",
  z.object({
    reading: reading.optional(),
    gaps: gapText.optional(),
    writing: writing.optional(),
  }),
);
/** What the model wrote: each part can be absent after a broken answer or a fix. */
interface Draft {
  reading?: z.infer<typeof reading>;
  gaps?: z.infer<typeof gapText>;
  writing?: z.infer<typeof writing>;
}

const PARTS = ["reading", "gaps", "writing"] as const;
type Part = (typeof PARTS)[number];

const filled = (...texts: string[]) => texts.every((t) => t.trim() !== "");
const isNumberOf = (n: number | undefined, length: number) =>
  n !== undefined && Number.isInteger(n) && n >= 1 && n <= length;

function readingFaults(r: z.infer<typeof reading>, language: string): string[] {
  const faults: string[] = [];
  const words = [...new Intl.Segmenter(language, { granularity: "word" }).segment(r.text)].filter(
    (s) => s.isWordLike,
  ).length;
  if (words < 130 || words > 180)
    faults.push(`В тексте «Прочитать» ${words} слов, а нужно от 130 до 180.`);
  if (r.choices.length !== 4) faults.push("Вопросов с выбором должно быть ровно 4.");
  if (
    r.choices.some(
      (c) =>
        !filled(c.question, ...c.options) ||
        new Set(c.options.map((o) => o.trim())).size !== 3 ||
        c.options.length !== 3 ||
        !isNumberOf(c.answer + 1, 3),
    )
  )
    faults.push("У вопроса с выбором должно быть 3 разных ответа, а `answer` — 0, 1 или 2.");
  if (r.open.length !== 2 || r.open.some((q) => !filled(q.question, q.sample)))
    faults.push("Вопросов для ответа своими словами должно быть ровно 2, каждый с образцом.");
  if (!filled(r.title)) faults.push("У «Прочитать» нет названия.");
  return faults;
}

/** The text around the gaps, when the marks of the gaps stand in order from 1. */
function pieces(text: string): string[] | undefined {
  const parts = text.split(/\{(\d+)\}/);
  const marks = parts.filter((_, i) => i % 2 === 1);
  if (marks.some((mark, i) => mark !== String(i + 1))) return undefined;
  return parts.filter((_, i) => i % 2 === 0);
}

function gapFaults(g: z.infer<typeof gapText>, words: number, rules: number): string[] {
  const faults: string[] = [];
  const around = pieces(g.text);
  if (!around) faults.push("Пропуски в тексте должны идти по порядку: {1}, {2} и дальше.");
  if (g.gaps.length < 12 || g.gaps.length > 15) faults.push("Пропусков должно быть от 12 до 15.");
  if (around && around.length !== g.gaps.length + 1)
    faults.push("Число пропусков в тексте и число записей в `gaps` не совпадает.");
  g.gaps.forEach((gap, i) => {
    const fault = (what: string) => faults.push(`Пропуск ${i + 1}: ${what}`);
    if (!filled(gap.hint) || gap.answers.length === 0 || !filled(...gap.answers))
      fault("нужны подсказка и верный ответ.");
    const targets = [gap.word, gap.rule].filter((n) => n !== undefined).length;
    if (targets !== 1 || !(isNumberOf(gap.word, words) || isNumberOf(gap.rule, rules)))
      fault("заполните `word` или `rule` номером из списка урока, только одно из двух.");
    if (!/\p{Script=Cyrillic}/u.test(gap.reason) || gap.reason.length > 120)
      fault("причина — одно короткое предложение по-русски.");
  });
  if (!filled(g.title)) faults.push("У «Заполнить» нет названия.");
  return faults;
}

function writingFaults(w: z.infer<typeof writing>): string[] {
  return filled(w.topic, ...w.points) && w.points.length >= 3 && w.points.length <= 4
    ? []
    : ["У «Написать» должны быть тема и 3 или 4 пункта."];
}

/** What is wrong with each part of a draft; a part without faults is absent. */
function faultsOf(draft: Draft, input: LessonInput, rules: number) {
  const words = Math.min(input.words.length, LESSON_WORDS);
  const faults: Partial<Record<Part, string[]>> = {
    reading: draft.reading ? readingFaults(draft.reading, input.language) : ["Нет «Прочитать»."],
    gaps: draft.gaps ? gapFaults(draft.gaps, words, rules) : ["Нет «Заполнить»."],
    writing: draft.writing ? writingFaults(draft.writing) : ["Нет «Написать»."],
  };
  for (const part of PARTS) if (faults[part]!.length === 0) delete faults[part];
  return faults;
}

/** The rules of the request: as many as have room in it. Their titles, texts and tables only. */
function ruleTexts(rules: readonly TextbookRule[]): string[] {
  const texts: string[] = [];
  let room = RULE_CHARACTERS;
  for (const rule of rules) {
    const table = ruleTable(rule);
    const text = [
      `Правило ${texts.length + 1}. ${rule.title} (тема «${rule.topic}»)`,
      ...rule.rule.map((line) => `- ${line}`),
      ...(table ? tableLines(table) : []),
    ].join("\n");
    if (texts.length > 0 && text.length > room) break;
    texts.push(text.slice(0, RULE_CHARACTERS));
    room -= text.length;
  }
  return texts;
}

const wordList = (words: LessonInput["words"]) =>
  words.slice(0, LESSON_WORDS).map((w, i) => `${i + 1}. ${w.text} — ${w.translation}`);

const block = (title: string, lines: readonly string[]) =>
  lines.length > 0 ? `# ${title}\n\n${lines.join("\n")}` : `# ${title}\n\nНет.`;

/** More tokens than a request of these characters takes, in Russian too. */
const tokensOf = (...texts: string[]) => Math.ceil(texts.join("").length / 2);

/** The draft with its right answers, or nothing while a part has faults. */
function contentOf(draft: Draft, input: LessonInput, rules: number): HomeworkContent | undefined {
  if (Object.keys(faultsOf(draft, input, rules)).length > 0) return undefined;
  const { reading: read, gaps, writing: write } = draft as Required<Draft>;
  return {
    read: { title: read.title, text: read.text, choices: read.choices, questions: read.open },
    gaps: {
      title: gaps.title,
      pieces: pieces(gaps.text)!,
      gaps: gaps.gaps.map((gap) => ({
        hint: gap.hint,
        answers: gap.answers,
        ...(gap.word
          ? { wordId: input.words[gap.word - 1]!.id }
          : { ruleId: input.rules[gap.rule! - 1]!.id }),
        reason: gap.reason,
      })),
    },
    write,
  };
}

export type Written =
  | { content: HomeworkContent }
  /** `paid` says that the provider did the work, so the try counts. */
  | { reason: string; paid: boolean };

/** One try to write the homework of a lesson: one call, and one more to fix what fails. */
export async function writeHomework(
  env: Env,
  materialId: string,
  input: LessonInput,
): Promise<Written> {
  const playbook = await loadPlaybook(env, await currentEdition(env));
  const system = fill(
    withVariants(playbook, "content/tutor/homework.md"),
    languageName(input.language),
  );
  const rules = ruleTexts(input.rules);
  const user = [
    block("Правила урока", rules),
    block("Слова урока", wordList(input.words)),
    block(
      "Слова прошлых уроков",
      [input.earlier.slice(0, EARLIER_WORDS).join(", ")].filter(Boolean),
    ),
  ].join("\n\n");
  const model = lessonModel(env);
  let spent = 0;

  /** One paid call; nothing when the provider gave no answer. */
  const call = async (
    messages: ChatMessage[],
    shape: Structured<unknown>,
    room: number,
    timeoutMs: number,
  ): Promise<{ text: string } | { paid: boolean }> => {
    const format = shape.responseFormat();
    const inputTokens = tokensOf(...messages.map((m) => m.content), JSON.stringify(format.schema));
    const maxTokens = tokensWithin(model.model, inputTokens, room, MAX_TOKENS);
    if (maxTokens < MIN_FIX_TOKENS) return { paid: false };
    const record = { step: "writeHomework" as const, model: model.model };
    try {
      const answer = await chat(model, messages, {
        json: format,
        maxTokens,
        reasoningEffort: "low",
        // Nothing is read from the cache later, so nothing is written to it.
        promptCache: "explicit",
        retryRefusalsOnly: true,
        timeoutMs,
      });
      const cost = costMicroUsd(model.model, answer.inputTokens, answer.outputTokens, answer);
      spent += cost;
      await recordCall(env, materialId, {
        ...record,
        inputTokens: answer.inputTokens,
        outputTokens: answer.outputTokens,
        reasoningTokens: answer.reasoningTokens,
        costMicroUsd: cost,
      });
      return { text: answer.text };
    } catch (error) {
      if (!(error instanceof ModelUnavailable)) throw error;
      console.warn("No homework from the model", materialId, error.message);
      if (error.refused) return { paid: false };
      // The provider may bill a call that gave nothing: it is written at the most it can cost.
      const cost = costMicroUsd(model.model, inputTokens, maxTokens);
      await recordCall(env, materialId, { ...record, costMicroUsd: cost });
      return { paid: true };
    }
  };

  const first = await call(
    [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    written,
    TRY_LIMIT_MICRO_USD,
    WRITE_TIMEOUT_MS,
  );
  if ("paid" in first) return { reason: HOMEWORK_NO_ANSWER, paid: first.paid };

  const read = written.read(first.text);
  const draft: Draft = read.ok ? read.value : {};
  const faults = faultsOf(draft, input, rules.length);
  const content = contentOf(draft, input, rules.length);
  if (content) return { content };

  const broken = PARTS.filter((part) => faults[part]);
  console.warn("Homework fails the checks", materialId, faults);
  const fix = await call(
    [
      { role: "system", content: system },
      {
        role: "user",
        content: [
          `Исправьте только эти части домашки: ${broken.join(", ")}. Остальные части равны null.`,
          block(
            "Ошибки",
            broken.flatMap((part) => faults[part]!.map((f) => `- ${f}`)),
          ),
          block("Ваш ответ", [first.text]),
          // Only the gaps name words and rules by their numbers.
          ...(faults.gaps
            ? [
                block("Слова урока", wordList(input.words)),
                block(
                  "Правила урока",
                  input.rules.slice(0, rules.length).map((r, i) => `${i + 1}. ${r.title}`),
                ),
              ]
            : []),
        ].join("\n\n"),
      },
    ],
    fixed,
    TRY_LIMIT_MICRO_USD - spent,
    FIX_TIMEOUT_MS,
  );
  if ("paid" in fix) return { reason: HOMEWORK_BROKEN, paid: true };

  const again = fixed.read(fix.text);
  if (again.ok)
    for (const part of broken) Object.assign(draft, { [part]: again.value[part] ?? draft[part] });
  const mended = contentOf(draft, input, rules.length);
  return mended ? { content: mended } : { reason: HOMEWORK_BROKEN, paid: true };
}
