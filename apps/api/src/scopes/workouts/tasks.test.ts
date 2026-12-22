import { describe, expect, it } from "vitest";
import {
  type Asked,
  type BuiltTask,
  type Word,
  buildTask,
  canBuildTask,
  wording,
} from "./tasks.ts";

const WORDS: Word[] = [
  { id: "1", word: "la manta", translation: "одеяло; плед" },
  { id: "2", word: "la sábana", translation: "простыня" },
  { id: "3", word: "el edredón", translation: "пуховое одеяло" },
  { id: "4", word: "la almohada", translation: "подушка" },
  { id: "5", word: "arreglar", translation: "чинить" },
];

/** The same numbers in every run. */
function seeded(seed: number) {
  let s = seed;
  return () => (s = (s * 48_271) % 2_147_483_647) / 2_147_483_647;
}

/** A whole session: each task gets its answer before the next one. */
function session(words: Word[], length: number, seed = 7): BuiltTask[] {
  const random = seeded(seed);
  const asked: Asked[] = [];
  const tasks: BuiltTask[] = [];
  for (let number = 1; number <= length; number++) {
    const built = buildTask({ words, asked, previous: tasks.at(-1), number, random });
    if (!built) break;
    tasks.push(built);
    asked.push(...built.wordIds.map((wordId) => ({ wordId, exercise: built.task.kind })));
  }
  return tasks;
}

const kinds = (tasks: BuiltTask[]) => new Set(tasks.map((t) => t.task.kind));
const translationOf = (words: Word[], shown: string) =>
  words.find((w) => w.word === shown)!.translation;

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
      for (const words of [WORDS.slice(0, 2), WORDS.slice(0, 3), WORDS]) {
        const tasks = session(words, 40, seed);
        expect(tasks).toHaveLength(40);
        for (let i = 1; i < tasks.length; i++)
          expect(wording(tasks[i]!)).not.toBe(wording(tasks[i - 1]!));
      }
    }
  });

  it("skips «Найди пары» when there are only two words", () => {
    expect(kinds(session(WORDS.slice(0, 2), 30))).toEqual(new Set(["choice", "trueFalse"]));
  });

  it("makes no task when no two words have different translations", () => {
    const same = [
      { id: "1", word: "la casa", translation: "дом" },
      { id: "2", word: "el hogar", translation: "очаг; Дом" },
    ];
    expect(canBuildTask(same)).toBe(false);
    expect(canBuildTask(WORDS.slice(0, 1))).toBe(false);
    expect(canBuildTask([])).toBe(false);
    expect(session(same, 5)).toEqual([]);
  });

  it("offers no wrong answer that is also right", () => {
    const words = [...WORDS, { id: "6", word: "el plumón", translation: "пуховое одеяло; перина" }];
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
