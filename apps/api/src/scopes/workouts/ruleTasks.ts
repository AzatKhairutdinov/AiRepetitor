// The rule tasks of a session: «Впиши форму», «Разложи по группам», «Найди ошибку» and «Измени
// предложение». A model writes them (rules.ts). Here are the code checks of a written task and the
// task the Learner gets from a stored one. No database and no model here.
import type { CodeChecks } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { plainRussianViolations } from "../../shared/structured.ts";
import { type BuiltTask, plain, shuffled, tokens } from "./tasks.ts";

/** What the Learner reads about an answer, in Russian. */
interface Help {
  hint: string;
  explanation: string;
}

/** A rule task as `rule_task.body` keeps it. */
export type RuleTaskBody = Help &
  (
    | { kind: "form"; cue: string; answers: string[]; translation: string }
    | { kind: "sort"; groups: { name: string; words: string[] }[] }
    | { kind: "error"; wrong: string; right: string; translation: string }
    | { kind: "change"; sentence: string; change: string; answers: string[]; translation: string }
  );

/** A stored task of one rule. */
export interface RuleTask {
  id: string;
  entryId: string;
  body: RuleTaskBody;
}

/** Longer texts than these do not fit the screen of a phone. */
const TARGET_LENGTH = 120;
const RUSSIAN_LENGTH = 300;
const ANSWERS = 5;
const GROUPS = { min: 2, max: 3 };
const GROUP_WORDS = 2;
const SORT_WORDS = 8;
const SENTENCE_WORDS = 3;

const fits = (text: string, limit: number) => text.trim() !== "" && text.length <= limit;

/** The words of `part` stand in `text`, one after another. */
const holds = (text: string, part: string, language: string) =>
  ` ${plain(text, language)} `.includes(` ${plain(part, language)} `);

const distinct = (texts: readonly string[], language: string) =>
  new Set(texts.map((t) => plain(t, language))).size === texts.length;

/** The place of the one wrong word of «Найди ошибку», or null when not exactly one word differs. */
function wrongPlace(wrong: string, right: string, language: string): number | null {
  const given = tokens(wrong);
  const good = tokens(right);
  if (given.length !== good.length || good.length < SENTENCE_WORDS) return null;
  const places = given.flatMap((word, i) =>
    plain(word, language) === plain(good[i]!, language) ? [] : [i],
  );
  return places.length === 1 ? places[0]! : null;
}

function formPasses(body: RuleTaskBody & { kind: "form" }, language: string): boolean {
  const { cue, answers, hint } = body;
  return (
    fits(cue, TARGET_LENGTH) &&
    answers.length > 0 &&
    answers.length <= ANSWERS &&
    answers.every(
      (a) =>
        fits(a, TARGET_LENGTH) &&
        plain(a, language) !== "" &&
        !holds(cue, a, language) &&
        !holds(hint, a, language),
    )
  );
}

function sortPasses({ groups }: RuleTaskBody & { kind: "sort" }, language: string): boolean {
  const names = groups.map((g) => g.name);
  const words = groups.flatMap((g) => g.words);
  return (
    groups.length >= GROUPS.min &&
    groups.length <= GROUPS.max &&
    words.length <= SORT_WORDS &&
    groups.every((g) => g.words.length >= GROUP_WORDS) &&
    [...names, ...words].every((t) => fits(t, TARGET_LENGTH) && plain(t, language) !== "") &&
    distinct(names, language) &&
    distinct(words, language) &&
    words.every((word) => names.every((name) => !holds(word, name, language)))
  );
}

function errorPasses(body: RuleTaskBody & { kind: "error" }, language: string): boolean {
  const { wrong, right, hint } = body;
  if (!fits(wrong, TARGET_LENGTH) || !fits(right, TARGET_LENGTH)) return false;
  const place = wrongPlace(wrong, right, language);
  return place !== null && !holds(hint, tokens(right)[place]!, language);
}

function changePasses(body: RuleTaskBody & { kind: "change" }, language: string): boolean {
  const { sentence, answers, hint } = body;
  return (
    fits(sentence, TARGET_LENGTH) &&
    plain(sentence, language) !== "" &&
    answers.length > 0 &&
    answers.length <= ANSWERS &&
    answers.every(
      (a) =>
        fits(a, TARGET_LENGTH) &&
        plain(a, language) !== "" &&
        plain(a, language) !== plain(sentence, language) &&
        !holds(hint, a, language),
    )
  );
}

/** Whether a task written by the model passes the code checks. One that fails is not shown. */
export function passesCodeChecks(
  body: RuleTaskBody,
  language: string,
  checks: CodeChecks,
): boolean {
  const russian = [
    body.hint,
    body.explanation,
    ...(body.kind === "sort" ? [] : [body.translation]),
    ...(body.kind === "change" ? [body.change] : []),
  ];
  if (!russian.every((text) => fits(text, RUSSIAN_LENGTH))) return false;
  const texts = russian.map((text) => ({ text, target: false }));
  if (plainRussianViolations(texts, checks).length > 0) return false;
  if (body.kind === "form") return formPasses(body, language);
  if (body.kind === "sort") return sortPasses(body, language);
  if (body.kind === "change") return changePasses(body, language);
  return errorPasses(body, language);
}

/** The task of a session from a stored one. */
export function ruleTaskOf(
  { id, entryId, body }: RuleTask,
  topicId: string,
  number: number,
  language: string,
  random: () => number = Math.random,
): BuiltTask {
  const rule = {
    entryId,
    topicId,
    taskId: id,
    hint: body.hint,
    explanation: body.explanation,
  };
  const built = { wordIds: [], levels: [] };
  if (body.kind === "form")
    return {
      ...built,
      rule,
      task: { kind: "form", number, cue: body.cue },
      shown: [body.answers[0]!],
      right: [body.translation],
      accept: body.answers,
    };
  if (body.kind === "change")
    return {
      ...built,
      rule,
      task: { kind: "change", number, sentence: body.sentence, change: body.change },
      shown: [body.answers[0]!],
      right: [body.translation],
      accept: body.answers,
    };
  if (body.kind === "sort") {
    const words = shuffled(
      body.groups.flatMap(({ name, words }) => words.map((word) => ({ word, name }))),
      random,
    );
    return {
      ...built,
      rule,
      task: {
        kind: "sort",
        number,
        groups: body.groups.map((g) => g.name),
        words: words.map((w) => w.word),
      },
      shown: words.map((w) => w.word),
      right: words.map((w) => w.name),
    };
  }
  return {
    ...built,
    rule: { ...rule, wrong: wrongPlace(body.wrong, body.right, language)! },
    task: { kind: "error", number, words: tokens(body.wrong) },
    shown: [body.right],
    right: [body.translation],
  };
}
