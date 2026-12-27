import { describe, expect, it } from "vitest";
import {
  type Asked,
  type BuiltTask,
  type Level,
  type Step,
  type Word,
  type WordPicture,
  buildTask,
  inTurn,
  otherTasks,
  plain,
  synonyms,
  unusedWords,
  variants,
  wording,
} from "./tasks.ts";

const word = (id: string, article: string, bare: string, translation: string): Word => ({
  id,
  word: article ? `${article} ${bare}` : bare,
  bare,
  translation,
  level: "recognise",
});

const WORDS: Word[] = [
  word("1", "la", "manta", "одеяло; плед"),
  word("2", "la", "sábana", "простыня"),
  word("3", "el", "edredón", "пуховое одеяло"),
  word("4", "la", "almohada", "подушка"),
  word("5", "", "arreglar", "чинить"),
];

/** The words with examples: the fourth one has no sentence around it, the fifth no Russian. */
const PHRASES: Word[] = [
  { ...WORDS[0]!, example: "La manta es suave.", exampleTranslation: "Одеяло мягкое." },
  { ...WORDS[1]!, example: "Cambio la sábana.", exampleTranslation: "Я меняю простыню." },
  WORDS[2]!,
  { ...WORDS[3]!, example: "almohada", exampleTranslation: "подушка" },
  { ...WORDS[4]!, example: "Voy a arreglar la cama." },
];

const at = (words: readonly Word[], level: Level) => words.map((w) => ({ ...w, level }));

/** The same numbers in every run. */
function seeded(seed: number) {
  let s = seed;
  return () => (s = (s * 48_271) % 2_147_483_647) / 2_147_483_647;
}

/** A whole step of a session: each task gets its answer before the next one. */
function session(
  words: readonly Word[],
  length: number,
  { step = "recallWords" as Step, seed = 7, language = "es" } = {},
): BuiltTask[] {
  const random = seeded(seed);
  const asked: Asked[] = [];
  const tasks: BuiltTask[] = [];
  for (let number = 1; number <= length; number++) {
    const previous = tasks.at(-1);
    const built = buildTask({ words, asked, previous, step, language, number, random });
    if (!built) break;
    tasks.push(built);
    asked.push(...built.wordIds.map((wordId) => ({ wordId, exercise: built.task.kind })));
  }
  return tasks;
}

const kinds = (tasks: BuiltTask[]) => new Set(tasks.map((t) => t.task.kind));
const askedIn = (tasks: BuiltTask[]): Asked[] =>
  tasks.flatMap((t) => t.wordIds.map((wordId) => ({ wordId, exercise: t.task.kind })));
const translationOf = (words: Word[], shown: string) =>
  words.find((w) => w.word === shown)!.translation;

describe("a word marked «Знаю»", () => {
  const words = WORDS.map((w) => (w.id === "1" ? { ...w, known: true } : w));

  it.each(["recallWords", "buildPhrase", "writeFromMemory"] as const)(
    "is never asked in «%s»",
    (step) => {
      const tasks = session(words, 60, { step });
      expect(tasks).toHaveLength(60);
      expect(tasks.flatMap((t) => t.wordIds)).not.toContain("1");
    },
  );

  it("is a wrong translation to choose", () => {
    const options = session(words, 60).flatMap((t) =>
      t.task.kind === "choice" ? t.task.options : [],
    );
    expect(options).toContain("одеяло; плед");
  });

  it("gets no task of its own", () => {
    const step: Step = "recallWords";
    const had = new Set<string>();
    const about = { words, wordId: "1", sentences: [], had, step, language: "es", number: 1 };
    expect(otherTasks(about)).toEqual([]);
    expect(buildTask({ ...about, asked: [], only: "1" })).toBeNull();
  });

  it("leaves no task when each word has the mark", () => {
    const all = WORDS.map((w) => ({ ...w, known: true }));
    expect(session(all, 1)).toEqual([]);
  });
});

describe("the words a session takes", () => {
  const words = ["1", "2", "3", "4", "5", "6"].map((id) => ({ id }));
  /** The words in the order a session takes them, one at a time. */
  const taken = (learned: string[], lesson?: string[]) => {
    const mix = { learned: new Set(learned), ...(lesson && { lesson: new Set(lesson) }) };
    const seen: string[] = [];
    for (let i = 0; i < words.length; i++) seen.push(unusedWords(words, seen, mix)[0]!.id);
    return seen;
  };

  it("are one in three due or learned before, while there are such words", () => {
    expect(taken(["5", "6"])).toEqual(["1", "2", "5", "3", "4", "6"]);
    expect(taken(["5"])).toEqual(["1", "2", "5", "3", "4", "6"]);
    expect(taken([])).toEqual(["1", "2", "3", "4", "5", "6"]);
  });

  it("start with the words of the last lesson, and the learned words catch up after", () => {
    expect(taken(["6"], ["1", "2", "3", "4"])).toEqual(["1", "2", "3", "4", "6", "5"]);
  });

  it("come again the one used longest ago first, a word with two mistakes last", () => {
    const mix = { learned: new Set<string>(), spent: new Set(["3"]) };
    const order = inTurn(words.slice(0, 4), ["3", "2", "1"], mix);
    expect(order.map((w) => w.id)).toEqual(["4", "2", "1", "3"]);
  });
});

describe("«Найди пары» for the number of words", () => {
  /** Six words; those of `write` are at «пишет сам». */
  const six = (write: string[]) =>
    ["1", "2", "3", "4", "5", "6"].map((id) => ({
      ...word(id, "", `w${id}`, `слово ${id}`),
      level: (write.includes(id) ? "write" : "recognise") as Level,
    }));
  /** The words of the first task of a session that lacks words, after the words of `seen`. */
  const pairsOf = (
    words: Word[],
    more: { seen?: string[]; learned?: string[]; lesson?: string[] },
  ) =>
    buildTask({
      words,
      asked: [],
      step: "recallWords",
      language: "es",
      number: 1,
      random: seeded(7),
      pairs: true,
      seen: more.seen ?? [],
      learned: new Set(more.learned),
      ...(more.lesson && { lesson: new Set(more.lesson) }),
    })!.wordIds.sort();

  it("starts with a later word when the next ones are at «пишет сам»", () => {
    expect(pairsOf(six(["1", "2"]), {})).toEqual(["3", "4", "5"]);
  });

  it("waits while the next word is one of the learned ones that one in three needs", () => {
    const seen = ["3", "4"];
    expect(pairsOf(six(["1"]), { seen, learned: ["1"] })).toEqual(["1"]);
    // Another learned word can start it.
    expect(pairsOf(six(["1"]), { seen, learned: ["1", "6"] })).toContain("6");
  });

  it("does not leave the words of the last lesson for other words", () => {
    expect(pairsOf(six(["1"]), { lesson: ["1"] })).toEqual(["1"]);
    expect(pairsOf(six(["1"]), { lesson: ["1", "5"] })).toContain("5");
  });
});

describe("tasks of a session", () => {
  it("makes all three exercises and takes every word before it repeats one", () => {
    const tasks = session(WORDS, 30);
    expect(kinds(tasks)).toEqual(new Set(["choice", "pairs", "trueFalse"]));
    expect(new Set(tasks.slice(0, 3).flatMap((t) => t.wordIds))).toEqual(
      new Set(WORDS.map((w) => w.id)),
    );
  });

  it("gives the words again, never with the same wording twice in a row", () => {
    for (let seed = 1; seed <= 50; seed++) {
      for (const words of [WORDS.slice(0, 2), WORDS.slice(0, 3), WORDS, PHRASES]) {
        for (const step of ["recallWords", "buildPhrase", "writeFromMemory"] as const) {
          const tasks = session(words, 40, { step, seed });
          expect(tasks).toHaveLength(40);
          for (let i = 1; i < tasks.length; i++)
            expect(wording(tasks[i]!)).not.toBe(wording(tasks[i - 1]!));
        }
      }
    }
  });

  it("gives a word that comes back another exercise than the last time", () => {
    const sets = [WORDS.slice(0, 1), WORDS.slice(0, 3), WORDS, PHRASES.slice(0, 1), PHRASES];
    for (let seed = 1; seed <= 20; seed++) {
      for (const words of [...sets, ...sets.map((set) => at(set, "write"))]) {
        for (const step of ["recallWords", "buildPhrase", "writeFromMemory"] as const) {
          const had = new Map<string, string>();
          for (const { task, wordIds } of session(words, 40, { step, seed })) {
            for (const id of wordIds) {
              expect(task.kind).not.toBe(had.get(id));
              had.set(id, task.kind);
            }
          }
        }
      }
    }
  });

  it("takes another sentence exercise for one word with an example", () => {
    const tasks = session(PHRASES.slice(0, 1), 4, { step: "buildPhrase" });
    expect(tasks.map((t) => t.task.kind)).toEqual(["letters", "sentence", "letters", "sentence"]);
  });

  it("repeats an exercise only for a word that has no other", () => {
    // Two parts and no example: only «Напиши слово» fits it when it is alone.
    const phrase = word("9", "", "por favor", "пожалуйста");
    expect(session([phrase], 3).map((t) => t.task.kind)).toEqual(["write", "write", "write"]);
    // With another word, the two take turns: the one that cannot change still comes back.
    const words = at([phrase, WORDS[0]!], "write");
    const tasks = session(words, 8, { step: "writeFromMemory" });
    expect(tasks.map((t) => t.wordIds.join())).toEqual(["9", "1", "9", "1", "9", "1", "9", "1"]);
  });

  it("skips «Найди пары» when there are only two words", () => {
    expect(kinds(session(WORDS.slice(0, 2), 30))).toEqual(new Set(["choice", "trueFalse"]));
  });

  it("gives «Слово из букв» when no two words have different translations", () => {
    const same = [word("1", "la", "casa", "дом"), word("2", "el", "hogar", "очаг; Дом")];
    // Each word comes back to be written.
    const given = session(same, 4).map((t) => t.task.kind);
    expect(given).toEqual(["letters", "letters", "write", "write"]);
    expect(kinds(session(WORDS.slice(0, 1), 1))).toEqual(new Set(["letters"]));
    expect(session([], 5)).toEqual([]);
  });

  it("asks no translation of a word at the writing level", () => {
    const words = [{ ...WORDS[0]!, level: "write" as const }, ...WORDS.slice(1)];
    for (const { task, wordIds } of session(words, 60)) {
      if (task.kind === "pairs" || task.kind === "choice" || task.kind === "trueFalse")
        expect(wordIds).not.toContain("1");
    }
    expect(kinds(session(at(WORDS, "write"), 20))).toEqual(new Set(["letters", "write"]));
    expect(kinds(session(at(PHRASES, "write"), 20))).toEqual(new Set(["letters", "gap", "write"]));
  });

  it("takes a word not used yet in the next step", () => {
    const recall = session(PHRASES, 2);
    const next = buildTask({
      words: PHRASES,
      asked: askedIn(recall),
      previous: recall[1],
      step: "buildPhrase",
      language: "es",
      number: 3,
      random: seeded(1),
    })!;
    expect(recall.flatMap((t) => t.wordIds)).not.toContain(next.wordIds[0]);
  });

  it("gives «Найди пары» of three words not used yet when the session needs more words", () => {
    const next = (seen: string[]) =>
      buildTask({
        words: WORDS,
        asked: [],
        step: "writeFromMemory",
        language: "es",
        number: 1,
        random: seeded(1),
        seen,
        pairs: true,
      })!;
    expect(next(["1"]).task.kind).toBe("pairs");
    expect([...next(["1", "2"]).wordIds].sort()).toEqual(["3", "4", "5"]);
    // Two words are left that were not used: a task of one of them.
    expect(next(["1", "2", "3"]).wordIds).toEqual(["4"]);
  });

  it("asks a word with two mistakes only when no other word can be asked", () => {
    const next = (words: readonly Word[]) =>
      buildTask({
        words,
        asked: [],
        previous: session(WORDS.slice(0, 1), 1)[0],
        step: "writeFromMemory",
        language: "es",
        number: 2,
        random: seeded(1),
        seen: ["2", "1"],
        spent: new Set(["2"]),
      })!.wordIds;
    // Also when the other word was in the last task.
    expect(next(WORDS.slice(0, 2))).toEqual(["1"]);
    expect(next(WORDS.slice(1, 2))).toEqual(["2"]);
  });

  it("gives a word of the last lesson at the writing level in the first step", () => {
    const built = buildTask({
      words: [{ ...WORDS[0]!, level: "write" }, ...WORDS.slice(1)],
      asked: [],
      step: "recallWords",
      language: "es",
      number: 1,
      random: seeded(1),
      lesson: new Set(["1"]),
    })!;
    expect(built.wordIds).toEqual(["1"]);
    expect(built.task.kind).toBe("letters");
  });

  it("builds words and sentences, and skips an exercise a word has no data for", () => {
    const tasks = session(PHRASES, 60, { step: "buildPhrase" });
    // «Напиши слово» is the other exercise of a word with no sentence.
    expect(kinds(tasks)).toEqual(new Set(["letters", "gap", "sentence", "write"]));
    const of = (kind: string) =>
      new Set(tasks.filter((t) => t.task.kind === kind).map((t) => t.wordIds[0]));
    expect(of("letters")).toEqual(new Set(["1", "2", "3", "4", "5"]));
    // No sentence around the fourth word; no example at all for the third.
    expect(of("gap")).toEqual(new Set(["1", "2", "5"]));
    // Two words are too few for «Собери предложение», and the fifth example has no Russian.
    expect(of("sentence")).toEqual(new Set(["1", "2"]));
    // The words with no other exercise keep their turns.
    expect(of("write")).toEqual(new Set(["3", "4"]));

    for (const { task, accept, shown, right } of tasks) {
      if (task.kind === "letters") {
        expect(task.letters.join("")).not.toBe(accept![0]);
        expect([...task.letters].sort()).toEqual([...accept![0]!].sort());
      }
      if (task.kind === "gap") {
        expect(task.options).toContain(accept![0]);
        expect(task.options.length).toBeGreaterThan(1);
        expect(`${task.before}${accept![0]}${task.after}`).toMatch(/^\p{Lu}/u);
      }
      if (task.kind === "sentence") {
        expect(task.translation).toBe(right[0]);
        const parts = accept![0]!.split(" ");
        for (const part of parts) expect(task.blocks).toContain(part);
        // One block of another word is left over.
        expect(task.blocks).toHaveLength(parts.length + 1);
        expect(shown[0]).toContain(parts[0]);
      }
    }
  });

  it("asks to write a word, and takes another word with the same translation", () => {
    const words = [...WORDS, word("6", "el", "cobertor", "плед")];
    // Each word once: a word that comes back gets another exercise.
    const tasks = session(words, 6, { step: "writeFromMemory" });
    expect(kinds(tasks)).toEqual(new Set(["write"]));
    expect(tasks.find((t) => t.wordIds[0] === "1")!.accept!.sort()).toEqual([
      "el cobertor",
      "la manta",
    ]);
    expect(tasks.find((t) => t.wordIds[0] === "2")!.accept).toEqual(["la sábana"]);
  });

  it("asks about one word only when it is told to, without «Найди пары»", () => {
    const asked: Asked[] = [];
    const only = (words: readonly Word[], step: Step) =>
      buildTask({ words, asked, step, language: "es", number: 1, only: "3" })!;
    for (const step of ["recallWords", "buildPhrase", "writeFromMemory"] as const) {
      const built = only(WORDS, step);
      expect(built.wordIds).toEqual(["3"]);
      expect(built.task.kind).not.toBe("pairs");
      asked.push({ wordId: "3", exercise: built.task.kind });
    }
  });

  it("keeps «lj», «nj» and «dž» of Serbian as one letter", () => {
    const words = [word("1", "", "ljubav", "любовь")];
    const [built] = session(words, 1, { language: "sr", step: "buildPhrase" });
    expect(built!.task).toHaveProperty("kind", "letters");
    expect([...(built!.task as { letters: string[] }).letters].sort()).toEqual(
      ["a", "b", "lj", "u", "v"].sort(),
    );
  });

  it("does not count capital letters, punctuation around words and extra spaces", () => {
    expect(plain("  ¿Qué   HORA es? ", "es")).toBe(plain("qué hora es", "es"));
    expect(plain("l’amico.", "it")).toBe(plain("L'amico", "it"));
    expect(plain("que", "es")).not.toBe(plain("qué", "es"));
    // Serbian in either script is the same answer.
    expect(plain("Ljubav!", "sr")).toBe(plain("љубав", "sr"));
    expect(plain("voda", "es")).not.toBe(plain("вода", "es"));
  });

  it("offers no wrong answer that is also right", () => {
    const words = [...WORDS, word("6", "el", "plumón", "пуховое одеяло; перина")];
    for (const { task, right } of session(words, 100)) {
      if (task.kind === "choice") {
        const answer = translationOf(words, task.word);
        expect(task.options).toContain(answer);
        expect(right).toEqual([answer]);
        const meanings = task.options.flatMap((o) => o.split("; "));
        expect(new Set(meanings).size).toBe(meanings.length);
      }
      if (task.kind === "pairs") {
        expect(right).toEqual(task.words.map((w) => translationOf(words, w)));
        expect([...task.translations].sort()).toEqual([...right].sort());
      }
      if (task.kind === "trueFalse" && task.translation !== right[0]) {
        const own = right[0]!.split("; ");
        expect(task.translation.split("; ").filter((v) => own.includes(v))).toEqual([]);
      }
    }
  });
});

describe("a local word and the common word", () => {
  const SPAIN = "машина (в Испании)";
  const AMERICA = "машина (в Латинской Америке)";
  const words = [...WORDS, word("6", "el", "coche", SPAIN), word("7", "el", "carro", AMERICA)];

  it("are never the wrong answer of each other", () => {
    for (const { task, wordIds } of session(words, 100)) {
      if (task.kind === "choice" || task.kind === "pairs") {
        const shown = task.kind === "choice" ? task.options : task.translations;
        expect(shown.filter((t) => t === SPAIN || t === AMERICA).length).toBeLessThan(2);
      }
      if (task.kind === "trueFalse" && wordIds[0] === "6")
        expect(task.translation).not.toBe(AMERICA);
      if (task.kind === "trueFalse" && wordIds[0] === "7") expect(task.translation).not.toBe(SPAIN);
    }
  });

  it("are both right for their shared translation", () => {
    const tasks = session(words, 7, { step: "writeFromMemory" });
    for (const id of ["6", "7"])
      expect(tasks.find((t) => t.wordIds[0] === id)!.accept!.sort()).toEqual([
        "el carro",
        "el coche",
      ]);
    expect(synonyms(words[5]!, words)).toEqual(["el carro"]);
  });

  it("are compared without the place label only", () => {
    expect(variants("стоять (в Испании); стоя (во Франции, в Канаде)")).toEqual(["стоять", "стоя"]);
    expect(variants("банк (учреждение), сидеть (в кресле)")).toEqual([
      "банк (учреждение)",
      "сидеть (в кресле)",
    ]);
  });
});

/** A picture that passed its check, and with `passed` false one that did not. */
const picture = (meaning: string, similar: string[] = [], passed = true): WordPicture => ({
  id: meaning,
  meaning,
  similar,
  fileKey: passed ? `pictures/${meaning}.jpg` : null,
});
const pictured = (id: string, translation: string, ...pictures: WordPicture[]): Word => ({
  ...word(id, "", `w${id}`, translation),
  pictures,
});

/** Four words with a picture each, and a word with none. */
const PICTURED: Word[] = [
  { ...WORDS[0]!, pictures: [picture("blanket (cover)")] },
  { ...WORDS[1]!, pictures: [picture("sheet (for a bed)")] },
  { ...WORDS[2]!, pictures: [picture("duvet (cover)")] },
  { ...WORDS[3]!, pictures: [picture("pillow (for the head)", ["cushion"])] },
  WORDS[4]!,
];

/** «Выберите картинку» about one word in 30 runs; a run with no such task gives nothing. */
const pictureTasks = (words: readonly Word[], wordId = "1") =>
  Array.from({ length: 30 }, (_, i) => i + 1).flatMap((seed) =>
    otherTasks({
      words,
      wordId,
      sentences: [],
      had: new Set(),
      step: "recallWords",
      language: "es",
      number: 1,
      // Seeds far apart: the first numbers of seeds 1, 2, 3 are all near zero.
      random: seeded(seed * 7_919),
    }).filter((t) => t.task.kind === "picture"),
  );
const picturesOf = (task: BuiltTask) => task.pictures!.map((p) => p.id);

describe("«Выберите картинку»", () => {
  it("shows the word with its picture among those of three other words, and no link yet", () => {
    for (const built of pictureTasks(PICTURED)) {
      const ids = picturesOf(built);
      expect(built.task).toEqual({
        kind: "picture",
        number: 1,
        word: "la manta",
        pictures: ids.map((id) => ({ id, url: "" })),
      });
      expect(built.wordIds).toEqual(["1"]);
      expect(built.pictures!.map((p) => p.wordId).sort()).toEqual(["1", "2", "3", "4"]);
    }
    // The right picture does not keep one place.
    const places = pictureTasks(PICTURED).map((t) => picturesOf(t).indexOf("blanket (cover)"));
    expect(new Set(places)).toEqual(new Set([0, 1, 2, 3]));
    expect(kinds(session(PICTURED, 30))).toContain("picture");
  });

  it("comes only once four words have a picture that passed, and never to write a word", () => {
    const failed = pictured("6", "стул", picture("chair (seat)", [], false));
    expect(pictureTasks([...PICTURED.slice(0, 3), WORDS[3]!, failed])).toEqual([]);
    expect(kinds(session(WORDS, 30))).not.toContain("picture");
    expect(kinds(session(at(PICTURED, "write"), 30))).not.toContain("picture");
  });

  it("takes no two words that share a translation or a meaning", () => {
    const words = [
      ...PICTURED,
      pictured("6", "плед", picture("quilt (cover)")),
      // Its other meaning is one of «la manta», also with no picture that passed.
      pictured("7", "накидка", picture("cape (clothing)"), picture("blanket (cover)", [], false)),
    ];
    const tasks = pictureTasks(words);
    expect(tasks).toHaveLength(30);
    for (const built of tasks)
      expect(built.pictures!.map((p) => p.wordId).sort()).toEqual(["1", "2", "3", "4"]);
  });

  it("shows no two things that are easy to mix up", () => {
    const words = [
      ...PICTURED,
      pictured("6", "думка", picture("cushion (small pillow)")),
      // It fits none of the bedding but one, and the task still comes.
      pictured("7", "ткань", picture("cloth (fabric)", ["sheet", "duvet", "pillow"])),
    ];
    const tasks = pictureTasks(words);
    expect(tasks).toHaveLength(30);
    for (const built of tasks) {
      const ids = picturesOf(built).join();
      expect(ids.includes("pillow (") && ids.includes("cushion (")).toBe(false);
      expect(ids).not.toContain("cloth");
    }
    for (const built of pictureTasks(words, "4"))
      expect(picturesOf(built).join()).not.toContain("cushion");
  });

  it("shows one of the two pictures of a word, and no wrong one like its other meaning", () => {
    const words = [
      { ...WORDS[0]!, pictures: [picture("blanket (cover)"), picture("shawl (clothing)")] },
      ...PICTURED.slice(1),
      pictured("6", "шарф", picture("scarf (clothing)", ["shawl"])),
    ];
    const shown = pictureTasks(words).map((built) => {
      expect(picturesOf(built)).not.toContain("scarf (clothing)");
      const own = built.pictures!.filter((p) => p.wordId === "1");
      expect(own).toHaveLength(1);
      return own[0]!.id;
    });
    expect(new Set(shown)).toEqual(new Set(["blanket (cover)", "shawl (clothing)"]));
  });
});
