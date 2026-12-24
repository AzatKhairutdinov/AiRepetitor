import { describe, expect, it } from "vitest";
import type {
  AnswerRequest,
  WorkoutTask,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { explanation, hint, sharesBeginning } from "./hints.ts";
import type { BuiltTask, Sentence, Word, WordHelp } from "./tasks.ts";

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
const PICTURE = about(
  { kind: "picture", number: 1, word: "la manta", pictures: [] },
  {
    pictures: [
      { id: "a", wordId: "1", fileKey: "a.jpg" },
      { id: "b", wordId: "2", fileKey: "b.jpg" },
    ],
  },
);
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

const NONE = new Map<string, WordHelp>();
const lines = (task: BuiltTask, words = WORDS, stored: string[] = [], help = NONE) => {
  const sentences = stored.map((sentence): Sentence => ({ sentence, translation: "" }));
  return hint(task, words, "es", sentences, help).map((n) =>
    [n.text, n.target].filter(Boolean).join(" "),
  );
};
const why = (task: BuiltTask, answer: Partial<AnswerRequest>) =>
  explanation(task, { number: 1, activeSeconds: 0, ...answer }, WORDS, "es").map((n) =>
    [n.text, n.target].filter(Boolean).join(" "),
  );

/** What is written ahead: the description of a word, and questions about its sentences. */
const written = (
  wordId: string,
  text: string,
  questions: [string, string][] = [],
): [string, WordHelp] => [
  wordId,
  {
    ...(text && { description: { text, translation: "Перевод описания." } }),
    questions: new Map(questions),
  },
];
const DESCRIPTION = "Está en la cama.";
const QUESTION = "О чём это и какое оно?";

const TOPIC = "Это слово из темы «Дом».";
const BLANKED = "Слово в предложении: La ___ es suave.";
/** The first word without its example. */
const NO_EXAMPLE: Word[] = [{ ...WORDS[0]!, example: undefined }];

describe("«Подсказка»", () => {
  it("shows a sentence with a blank in place of the word, else the topic", () => {
    expect(lines(PAIRS)).toEqual([BLANKED]);
    expect(lines(PAIRS, NO_EXAMPLE)).toEqual([TOPIC]);
    expect(lines(LETTERS)).toEqual([BLANKED, "Артикль: la"]);
    expect(lines(LETTERS, NO_EXAMPLE)).toEqual([TOPIC, "Артикль: la"]);
    expect(lines(WRITE)).toEqual([BLANKED, "Артикль: la"]);
    expect(lines(WRITE, NO_EXAMPLE, ["Manta nueva, manta suave."])).toEqual([
      "Слово в предложении: ___ nueva, ___ suave.",
      "Артикль: la",
    ]);
    expect(lines({ ...WRITE, wordIds: ["3"] })).toContain("Предлог: con");
  });

  it("does not show the sentence on the screen", () => {
    expect(lines(gap("Одеяло мягкое."))).toEqual([TOPIC]);
    expect(lines(gap("одеяло"), WORDS, ["la manta es suave", "Mi manta es roja."])).toEqual([
      "Слово в предложении: Mi ___ es roja.",
    ]);
  });

  it("shows no sentence without the word or with a word that begins like it", () => {
    expect(lines(PAIRS, NO_EXAMPLE, ["Las mantas son suaves."])).toEqual([TOPIC]);
    const sentences = ["La manta y las mantas.", "La manta es roja."];
    expect(lines(PAIRS, NO_EXAMPLE, sentences)).toEqual(["Слово в предложении: La ___ es roja."]);
  });

  it("gives the topic for a sentence to build", () => {
    expect(lines(SENTENCE, WORDS, ["Mi manta es roja."])).toEqual([TOPIC]);
  });

  it("keeps the example as it is when the word is on the screen", () => {
    expect(lines(CHOICE)).toEqual(["Слово в предложении: La manta es suave."]);
    expect(lines(TRUE, NO_EXAMPLE)).toEqual([TOPIC]);
  });

  it("shows the description of the word, with its Russian, and the grammar", () => {
    const help = new Map([written("1", DESCRIPTION), written("3", "Lo haces de noche.")]);
    for (const task of [gap("одеяло"), LETTERS, WRITE])
      expect(hint(task, WORDS, "es", [], help)[0]).toEqual({
        text: "",
        target: DESCRIPTION,
        translation: "Перевод описания.",
      });
    expect(lines(gap("одеяло"), WORDS, [], help)).toEqual([DESCRIPTION]);
    expect(lines(WRITE, WORDS, [], help)).toEqual([DESCRIPTION, "Артикль: la"]);
    expect(lines({ ...LETTERS, wordIds: ["3"] }, WORDS, [], help)).toEqual([
      "Lo haces de noche.",
      "Предлог: con",
    ]);
  });

  it("describes one word of the pairs without naming it", () => {
    const help = new Map([written("1", ""), written("2", "Va en la cama.")]);
    expect(lines(PAIRS, WORDS, [], help)).toEqual(["Описание одного из слов: Va en la cama."]);
    expect(lines(PAIRS, WORDS, [], new Map([written("1", "")]))).toEqual([BLANKED]);
  });

  it("asks a question about a sentence to build, else describes its word", () => {
    const asked = new Map([written("1", DESCRIPTION, [["La manta es suave.", QUESTION]])]);
    expect(lines(SENTENCE, WORDS, [], asked)).toEqual([QUESTION]);
    // The question of another sentence of the word does not fit this one.
    const other = new Map([written("1", DESCRIPTION, [["La manta es roja.", QUESTION]])]);
    expect(lines(SENTENCE, WORDS, [], other)).toEqual([DESCRIPTION]);
  });

  it("keeps the example as it is for a chosen translation, also with a description", () => {
    const help = new Map([written("1", DESCRIPTION)]);
    for (const task of [CHOICE, TRUE])
      expect(lines(task, WORDS, [], help)).toEqual(["Слово в предложении: La manta es suave."]);
  });

  it("says that there is no hint when the word is gone", () => {
    for (const task of [CHOICE, PAIRS, SENTENCE, WRITE])
      expect(lines(task, [])).toEqual(["Для этого задания подсказки нет. Можно открыть ответ."]);
  });

  it("says that there is no hint when only a topic is left and the word has none", () => {
    // A word of «Разобрать» comes without a topic.
    const unsorted = WORDS.map((w) => ({ ...w, example: undefined, topic: undefined }));
    for (const task of [CHOICE, TRUE, PAIRS, SENTENCE])
      expect(lines(task, unsorted)).toEqual([
        "Для этого задания подсказки нет. Можно открыть ответ.",
      ]);
    expect(lines(LETTERS, unsorted)).toEqual(["Артикль: la"]);
  });
});

describe("a word with the same beginning", () => {
  it("has 4 letters of the word or more, and half of it or more", () => {
    expect(sharesBeginning("Soñamos mucho.", "soñar", "es")).toBe(true);
    expect(sharesBeginning("Es un sol.", "soles", "es")).toBe(false);
    expect(sharesBeginning("La mano.", "manta", "es")).toBe(false);
    expect(sharesBeginning("Una cosa extraordinaria.", "extraterrestre", "es")).toBe(false);
    expect(sharesBeginning("Gli amici dell’amica.", "amico", "it")).toBe(true);
    expect(sharesBeginning("Воде нема.", "vodica", "sr")).toBe(false);
    expect(sharesBeginning("Водицу пијем.", "vodica", "sr")).toBe(true);
  });
});

describe("the hint of «Выберите картинку»", () => {
  it("is the one of «Выбор перевода»", () => {
    expect(lines(PICTURE)).toEqual(lines(CHOICE));
  });
});

describe("the explanation of a mistake", () => {
  it("says what the chosen translation means", () => {
    expect(why(CHOICE, { choice: "простыня" })).toEqual(["«простыня» — это la sábana"]);
    expect(why(PICTURE, { choice: "b" })).toEqual(["«простыня» — это la sábana"]);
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
