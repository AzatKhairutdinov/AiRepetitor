// How code makes the next task of a session from words of the Dictionary. Each word step has its own
// exercises: «Выбор перевода», «Найди пары», «Верно или нет» and «Выберите картинку» in «Вспомнить
// слова»; «Слово из букв», «Пропуск в предложении» and «Собери предложение» in «Собрать фразу»;
// «Напиши слово» in «Написать по памяти». No database and no model here. The tasks about rules are in
// ruleTasks.ts; the model writes new sentences for a word with no other task in sentences.ts.
import { latinToCyrillic } from "@airepetitor/formats/serbian";
import type { WorkoutTask } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { wholeWord } from "../../shared/wholeWord.ts";

export type Exercise = WorkoutTask["kind"];

/**
 * An exercise about words that code makes from them and answers by a choice or a text. «Ответьте
 * собеседнику» is made from a written question (replies.ts), «Переведите вслух» is answered by voice,
 * and the other ones are about a rule of «Учебник».
 */
type WordExercise = Exclude<Exercise, "reply" | "speak" | "form" | "sort" | "error" | "change">;

/** How well the Learner knows a word: recognises it, builds it from parts or writes it. */
export type Level = "recognise" | "build" | "write";

/** A step of a session that has tasks about words. */
export type Step = "recallWords" | "buildPhrase" | "writeFromMemory";

/** A word of the Dictionary with what the exercises need. */
export interface Word {
  id: string;
  /** With its article. */
  word: string;
  /** Without its article: what the Learner builds from letters or puts into a sentence. */
  bare: string;
  /** Several translations are joined by «; ». */
  translation: string;
  level: Level;
  article?: string;
  preposition?: string;
  /** The title of its Topic in «Словарь». */
  topic?: string;
  example?: string;
  /** The Russian of `example`, when the Textbook or a lesson has it. */
  exampleTranslation?: string;
  /** The pictures of its meanings. */
  pictures?: readonly WordPicture[];
  /** Marked «Знаю»: no task asks about it. It can still be a wrong answer of another word. */
  known?: boolean;
}

/** The picture of one meaning of a word. */
export interface WordPicture {
  id: string;
  /** In English, with its kind: `bank (building for money)`. */
  meaning: string;
  /** The English names of the things that look like it. */
  similar: readonly string[];
  /** The file of a picture that passed its check; null for one that is not shown. */
  fileKey: string | null;
}

/** A task with its right answer. */
export interface BuiltTask {
  task: WorkoutTask;
  /** The words the task asks about, in the order of the task. */
  wordIds: string[];
  /** The Russian of each right answer: the translation of the word, or of its sentence. */
  right: string[];
  /** The foreign text of each right answer, as the verdict shows it. */
  shown: string[];
  /** The right texts of a task that the Learner answers with a text. */
  accept?: string[];
  /** «Впиши форму»: the answer with the other words of its cue, to correct a mistake in them. */
  withWords?: string;
  /** The level of each word when the task was made. */
  levels: Level[];
  /** «Выберите картинку»: the pictures of the task in its order, each with the word it shows. */
  pictures?: { id: string; wordId: string; fileKey: string }[];
  /** «Ответьте собеседнику»: the Russian of the question and a reply that fits it. */
  reply?: { translation: string; sample: string };
  /** The rule a rule task asks about; a task about words has none. */
  rule?: {
    entryId: string;
    topicId: string;
    /** The stored task it was made from. */
    taskId: string;
    hint: string;
    explanation: string;
    /** What the task is about: a session gives no two tasks with one key. */
    key: string;
    /** «Найди ошибку»: the place of the wrong word, or of a word beside the place of a missing one. */
    wrong?: number;
    /** A missing word: the word on the other side of its place, which is right too. */
    wrongToo?: number;
  };
}

/** One word of one answered task of the session. A list of them has the order of the session. */
export interface Asked {
  wordId: string;
  exercise: Exercise;
}

/** A sentence with a word, besides its example, and its Russian. */
export interface Sentence {
  sentence: string;
  translation: string;
}

/** A description of a word in the learned language, and its Russian. */
export interface Description {
  text: string;
  translation: string;
}

/** A word with the same root as a word of «Словарь»: of the learned language, Russian or English. */
export interface Link {
  language: "learned" | "ru" | "en";
  word: string;
}

/** What is written ahead about one word, for «Подсказка». */
export interface WordHelp {
  link?: Link;
  description?: Description;
  /** The question about each sentence with the word, by the sentence. */
  questions: ReadonlyMap<string, string>;
}

/**
 * The exercises where the Learner chooses a translation or a picture. A word the Learner writes gets
 * none.
 */
const CHOOSE: readonly WordExercise[] = ["choice", "pairs", "trueFalse", "picture"];
const BUILD: readonly WordExercise[] = ["letters", "gap", "sentence"];
const WRITE: readonly WordExercise[] = ["write"];
/** The exercises made from a sentence with the word. */
const FROM_SENTENCE: readonly WordExercise[] = ["gap", "sentence"];
/**
 * The exercises a step gives, the first group first. A later group fills the time when the words have
 * nothing for an earlier one, and gives a word that comes back another exercise.
 */
const GROUPS: Record<Step, readonly (readonly WordExercise[])[]> = {
  recallWords: [CHOOSE, ["letters", "gap"], WRITE],
  buildPhrase: [BUILD, WRITE, CHOOSE],
  writeFromMemory: [WRITE, ["letters", "gap"], CHOOSE],
};
/** Words of one «Найди пары». */
const PAIRS = 3;
/** Translations of one «Выбор перевода», the right one among them. */
const OPTIONS = 4;
/** Pictures of one «Выберите картинку», the right one among them. */
const PICTURES = 4;
/** Words of one «Пропуск в предложении», the right one among them. */
const GAP_OPTIONS = 3;
/** The fewest words of a sentence of «Собери предложение». */
export const SENTENCE_PARTS = 3;
/** Punctuation that stands before or after a word. */
const MARK = /[¿¡«»"“”„().…,;:!?—–-]/u;

export function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** The parts of an answer in a new order, never the order they already have. */
function mixed(items: readonly string[], random: () => number): string[] {
  const out = shuffled(items, random);
  return out.join(" ") === items.join(" ") ? [...out.slice(1), out[0]!] : out;
}

/** A word of a text without the punctuation around it. */
function unmarked(token: string): string {
  let start = 0;
  let end = token.length;
  while (start < end && MARK.test(token[start]!)) start++;
  while (end > start && MARK.test(token[end - 1]!)) end--;
  return token.slice(start, end);
}

/** The words of a text, without the punctuation around them. */
export const tokens = (text: string) =>
  text.normalize("NFC").split(/\s+/).map(unmarked).filter(Boolean);

/** The letters of a word. «lj», «nj» and «dž» of Serbian are one letter each. */
const lettersOf = (word: string, language: string): string[] =>
  language === "sr" ? (word.match(/dž|lj|nj|./giu) ?? []) : Array.from(word);

/**
 * A text as two answers are compared: capital letters, punctuation around words and extra spaces do
 * not count. Serbian is compared in Cyrillic, so an answer in either script is right.
 */
export function plain(text: string, language: string): string {
  const clean = tokens(text).join(" ").toLowerCase().replaceAll("’", "'");
  return language === "sr" ? latinToCyrillic(clean) : clean;
}

/** The word with its article: «la manta», «l’amico». */
export const headword = (word: string, article: string | null) =>
  !article ? word : /['’]$/.test(article) ? `${article}${word}` : `${article} ${word}`;

/**
 * The label of a local variant in a translation, «стоять (в Испании)», as content/tutor/variants.md
 * writes it: a place with a capital letter after «в», «во» or «на».
 */
const PLACE_LABEL = /\((?:в|во|на)\s[^()]*\p{Lu}[^()]*\)/gu;

/**
 * The translations of a word, as they are compared: without the place labels, so a local word and
 * the common word share their translation.
 */
export const variants = (translation: string) =>
  translation
    .replace(PLACE_LABEL, "")
    .split(/[;,]/)
    .map((v) => v.trim().toLowerCase().replaceAll("ё", "е"))
    .filter(Boolean);

/** A word with the parts of its translation, to see whether two words can stand side by side. */
type Ready = Word & { means: Set<string> };

const ready = (word: Word): Ready => ({ ...word, means: new Set(variants(word.translation)) });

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

/** The sentence a task is made from, for the exercises that have one. */
const phrase = (task: WorkoutTask) =>
  task.kind === "gap"
    ? `:${task.before}_${task.after}`
    : task.kind === "sentence"
      ? `:${task.translation}`
      : "";

/**
 * What makes a task about a word another one for the Learner: its exercise, and its sentence when it
 * is made from one.
 */
export const variant = ({ task }: Pick<BuiltTask, "task">, wordId: string) =>
  `${task.kind}:${wordId}${phrase(task)}`;

/** What the Learner reads in a task. Two tasks with the same wording do not follow each other. */
export function wording({ task, wordIds }: Pick<BuiltTask, "task" | "wordIds">): string {
  if (task.kind === "pairs") return `pairs:${[...wordIds].sort().join()}`;
  if (task.kind === "trueFalse") return `trueFalse:${wordIds[0]}:${task.translation}`;
  return variant({ task }, wordIds[0]!);
}

/** What decides which of the words not used yet comes next. */
export interface Mix {
  /** The words with an answer in an earlier session: they are due or learned before. */
  learned: ReadonlySet<string>;
  /** The words of the last lesson, when the session takes it first. */
  lesson?: ReadonlySet<string>;
}

/** The words a session used, the one used longest ago first, once `ids` were used too. */
export const withUsed = (seen: readonly string[], ids: readonly string[]) => [
  ...seen.filter((id) => !ids.includes(id)),
  ...ids,
];

/** The session has used fewer due or learned words than one in three, counting the next word. */
const lacksLearned = (seen: readonly string[], learned: ReadonlySet<string>) =>
  seen.filter((id) => learned.has(id)).length < Math.floor((seen.length + 1) / 3);

/**
 * The words not used yet, the one to take next at the start: in the order of `words`, which is the
 * order of the session. But one word in three is due or learned before, so while the session has used
 * fewer of those, they go ahead. The words of the last lesson come before this rule.
 */
export function unusedWords<W extends { id: string }>(
  words: readonly W[],
  seen: readonly string[],
  { learned, lesson }: Mix,
): W[] {
  const used = new Set(seen);
  const left = words.filter((w) => !used.has(w.id));
  if (!lacksLearned(seen, learned) || left.some((w) => lesson?.has(w.id))) return left;
  // The sort is stable: each of the two parts keeps its order.
  return left.sort((a, b) => Number(learned.has(b.id)) - Number(learned.has(a.id)));
}

/**
 * All the words, the one to take next at the start: the ones not used yet, then the used ones, the
 * one used longest ago first. A word of `spent`, with two mistakes in the session, comes last.
 */
export function inTurn<W extends { id: string }>(
  words: readonly W[],
  seen: readonly string[],
  mix: Mix & { spent: ReadonlySet<string> },
): W[] {
  const at = new Map(seen.map((id, i) => [id, i]));
  const spent = (w: W) => Number(mix.spent.has(w.id));
  const used = words
    .filter((w) => at.has(w.id))
    .sort((a, b) => spent(a) - spent(b) || at.get(a.id)! - at.get(b.id)!);
  return [...unusedWords(words, seen, mix), ...used];
}

/** What one exercise needs to make a task about `target`. */
interface Draft {
  target: Ready;
  number: number;
  /** The two other words of «Найди пары» about `target`, or fewer when the words give no two. */
  partners: (target: Ready) => Ready[];
  queue: readonly Ready[];
  language: string;
  random: () => number;
}

/** A task about these words, each with its own right answer unless `answer` says otherwise. */
const built = (task: WorkoutTask, words: Ready[], answer: Partial<BuiltTask> = {}): BuiltTask => ({
  task,
  wordIds: words.map((w) => w.id),
  right: words.map((w) => w.translation),
  shown: words.map((w) => w.word),
  levels: words.map((w) => w.level),
  ...answer,
});

/** A word that «Найди пары» can ask about. */
const choosable = (w: Ready) => w.level !== "write" && !w.known;

/**
 * The two other words of «Найди пары»: not used yet, in the order of the session. When `target` was
 * used, no word is left that was not: then the ones used longest ago. A word of `spent` comes only
 * beside another one.
 */
function partnersOf(
  target: Ready,
  words: readonly Ready[],
  seen: readonly string[],
  mix: Mix & { spent: ReadonlySet<string> },
): Ready[] {
  if (seen.includes(target.id)) {
    const used = inTurn(words, seen, mix).filter(
      (w) => choosable(w) && (mix.spent.has(target.id) || !mix.spent.has(w.id)),
    );
    return companions(target, used, PAIRS - 1);
  }
  const picked: Ready[] = [];
  while (picked.length < PAIRS - 1) {
    const taken = withUsed(seen, [target.id, ...picked.map((w) => w.id)]);
    const next = unusedWords(words, taken, mix).find(
      (w) => choosable(w) && [target, ...picked].every((other) => apart(other, w)),
    );
    if (!next) break;
    picked.push(next);
  }
  return picked;
}

/**
 * The word that «Найди пары» of words not used yet starts with: the first one it can ask about, so
 * a word at «пишет сам» ahead of it does not block the task. But while the next word is of the last
 * lesson, or is learned before and one in three needs it, only such a word starts it.
 */
function pairsStart(
  words: readonly Ready[],
  seen: readonly string[],
  { learned, lesson }: Mix,
): Ready | undefined {
  const fresh = words.filter((w) => !seen.includes(w.id));
  const [next] = fresh;
  if (!next) return undefined;
  const due = lacksLearned(seen, learned) && learned.has(next.id) ? learned : undefined;
  const first = lesson?.has(next.id) ? lesson : due;
  return fresh.find((w) => choosable(w) && (!first || first.has(w.id)));
}

function pairsTask({ target, number, partners, random }: Draft): BuiltTask | null {
  const others = partners(target);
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

/** «Выбор перевода» or «Верно или нет»: both need a wrong translation to offer. */
function translationTask(
  kind: "choice" | "trueFalse",
  { target, number, queue, random }: Draft,
): BuiltTask | null {
  const wrong = companions(target, shuffled(queue, random), OPTIONS - 1);
  if (wrong.length === 0) return null;
  if (kind === "choice") {
    const options = shuffled(
      [target, ...wrong].map((w) => w.translation),
      random,
    );
    return built({ kind, number, word: target.word, options }, [target]);
  }
  const shown = random() < 0.5 ? target : wrong[0]!;
  return built({ kind, number, word: target.word, translation: shown.translation }, [target]);
}

/** The first words of a meaning: `bank` of `bank (building for money)`. */
export const noun = (meaning: string) => meaning.split(" (")[0]!;

/** Whether `names`, the things that look like one thing, include the thing of `meaning`. */
export const looksLike = (names: readonly string[], meaning: string) =>
  names.some((name) => wholeWord(name, noun(meaning)));

/** The two pictures can be taken one for the other. */
const alike = (a: WordPicture, b: WordPicture) =>
  noun(a.meaning) === noun(b.meaning) ||
  looksLike(a.similar, b.meaning) ||
  looksLike(b.similar, a.meaning);

/** A picture of a task with its word. */
type Shown = { word: Ready; picture: WordPicture & { fileKey: string } };

/** The pictures of a word that can be shown. */
const shownPictures = (word: Ready): Shown[] =>
  (word.pictures ?? []).flatMap((p) =>
    p.fileKey ? [{ word, picture: { ...p, fileKey: p.fileKey } }] : [],
  );

/** The two words share no translation and no meaning, and the two pictures do not look alike. */
const distinct = (a: Shown, b: Shown) =>
  apart(a.word, b.word) &&
  !a.word.pictures!.some((p) => b.word.pictures!.some((q) => p.id === q.id)) &&
  !alike(a.picture, b.picture);

/**
 * `picked` and `count` more of `rest`, each distinct from all the others, or null. It takes the first
 * of `rest` that leaves room for the others, so one picture that fits few does not end the search.
 */
function withMore(picked: Shown[], rest: readonly Shown[], count: number): Shown[] | null {
  if (count === 0) return picked;
  const fit = rest.filter((r) => distinct(picked.at(-1)!, r));
  for (const [i, next] of fit.entries()) {
    const found = withMore([...picked, next], fit.slice(i + 1), count - 1);
    if (found) return found;
  }
  return null;
}

/** «Выберите картинку»: a picture of the word among the pictures of three other words. */
function pictureTask({ target, number, queue, random }: Draft): BuiltTask | null {
  // A word with two pictures shows one of them.
  const right = shuffled(shownPictures(target), random)[0];
  if (!right) return null;
  // No wrong picture shows another meaning of the word, or a thing that looks like one.
  const wrong = shuffled(queue, random)
    .flatMap((word) => shuffled(shownPictures(word), random))
    .filter((w) => !target.pictures!.some((own) => alike(own, w.picture)));
  const found = withMore([right], wrong, PICTURES - 1);
  if (!found) return null;
  const pictures = shuffled(found, random);
  return built(
    {
      kind: "picture",
      number,
      word: target.word,
      // The link of each picture is signed when the task is given.
      pictures: pictures.map((p) => ({ id: p.picture.id, url: "" })),
    },
    [target],
    {
      pictures: pictures.map((p) => ({
        id: p.picture.id,
        wordId: p.word.id,
        fileKey: p.picture.fileKey,
      })),
    },
  );
}

/** «Слово из букв», for a word of one part. */
function lettersTask({ target, number, language, random }: Draft): BuiltTask | null {
  const bare = target.bare.normalize("NFC");
  if (!/^[\p{L}\p{M}'’-]+$/u.test(bare)) return null;
  const letters = lettersOf(bare, language);
  if (letters.length < 2) return null;
  return built(
    { kind: "letters", number, translation: target.translation, letters: mixed(letters, random) },
    [target],
    { accept: [bare] },
  );
}

/** «Пропуск в предложении», for a word that stands in its example as it is in the Dictionary. */
function gapTask({ target, number, queue, random }: Draft): BuiltTask | null {
  const example = target.example?.normalize("NFC");
  if (!example) return null;
  const bare = target.bare.normalize("NFC");
  const found = wholeWord(example, bare);
  if (!found) return null;
  const before = example.slice(0, found.index);
  const after = example.slice(found.index + found[0].length);
  if (tokens(`${before} ${after}`).length === 0) return null;
  const lower = example.toLowerCase();
  const others = shuffled(queue, random).filter((w) => !lower.includes(w.bare.toLowerCase()));
  const wrong = companions(target, others, GAP_OPTIONS - 1);
  if (wrong.length === 0) return null;
  const options = shuffled([bare, ...wrong.map((w) => w.bare)], random);
  const translation = target.exampleTranslation ?? target.translation;
  return built({ kind: "gap", number, before, after, options, translation }, [target], {
    accept: [bare],
    shown: [bare],
  });
}

/**
 * «Собери предложение», for a word whose example has a Russian text to build it from. One block of
 * another word is there to leave out.
 */
function sentenceTask({ target, number, queue, random }: Draft): BuiltTask | null {
  const { example, exampleTranslation: translation } = target;
  if (!example || !translation) return null;
  const parts = tokens(example);
  if (parts.length < SENTENCE_PARTS) return null;
  const inside = new Set(parts.map((p) => p.toLowerCase()));
  const extra = companions(
    target,
    shuffled(queue, random).filter((w) => !/\s/.test(w.bare) && !inside.has(w.bare.toLowerCase())),
    1,
  );
  const blocks = mixed([...parts, ...extra.map((w) => w.bare)], random);
  return built({ kind: "sentence", number, translation, blocks }, [target], {
    right: [translation],
    shown: [example],
    accept: [parts.join(" ")],
  });
}

/** The other words of the Dictionary that share a translation with `target`: each says it too. */
export function synonyms(target: Word, words: readonly Word[]): string[] {
  const own = ready(target);
  return words.filter((w) => w.id !== target.id && !apart(own, ready(w))).map((w) => w.word);
}

/** «Напиши слово». Another word of the Dictionary with the same translation is right too. */
function writeTask({ target, number, queue }: Draft): BuiltTask {
  const accept = queue.filter((w) => w.id === target.id || !apart(target, w)).map((w) => w.word);
  return built({ kind: "write", number, translation: target.translation }, [target], { accept });
}

/** The task of each exercise, or null when the words are not enough for it. */
const MAKERS: Record<WordExercise, (draft: Draft) => BuiltTask | null> = {
  choice: (draft) => translationTask("choice", draft),
  pairs: pairsTask,
  trueFalse: (draft) => translationTask("trueFalse", draft),
  picture: pictureTask,
  letters: lettersTask,
  gap: gapTask,
  sentence: sentenceTask,
  write: writeTask,
};

/**
 * The task about the word of `draft`, or null when no exercise gives one that fits. The exercises of
 * the step come in the order of its groups, the least used first in each. The word gets another
 * exercise than the last time, also of a later group, when it has one. So do the other words of the
 * task.
 */
function taskAbout(
  step: Step,
  draft: Draft,
  asked: readonly Asked[],
  fits: (task: BuiltTask) => boolean,
  only?: string,
): BuiltTask | null {
  const { id, level } = draft.target;
  const fresh = ({ task, wordIds }: BuiltTask) =>
    wordIds.every((word) => asked.findLast((a) => a.wordId === word)?.exercise !== task.kind);
  const times = (test: (a: Asked) => boolean) => asked.filter(test).length;
  const used = (exercise: WordExercise) =>
    [
      times((a) => a.exercise === exercise && a.wordId === id),
      times((a) => a.exercise === exercise),
    ] as const;
  let same: BuiltTask | undefined;
  for (const group of GROUPS[step]) {
    const tasks = group
      .filter((e) => level !== "write" || !CHOOSE.includes(e))
      // «Найди пары» asks about other words too.
      .filter((e) => !only || e !== "pairs")
      .sort((a, b) => {
        const [aWord, aAll] = used(a);
        const [bWord, bAll] = used(b);
        return aWord - bWord || aAll - bAll;
      })
      .flatMap((exercise) => MAKERS[exercise](draft) ?? [])
      .filter(fits);
    const other = tasks.find(fresh);
    if (other) return other;
    same ??= tasks[0];
  }
  return same ?? null;
}

/**
 * The next task of a step, or null when there is no word. It takes a word not used yet (see
 * `unusedWords`). With none left, the words come again, the one used longest ago first and one with
 * two mistakes last. A word is not in two tasks in a row, and the same wording is not either. A word
 * that comes back gets another exercise than the last time. Each of these gives way only when the
 * words give nothing else. With `pairs`, the task is «Найди пары» of words not used yet, when one
 * of them can start it (see `pairsStart`).
 */
export function buildTask({
  words,
  asked,
  previous,
  step,
  language,
  number,
  random = Math.random,
  only,
  lesson,
  seen = asked.reduce<string[]>((ids, a) => withUsed(ids, [a.wordId]), []),
  learned = new Set<string>(),
  spent = new Set<string>(),
  pairs = false,
}: {
  /** The words of the Dictionary, the one to take first at the start. */
  words: readonly Word[];
  /** The words of the answered tasks. */
  asked: readonly Asked[];
  /** The task just answered. */
  previous?: Pick<BuiltTask, "task" | "wordIds">;
  step: Step;
  /** The language of the Profile. */
  language: string;
  number: number;
  random?: () => number;
  /** The one word to ask about; the other words still give the wrong answers. */
  only?: string;
  /** The words of the last lesson, when the session takes it first. */
  lesson?: ReadonlySet<string>;
  /** The words of the given tasks, the one used longest ago first; by default those of `asked`. */
  seen?: readonly string[];
  /** See `Mix`. */
  learned?: ReadonlySet<string>;
  /** The words with two mistakes in the session. */
  spent?: ReadonlySet<string>;
  /** The session needs «Найди пары» to reach its number of words. */
  pairs?: boolean;
}): BuiltTask | null {
  const queue = words.map(ready);
  const asks = queue.filter((w) => !w.known);
  const mix = { learned, spent, ...(lesson && { lesson }) };
  const targets = only ? asks.filter((w) => w.id === only) : inTurn(asks, seen, mix);
  const partners = (target: Ready) => partnersOf(target, asks, seen, mix);
  const draft = { number, queue, partners, language, random };
  const start = pairs && !only ? pairsStart(targets, seen, mix) : undefined;
  if (start) {
    const task = pairsTask({ ...draft, target: start });
    if (task) return task;
  }
  const lastIds = new Set(previous?.wordIds);
  const last = previous && wording(previous);
  // What a task must give, the most first. The next one is for words that cannot give it.
  const wanted: ((t: BuiltTask) => boolean)[] = [
    (t) => t.wordIds.every((id) => !lastIds.has(id)),
    (t) => wording(t) !== last,
    () => true,
  ];
  // A word with two mistakes is asked only when no other word can be.
  for (const some of [false, true]) {
    for (const fits of wanted) {
      for (const target of targets.filter((w) => spent.has(w.id) === some)) {
        const task = taskAbout(step, { ...draft, target }, asked, fits, only);
        if (task) return task;
      }
    }
  }
  return null;
}

/**
 * The tasks about one word that the session has not given: of every exercise about that word alone,
 * with the example of the word and with each of `sentences`. The exercises of the step come first.
 */
export function otherTasks({
  words,
  wordId,
  sentences,
  had,
  step,
  language,
  number,
  random = Math.random,
}: {
  /** The words of the Dictionary, with the Russian of their examples. */
  words: readonly Word[];
  wordId: string;
  sentences: readonly Sentence[];
  /** The `variant` of each word of the tasks the session gave. */
  had: ReadonlySet<string>;
  step: Step;
  language: string;
  number: number;
  random?: () => number;
}): BuiltTask[] {
  const queue = words.map(ready);
  const target = queue.find((w) => w.id === wordId);
  if (!target || target.known) return [];
  const withSentences = [
    target,
    ...sentences.map((s) => ({
      ...target,
      example: s.sentence,
      exampleTranslation: s.translation,
    })),
  ];
  const partners = () => [];
  // Not each step has «Собери предложение»; BUILD adds it.
  return [...new Set([...GROUPS[step].flat(), ...BUILD])]
    .filter((e) => e !== "pairs" && (target.level !== "write" || !CHOOSE.includes(e)))
    .flatMap((e) =>
      (FROM_SENTENCE.includes(e) ? withSentences : [target]).flatMap(
        (w) => MAKERS[e]({ target: w, number, queue, partners, language, random }) ?? [],
      ),
    )
    .filter((t) => !had.has(variant(t, wordId)));
}
