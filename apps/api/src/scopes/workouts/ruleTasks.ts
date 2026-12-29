// The rule tasks of a session: «Впиши форму», «Разложи по группам», «Найди ошибку» and «Измени
// предложение». A model writes them (rules.ts). Here are the code checks of a written task and the
// task the Learner gets from a stored one. No database and no model here.
import { cyrillicToLatin } from "@airepetitor/formats/serbian";
import type {
  CodeChecks,
  LanguageCode,
  RuleView,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { areOpposites } from "../../shared/opposites.ts";
import { plainRussianViolations } from "../../shared/structured.ts";
import { prepositionsOf, type TextbookRule } from "../textbook/index.ts";
import { type BuiltTask, plain, shuffled, tokens } from "./tasks.ts";

/** What the Learner reads about an answer, in Russian. */
interface Help {
  hint: string;
  explanation: string;
}

/** A rule task as `rule_task.body` keeps it. */
export type RuleTaskBody = Help &
  (
    | {
        kind: "form";
        cue: string;
        /** The needed tense or mood in the learned language; empty when the cue needs none. */
        tense: string;
        answers: string[];
        phrases: string[];
        translation: string;
      }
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

/**
 * The mistake of «Найди ошибку»: the wrong sentence changes one word of the right one or lacks one.
 * `places` are the words of the wrong sentence that a right tap is on: the changed word, or the words
 * before and after the gap. `word` is the right word, `changed` the one in its place. Null when the
 * sentences differ in another way.
 */
function mistake(
  wrong: string,
  right: string,
  language: string,
): { places: number[]; word: string; changed?: string } | null {
  const given = tokens(wrong);
  const good = tokens(right);
  const missing = good.length - given.length;
  if (given.length < SENTENCE_WORDS || (missing !== 0 && missing !== 1)) return null;
  const differs = (i: number, j: number) =>
    plain(given[i]!, language) !== plain(good[j]!, language);
  const found = given.findIndex((_, i) => differs(i, i));
  if (found < 0 && !missing) return null;
  const at = found < 0 ? given.length : found;
  // Past the changed word or the gap, the two sentences have the same words.
  if (given.some((_, i) => i > at - missing && differs(i, i + missing))) return null;
  if (!missing) return { places: [at], word: good[at]!, changed: given[at]! };
  return { places: [at - 1, at].filter((i) => i >= 0 && i < given.length), word: good[at]! };
}

/** A text in lower case without accents, as the lists of prepositions write it. */
const unaccented = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Only a missing preposition is a sure mistake: a sentence without another word is often still right.
 * The hint must not name it. The hint is Russian and names a Serbian word in Latin letters, so its
 * Cyrillic words, such as «на» and «у», are not the Serbian prepositions.
 */
function missingPasses(word: string, hint: string, language: string): boolean {
  const missing = unaccented(language === "sr" ? cyrillicToLatin(word) : word);
  const prepositions = prepositionsOf(language as LanguageCode);
  return (
    prepositions.some((p) => unaccented(p) === missing) &&
    !unaccented(hint)
      .match(/[\p{L}\p{N}]+/gu)
      ?.includes(missing)
  );
}

/**
 * Whether the rule shows the two words side by side as equal choices: each in its own mark of the
 * picture or in its own step of the scale. One in place of the other then changes only the meaning.
 * Forks and tables hold choices of grammar, so they do not count (ADR 0058).
 */
function equalChoices(
  one: string,
  other: string,
  language: string,
  { picture, scale }: Partial<RuleView>,
): boolean {
  return [picture, scale].some((parts) => {
    const forms = (parts ?? []).map((part) => part.form.replaceAll("*", ""));
    // A word that both forms hold does not tell them apart.
    const only = (word: string, without: string) =>
      forms.some((form) => holds(form, word, language) && !holds(form, without, language));
    return only(one, other) && only(other, one);
  });
}

/**
 * The cue of «Впиши форму» as the Learner and the Methodologist see it. The stored `cue` holds no
 * tense, so the phrase check does not count its name as a word of the cue (ADR 0075).
 */
export const shownCue = ({ cue, tense }: Pick<RuleTaskBody & { kind: "form" }, "cue" | "tense">) =>
  tense.trim() === "" ? cue : `${cue} · ${tense.trim()}`;

function formPasses(body: RuleTaskBody & { kind: "form" }, language: string): boolean {
  const { cue, answers, hint } = body;
  const shown = shownCue(body);
  return (
    cue.trim() !== "" &&
    fits(shown, TARGET_LENGTH) &&
    answers.length > 0 &&
    answers.length <= ANSWERS &&
    answers.every(
      (a) =>
        fits(a, TARGET_LENGTH) &&
        plain(a, language) !== "" &&
        !holds(shown, a, language) &&
        !holds(hint, a, language),
    )
  );
}

/**
 * The phrases of «Впиши форму» that a task keeps: each holds a right answer as whole words and adds
 * to it words of the cue after « · », each no more often than there. Their order is the model's.
 */
export function rightPhrases(
  { cue, answers, phrases }: Pick<RuleTaskBody & { kind: "form" }, "cue" | "answers" | "phrases">,
  language: string,
): string[] {
  const split = (text: string) => plain(text, language).split(" ");
  const others = split(cue.split("·").slice(1).join(" "));
  const fromCue = (words: string[]) => {
    const left = [...others];
    return words.every((word) => {
      const at = left.indexOf(word);
      if (at >= 0) left.splice(at, 1);
      return at >= 0;
    });
  };
  const holdsAnswer = (words: string[], answer: string[]) =>
    words.length > answer.length &&
    words.some((_, at) => {
      const end = at + answer.length;
      return (
        words.slice(at, end).join(" ") === answer.join(" ") &&
        fromCue([...words.slice(0, at), ...words.slice(end)])
      );
    });
  return phrases.filter(
    (phrase) =>
      fits(phrase, TARGET_LENGTH) &&
      answers.some((answer) => holdsAnswer(split(phrase), split(answer))),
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

function errorPasses(
  body: RuleTaskBody & { kind: "error" },
  language: string,
  view: RuleView | undefined,
): boolean {
  const { wrong, right, hint } = body;
  if (!fits(wrong, TARGET_LENGTH) || !fits(right, TARGET_LENGTH)) return false;
  const found = mistake(wrong, right, language);
  if (!found) return false;
  const { word, changed } = found;
  if (changed === undefined) return missingPasses(word, hint, language);
  return (
    !holds(hint, word, language) &&
    !areOpposites(changed, word, language as LanguageCode) &&
    !equalChoices(changed, word, language, view ?? {})
  );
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
  { view }: Pick<TextbookRule, "view">,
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
  return errorPasses(body, language, view);
}

/**
 * What a rule task is about: its sentence, by its Russian; «Разложи по группам», its set of words.
 * Two tasks with one key ask about the same thing.
 */
export const sentenceKey = (body: RuleTaskBody, language: string) =>
  body.kind === "sort"
    ? body.groups
        .flatMap((g) => g.words)
        .map((word) => plain(word, language))
        .sort()
        .join()
    : plain(body.translation, "ru");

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
    key: sentenceKey(body, language),
  };
  const built = { wordIds: [], levels: [] };
  if (body.kind === "form")
    return {
      ...built,
      rule,
      task: { kind: "form", number, cue: shownCue(body) },
      shown: [body.answers[0]!],
      right: [body.translation],
      accept: [...body.answers, ...body.phrases],
      withWords: body.phrases[0],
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
  const [wrong, wrongToo] = mistake(body.wrong, body.right, language)!.places;
  return {
    ...built,
    rule: { ...rule, wrong: wrong!, ...(wrongToo !== undefined && { wrongToo }) },
    task: { kind: "error", number, words: tokens(body.wrong) },
    shown: [body.right],
    right: [body.translation],
  };
}
