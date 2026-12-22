// How code makes the next task of a session from words of the Dictionary: «Выбор перевода»,
// «Найди пары» and «Верно или нет». No database and no model here.
import type { WorkoutTask } from "../../../../../libs/contract/src/server/api.schemas.ts";

export type Exercise = WorkoutTask["kind"];

/** A word of the Dictionary as a task shows it: with its article. */
export interface Word {
  id: string;
  word: string;
  /** Several translations are joined by «; ». */
  translation: string;
}

/** A task with its right answer. */
export interface BuiltTask {
  task: WorkoutTask;
  /** The words the task asks about, in the order of the task. */
  wordIds: string[];
  /** The right translation of each of these words. */
  right: string[];
}

/** One word of one answered task of the session. */
export interface Asked {
  wordId: string;
  exercise: Exercise;
}

const ORDER: readonly Exercise[] = ["choice", "pairs", "trueFalse"];
/** Words of one «Найди пары». */
const PAIRS = 3;
/** Translations of one «Выбор перевода», the right one among them. */
const OPTIONS = 4;

export function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

const variants = (translation: string) =>
  translation
    .split(/[;,]/)
    .map((v) => v.trim().toLowerCase().replaceAll("ё", "е"))
    .filter(Boolean);

/** A word with the parts of its translation, to see whether two words can stand side by side. */
type Ready = Word & { means: Set<string> };

/** The two words share no translation, so only one of them fits a translation. */
const apart = (a: Ready, b: Ready) => a.id !== b.id && ![...a.means].some((v) => b.means.has(v));

/** Up to `count` words, in the order given, apart from the first word and from each other. */
function companions(target: Ready, words: readonly Ready[], count: number): Ready[] {
  const picked: Ready[] = [];
  for (const word of words) {
    if (picked.length === count) break;
    if ([target, ...picked].every((other) => apart(other, word))) picked.push(word);
  }
  return picked;
}

const ready = (words: readonly Word[]): Ready[] =>
  words.map((w) => ({ ...w, means: new Set(variants(w.translation)) }));

/** A task needs a second word with another translation: a wrong answer to offer. */
export function canBuildTask(words: readonly Word[]): boolean {
  const all = ready(words);
  return all.some((a) => companions(a, all, 1).length > 0);
}

/** What the Learner reads in a task. Two tasks with the same wording never follow each other. */
export function wording({ task, wordIds }: Pick<BuiltTask, "task" | "wordIds">): string {
  if (task.kind === "pairs") return `pairs:${[...wordIds].sort().join()}`;
  if (task.kind === "choice") return `choice:${wordIds[0]}`;
  return `trueFalse:${wordIds[0]}:${task.translation}`;
}

/** The task of one exercise about `target`, or null when the words are not enough for it. */
function exerciseTask(
  exercise: Exercise,
  number: number,
  target: Ready,
  queue: readonly Ready[],
  random: () => number,
): BuiltTask | null {
  const built = (task: WorkoutTask, words: Ready[]) => ({
    task,
    wordIds: words.map((w) => w.id),
    right: words.map((w) => w.translation),
  });
  if (exercise === "pairs") {
    const others = companions(target, queue, PAIRS - 1);
    if (others.length < PAIRS - 1) return null;
    const words = shuffled([target, ...others], random);
    return built(
      {
        kind: "pairs",
        number,
        words: words.map((w) => w.word),
        translations: shuffled(
          words.map((w) => w.translation),
          random,
        ),
      },
      words,
    );
  }
  const wrong = companions(target, shuffled(queue, random), OPTIONS - 1);
  if (wrong.length === 0) return null;
  if (exercise === "choice") {
    const options = shuffled(
      [target, ...wrong].map((w) => w.translation),
      random,
    );
    return built({ kind: "choice", number, word: target.word, options }, [target]);
  }
  const shown = random() < 0.5 ? target : wrong[0]!;
  return built({ kind: "trueFalse", number, word: target.word, translation: shown.translation }, [
    target,
  ]);
}

/**
 * The next task of a session, or null when no exercise has enough words. It takes the word the
 * session asked about the fewest times, in the order of `words`, so the words come again until the
 * time ends. For that word it takes another exercise than before, when there is one.
 */
export function buildTask({
  words,
  asked,
  previous,
  number,
  random = Math.random,
}: {
  /** The words of the Dictionary, the one to take first at the start. */
  words: readonly Word[];
  asked: readonly Asked[];
  /** The task just answered. */
  previous?: Pick<BuiltTask, "task" | "wordIds">;
  number: number;
  random?: () => number;
}): BuiltTask | null {
  const times = (test: (a: Asked) => boolean) => asked.filter(test).length;
  const counts = new Map(words.map((w) => [w.id, times((a) => a.wordId === w.id)]));
  // The sort is stable: words asked equally often keep their order.
  const queue = ready(words).sort((a, b) => counts.get(a.id)! - counts.get(b.id)!);
  const lastIds = new Set(previous?.wordIds);
  const last = previous && wording(previous);
  const targets = [
    ...queue.filter((w) => !lastIds.has(w.id)),
    ...queue.filter((w) => lastIds.has(w.id)),
  ];
  for (const target of targets) {
    const used = (exercise: Exercise) => [
      times((a) => a.exercise === exercise && a.wordId === target.id),
      times((a) => a.exercise === exercise),
    ];
    const exercises = [...ORDER].sort((a, b) => {
      const [aWord, aAll] = used(a);
      const [bWord, bAll] = used(b);
      return aWord! - bWord! || aAll! - bAll!;
    });
    for (const exercise of exercises) {
      const built = exerciseTask(exercise, number, target, queue, random);
      if (built && wording(built) !== last) return built;
    }
  }
  return null;
}
