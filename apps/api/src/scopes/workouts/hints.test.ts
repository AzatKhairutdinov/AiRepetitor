import { describe, expect, it } from "vitest";
import type {
  AnswerRequest,
  WorkoutTask,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { explanation, hint } from "./hints.ts";
import type { BuiltTask, Word } from "./tasks.ts";

const WORDS: Word[] = [
  {
    id: "1",
    word: "la manta",
    bare: "manta",
    translation: "одеяло",
    level: "recognise",
    article: "la",
    topic: "Дом",
    example: "La manta es suave.",
  },
  {
    id: "2",
    word: "la sábana",
    bare: "sábana",
    translation: "простыня",
    level: "recognise",
    article: "la",
    topic: "Дом",
  },
  {
    id: "3",
    word: "soñar",
    bare: "soñar",
    translation: "мечтать",
    level: "recognise",
    preposition: "con",
  },
];

/** A task about the first word, with what a task keeps. */
const about = (task: WorkoutTask, rest: Partial<BuiltTask> = {}): BuiltTask => ({
  task,
  wordIds: ["1"],
  right: ["одеяло"],
  shown: ["la manta"],
  levels: ["recognise"],
  ...rest,
});

const CHOICE = about({ kind: "choice", number: 1, word: "la manta", options: [] });
const TRUE = about({ kind: "trueFalse", number: 1, word: "la manta", translation: "одеяло" });
const FALSE = about({ kind: "trueFalse", number: 1, word: "la manta", translation: "простыня" });
const PAIRS = about(
  { kind: "pairs", number: 1, words: ["la manta", "la sábana"], translations: [] },
  { wordIds: ["1", "2"], right: ["одеяло", "простыня"], shown: ["la manta", "la sábana"] },
);
const LETTERS = about(
  { kind: "letters", number: 1, translation: "одеяло", letters: [] },
  { accept: ["manta"] },
);
const gap = (translation: string) =>
  about(
    { kind: "gap", number: 1, before: "La ", after: " es suave.", options: [], translation },
    { accept: ["manta"], shown: ["manta"] },
  );
const SENTENCE = about(
  { kind: "sentence", number: 1, translation: "Одеяло мягкое.", blocks: [] },
  { accept: ["La manta es suave"], shown: ["La manta es suave."] },
);
const WRITE = about({ kind: "write", number: 1, translation: "одеяло" }, { accept: ["la manta"] });

const lines = (task: BuiltTask, words = WORDS) =>
  hint(task, words, "es").map((n) => [n.text, n.target].filter(Boolean).join(" "));
const why = (task: BuiltTask, answer: Partial<AnswerRequest>) =>
  explanation(task, { number: 1, activeSeconds: 0, ...answer }, WORDS, "es").map((n) =>
    [n.text, n.target].filter(Boolean).join(" "),
  );

describe("«Подсказка»", () => {
  it("fits the question", () => {
    expect(lines(CHOICE)).toEqual(["Слово в предложении: La manta es suave."]);
    expect(lines(CHOICE, [{ ...WORDS[0]!, example: undefined }])).toEqual([
      "Это слово из темы «Дом».",
    ]);
    expect(lines(PAIRS)).toEqual(["Одна пара уже есть: «одеяло» — это la manta"]);
    expect(lines(LETTERS)).toEqual(["Первая буква: m", "Артикль: la"]);
    expect(lines(gap("Одеяло мягкое."))).toEqual(["Пропущено слово со значением «одеяло»."]);
    expect(lines(gap("одеяло"))).toEqual(["Первая буква: m"]);
    expect(lines(SENTENCE)).toEqual(["Предложение начинается так: La"]);
    expect(lines(WRITE)).toEqual(["Первая буква: m", "Букв в слове: 5.", "Артикль: la"]);
    expect(lines({ ...WRITE, wordIds: ["3"] })).toContain("Предлог: con");
    expect(lines(CHOICE, [])).toEqual(["Для этого задания подсказки нет. Можно открыть ответ."]);
  });
});

describe("the explanation of a mistake", () => {
  it("says what the chosen translation means", () => {
    expect(why(CHOICE, { choice: "простыня" })).toEqual(["«простыня» — это la sábana"]);
    expect(why(TRUE, { isTrue: false })).toEqual(["Да, «одеяло» — это перевод la manta"]);
    expect(why(FALSE, { isTrue: true })).toEqual(["«простыня» — это la sábana"]);
    expect(why(PAIRS, { pairs: ["простыня", "одеяло"] })).toEqual([
      "«простыня» — это la sábana",
      "«одеяло» — это la manta",
    ]);
    expect(why(gap("одеяло"), { choice: "sábana" })).toEqual(["«простыня» — это sábana"]);
  });

  it("says what is wrong with a built or written text", () => {
    expect(why(WRITE, { text: "manta" })).toEqual(["Не хватает артикля: la"]);
    expect(why(WRITE, { text: "el manta" })).toEqual(["Здесь нужен артикль: la"]);
    expect(why(WRITE, { text: "la sábana" })).toEqual(["«простыня» — это la sábana"]);
    expect(why(WRITE, { text: "la mnta" })).toEqual(["Проверьте буквы."]);
    expect(why(LETTERS, { text: "matna" })).toEqual(["Проверьте буквы и их порядок."]);
    expect(why(SENTENCE, { text: "La manta es suave sábana" })).toEqual(["Лишнее слово: sábana"]);
    expect(why(SENTENCE, { text: "La es manta suave" })).toEqual(["Проверьте порядок слов."]);
  });

  it("gives the example with a shown answer", () => {
    expect(why(CHOICE, { showAnswer: true })).toEqual(["Пример: La manta es suave."]);
  });
});
