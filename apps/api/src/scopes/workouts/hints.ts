// The lines of «Подсказка» and of the explanation of a wrong answer. A rule task brings its own
// lines. For a task about words code builds them from the data of «Словарь», so no model is called.
// A hint does not give the whole answer.
import type { AnswerRequest, Note } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { partOf } from "./parts.ts";
import { type BuiltTask, type Word, lettersOf, plain, tokens } from "./tasks.ts";

const firstLetter = (word: string, language: string): Note => ({
  text: "Первая буква:",
  target: lettersOf(word, language)[0]!,
});

const grammar = ({ article, preposition }: Word): Note[] => [
  ...(article ? [{ text: "Артикль:", target: article }] : []),
  ...(preposition ? [{ text: "Предлог:", target: preposition }] : []),
];

/** The hint of a task. `words` are the words of the Dictionary. */
export function hint(
  { task, wordIds, right, shown, accept = [], rule }: BuiltTask,
  words: readonly Word[],
  language: string,
): Note[] {
  if (rule) return [{ text: rule.hint }];
  if (task.kind === "pairs")
    return [{ text: `Одна пара уже есть: «${right[0]}» — это`, target: shown[0]! }];
  if (task.kind === "sentence")
    return [{ text: "Предложение начинается так:", target: tokens(accept[0]!)[0]! }];
  const word = words.find((w) => w.id === wordIds[0]);
  // A deleted Material can take the word away while its task is on the screen.
  if (!word) return [{ text: "Для этого задания подсказки нет. Можно открыть ответ." }];
  if (task.kind === "letters") return [firstLetter(accept[0]!, language), ...grammar(word)];
  if (task.kind === "gap")
    return task.translation === word.translation
      ? [firstLetter(accept[0]!, language)]
      : [{ text: `Пропущено слово со значением «${word.translation}».` }];
  if (task.kind === "write") {
    const count = lettersOf(word.bare.replace(/\s/g, ""), language).length;
    return [
      firstLetter(word.bare, language),
      { text: `Букв в слове: ${count}.` },
      ...grammar(word),
    ];
  }
  if (word.example) return [{ text: "Слово в предложении:", target: word.example }];
  return [{ text: `Это слово из темы «${word.topic}».` }];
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
