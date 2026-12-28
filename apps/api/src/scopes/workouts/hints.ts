// The lines of «Подсказка» and of the explanation of a wrong answer. A rule task brings its own
// lines. For a task about words code builds them from the data of «Словарь», the texts written ahead
// about the word (wordHelp.ts) and its stored sentences, so no model is called. A hint does not give
// the whole answer: for a word to build, to write, to say or to put into a gap it names a word with
// the same root, never the word or one almost like it. With no such word these tasks have no hint.
import type { AnswerRequest, Note } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { wholeWord } from "../../shared/wholeWord.ts";
import { partOf } from "./parts.ts";
import {
  type BuiltTask,
  type Description,
  type Link,
  type Sentence,
  type Word,
  type WordHelp,
  plain,
  tokens,
} from "./tasks.ts";

const grammar = ({ article, preposition }: Word): Note[] => [
  ...(article ? [{ text: "Артикль:", target: article }] : []),
  ...(preposition ? [{ text: "Предлог:", target: preposition }] : []),
];

const inSentence = (sentence: string): Note => ({
  text: "Слово в предложении:",
  target: sentence,
});

/** The topic of a word as a line; a word in «Разобрать» has none. */
const fromTopic = ({ topic }: Word): Note[] =>
  topic ? [{ text: `Это слово из темы «${topic}».` }] : [];

/** A description as a line: the screen keeps its Russian closed. */
const described = ({ text, translation }: Description, lead = ""): Note => ({
  text: lead,
  target: text,
  translation,
});

/** The line that names a word with the same root. */
function sameRoot({ language, word }: Link): Note {
  if (language === "learned") return { text: "От слова", target: word };
  if (language === "ru") return { text: `Тот же корень, что в русском «${word}»` };
  return { text: `Тот же корень, что в английском ${word}` };
}

/**
 * The lines for a word that the Learner builds, writes or says from its Russian: the word with the
 * same root, then the article and the preposition. With no such word there are none.
 */
const toWrite = (word: Word, link?: Link): Note[] =>
  link ? [sameRoot(link), ...grammar(word)] : [];

/** The words of a text as beginnings are compared. An elided article is a word of its own. */
const beginnings = (text: string, language: string) => plain(text, language).split(/[ ']/);

/**
 * Whether a word of `text` begins as a word of `word` does, so that it gives the word away: the
 * same beginning has 4 letters or more and covers half of the word of `word` or more.
 */
export function sharesBeginning(text: string, word: string, language: string): boolean {
  const own = beginnings(word, language);
  return beginnings(text, language).some((other) =>
    own.some((part) => {
      let length = 0;
      while (length < part.length && other[length] === part[length]) length++;
      return length >= 4 && length * 2 >= part.length;
    }),
  );
}

/** `text` with a blank in each place where `word` stands as a whole word. */
function blanked(text: string, word: string): string {
  const found = wholeWord(text, word);
  if (!found) return text;
  const rest = text.slice(found.index + found[0].length);
  return `${text.slice(0, found.index)}___${blanked(rest, word)}`;
}

/**
 * A hint that does not name the word: a sentence with a blank in its place, else its topic if it
 * has one. The sentence is the example of the word or one of `sentences`. A sentence that keeps a
 * word with the same beginning is not shown.
 */
function byMeaning(word: Word, sentences: readonly Sentence[], language: string): Note[] {
  const found = [word.example, ...sentences.map((s) => s.sentence)]
    .flatMap((text) =>
      text && wholeWord(text, word.bare) ? [blanked(text.normalize("NFC"), word.bare)] : [],
    )
    .find((text) => !sharesBeginning(text, word.bare, language));
  return found ? [inSentence(found)] : fromTopic(word);
}

const NO_HINT: Note = { text: "Для этого задания подсказки нет. Можно открыть ответ." };

/**
 * The hint of a task. `words` are the words of the Dictionary, `sentences` the stored ones of the
 * first word of the task, `help` what is written ahead about the words of the task. The hint of a
 * reply task is its question in Russian.
 */
export function hint(
  built: BuiltTask,
  words: readonly Word[],
  language: string,
  sentences: readonly Sentence[],
  help: ReadonlyMap<string, WordHelp>,
): Note[] {
  const { wordIds, rule, reply } = built;
  if (rule) return [{ text: rule.hint }];
  if (reply) return [{ text: reply.translation }];
  const word = words.find((w) => w.id === wordIds[0]);
  // A deleted Material can take the word away while its task is on the screen.
  if (!word) return [NO_HINT];
  const lines = wordHint(word, built, language, sentences, help);
  return lines.length > 0 ? lines : [NO_HINT];
}

/** The lines about one word; none when nothing is known that leads to it. */
function wordHint(
  word: Word,
  { task, wordIds }: BuiltTask,
  language: string,
  sentences: readonly Sentence[],
  help: ReadonlyMap<string, WordHelp>,
): Note[] {
  const { link } = help.get(word.id) ?? {};
  if (task.kind === "pairs") {
    // Any of the words can be the hard one, so the line does not name the word it describes.
    const [first] = wordIds.flatMap((id) => help.get(id)?.description ?? []);
    return first
      ? [described(first, "Описание одного из слов:")]
      : byMeaning(word, sentences, language);
  }
  // The word is on the screen, so its example can stand as it is.
  if (task.kind === "choice" || task.kind === "trueFalse" || task.kind === "picture")
    return word.example ? [inSentence(word.example)] : fromTopic(word);
  // A translation to say is on the screen in Russian: nothing that says its meaning again helps.
  if (task.kind === "letters" || task.kind === "write" || task.kind === "speak")
    return toWrite(word, link);
  // «Собери предложение» has no hint: each of its words is a part of the answer.
  return task.kind === "gap" && link ? [sameRoot(link)] : [];
}

/** «„простыня“ — это la sábana»: what the text the Learner gave means. */
const means = (translation: string, target: string): Note => ({
  text: `«${translation}» — это`,
  target,
});

/** What is wrong with a written word. */
function written(
  word: Word | undefined,
  text: string,
  words: readonly Word[],
  language: string,
): Note {
  const given = plain(text, language);
  if (word?.article) {
    const bare = plain(word.bare, language);
    if (given === bare) return { text: "Не хватает артикля:", target: word.article };
    if (given.endsWith(` ${bare}`)) return { text: "Здесь нужен артикль:", target: word.article };
  }
  const other = words.find(
    (w) => plain(w.word, language) === given || plain(w.bare, language) === given,
  );
  return other ? means(other.translation, other.word) : { text: "Проверьте буквы." };
}

/**
 * The words of a wrong answer that alone are wrong, as the Learner typed them: in «Напишите слово»,
 * one word in the place of the article, before the right word. Undefined when anything else is wrong.
 */
export function wrongWords(
  { task, wordIds }: BuiltTask,
  { text = "", showAnswer }: AnswerRequest,
  words: readonly Word[],
  language: string,
): string | undefined {
  if (task.kind !== "write" || showAnswer) return undefined;
  const word = words.find((w) => w.id === wordIds[0]);
  if (!word?.article) return undefined;
  if (!plain(text, language).endsWith(` ${plain(word.bare, language)}`)) return undefined;
  const typed = text.split(/\s+/).filter((part) => tokens(part).length > 0);
  return typed.length === tokens(word.bare).length + 1 ? typed[0] : undefined;
}

/** The words that had to change and that a part of a sentence does not have. */
function leftOut(
  { task, accept = [] }: BuiltTask,
  { text = "", showAnswer }: AnswerRequest,
  language: string,
): Note[] {
  if (task.kind !== "change" || showAnswer) return [];
  const { missing = [] } = partOf(task.sentence, accept, text, language) ?? {};
  return missing.length > 0 ? [{ text: "Не хватает:", target: missing.join(", ") }] : [];
}

/** Why an answer is wrong: one line or more. `words` are the words of the Dictionary. */
export function explanation(
  built: BuiltTask,
  answer: AnswerRequest,
  words: readonly Word[],
  language: string,
): Note[] {
  const { task, wordIds, right, shown, accept = [], rule } = built;
  if (rule) return [...leftOut(built, answer, language), { text: rule.explanation }];
  const word = words.find((w) => w.id === wordIds[0]);
  const again: Note = { text: "Прочитайте слово и перевод ещё раз." };
  if (answer.showAnswer)
    return word?.example ? [{ text: "Пример:", target: word.example }] : [again];
  const owner = (translation?: string) => words.find((w) => w.translation === translation);
  if (task.kind === "choice") {
    const chosen = owner(answer.choice);
    return [chosen ? means(chosen.translation, chosen.word) : again];
  }
  if (task.kind === "picture") {
    const shownBy = built.pictures!.find((p) => p.id === answer.choice)?.wordId;
    const chosen = words.find((w) => w.id === shownBy);
    return [chosen ? means(chosen.translation, chosen.word) : again];
  }
  if (task.kind === "trueFalse") {
    if (task.translation === right[0])
      return [{ text: `Да, «${task.translation}» — это перевод`, target: task.word }];
    const other = owner(task.translation);
    return [other ? means(other.translation, other.word) : again];
  }
  if (task.kind === "pairs") {
    const lines = right.flatMap((translation, i) => {
      const given = answer.pairs?.[i];
      const at = right.indexOf(given ?? "");
      return given === translation || at < 0 ? [] : [means(given!, shown[at]!)];
    });
    return lines.length > 0 ? lines : [again];
  }
  if (task.kind === "gap") {
    const chosen = words.find((w) => w.bare.normalize("NFC") === answer.choice);
    return [chosen ? means(chosen.translation, chosen.bare) : again];
  }
  if (task.kind === "sentence") {
    const parts = new Set(tokens(accept[0]!).map((p) => plain(p, language)));
    const extra = tokens(answer.text ?? "").find((p) => !parts.has(plain(p, language)));
    return [extra ? { text: "Лишнее слово:", target: extra } : { text: "Проверьте порядок слов." }];
  }
  if (task.kind === "write") return [written(word, answer.text ?? "", words, language)];
  const spelled = plain(answer.text ?? "", language);
  const other = words.find((w) => plain(w.bare, language) === spelled);
  return [other ? means(other.translation, other.word) : { text: "Проверьте буквы и их порядок." }];
}
