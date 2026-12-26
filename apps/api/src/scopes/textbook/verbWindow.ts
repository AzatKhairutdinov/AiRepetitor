// The window «Спряжение» of a verb of «Словарь»: its ready table by groups of tenses, with each form
// that does not follow the regular model marked (ADR 0046, 0048), and each tense that «Учебник»
// teaches (ADR 0049) with its checked example (ADR 0050). It only reads what the jobs saved.
import { NO_FORM, type SourceEntry, VERB_CREDITS } from "@airepetitor/formats/verbs";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type {
  DictionaryWordForms,
  VerbPersonForm,
  VerbTense,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { dictionaryWord, profile } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { titleKey } from "./dictionary.ts";
import { type Examples, readyTables } from "./readyTables.ts";
import { passedTenses } from "./ruleTenses.ts";
import {
  TABLE_ROWS,
  type TableRow,
  type VerbTable,
  isIrregular,
  regularTable,
} from "./spanishTable.ts";
import { shownExample } from "./verbExamples.ts";

/** The person of each form of a tense, with «usted» and «ustedes» beside another person. */
type Person = Pick<VerbPersonForm, "person" | "note">;

const PERSONS: Person[] = ["yo", "tú", "él / ella", "nosotros", "vosotros", "ellos / ellas"].map(
  (person) => ({ person }),
);
const IMPERATIVE_PERSONS: Person[] = [
  { person: "tú" },
  { person: "él / ella", note: "usted" },
  { person: "nosotros" },
  { person: "vosotros" },
  { person: "ellos / ellas", note: "ustedes" },
];

/** The cards of the window in their groups, each tense with when to use it. */
const GROUPS: { title: string; tenses: [TableRow, string][] }[] = [
  {
    title: "Настоящее и прошедшее",
    tenses: [
      ["present", "что делаю сейчас или обычно"],
      ["perfect", "что уже сделал, и это важно сейчас"],
      ["preterite", "что сделал однажды в прошлом"],
      ["imperfect", "что делал раньше, часто"],
      ["pluperfect", "что случилось ещё раньше"],
    ],
  },
  {
    title: "Будущее и условие",
    tenses: [
      ["future", "что сделаю"],
      ["conditional", "что сделал бы"],
    ],
  },
  {
    title: "Желание и просьба",
    tenses: [
      ["subjunctivePresent", "после «хочу, чтобы…»"],
      ["subjunctiveImperfect", "после «хотел, чтобы…»"],
      ["imperative", "просьба или приказ"],
    ],
  },
];

/** The credits of the sources that the table names, e.g. «wiktionary+freeling» names both. */
const creditsOf = (source: SourceEntry["source"]) =>
  source.split("+").map((name) => VERB_CREDITS[name as keyof typeof VERB_CREDITS]);

/** The forms of a row that exist, each marked when the regular model gives another one. */
function shownForms(table: VerbTable, regular: VerbTable | undefined, row: TableRow) {
  return table[row].flatMap((form, i) => {
    if (form === null || form === NO_FORM) return [];
    const irregular = isIrregular(regular, row, i, form);
    return [{ i, shown: { form, ...(irregular ? { irregular } : {}) } }];
  });
}

function tense(
  table: VerbTable,
  regular: VerbTable | undefined,
  passed: ReadonlySet<TableRow>,
  examples: Examples,
  [row, use]: [TableRow, string],
): VerbTense {
  const persons = row === "imperative" ? IMPERATIVE_PERSONS : PERSONS;
  const example = passed.has(row) ? shownExample(table, row, examples[row]) : undefined;
  return {
    name: TABLE_ROWS[row].name,
    use,
    ...(passed.has(row) ? { passed: true } : {}),
    ...(example ? { example } : {}),
    forms: shownForms(table, regular, row).map(({ i, shown }) => ({ ...persons[i]!, ...shown })),
  };
}

/**
 * The forms of a word of the Profile's Dictionary. Null when the Profile is not this Learner's, the
 * word is not a verb of it, or the verb has no ready table.
 */
export async function getDictionaryWordForms(
  env: Env,
  userId: string,
  profileId: string,
  wordId: string,
): Promise<DictionaryWordForms | null> {
  const [word] = await drizzle(env.DB)
    .select({
      language: profile.language,
      word: dictionaryWord.word,
      key: dictionaryWord.wordKey,
      translation: dictionaryWord.translation,
      partOfSpeech: dictionaryWord.partOfSpeech,
    })
    .from(dictionaryWord)
    .innerJoin(profile, eq(profile.id, dictionaryWord.profileId))
    .where(
      and(eq(dictionaryWord.id, wordId), eq(profile.id, profileId), eq(profile.userId, userId)),
    );
  if (word?.partOfSpeech !== "verb") return null;
  const tables = await readyTables(env, word.language, [word.key]);
  const ready = tables(word.key, titleKey(word.translation));
  if (!ready) return null;
  const { table, source, examples } = ready;
  const regular = regularTable(word.key);
  const [gerund] = shownForms(table, regular, "gerund");
  const [participle] = shownForms(table, regular, "participle");
  const passed = await passedTenses(env, profileId);
  return {
    verb: word.word,
    translation: word.translation,
    ...(gerund ? { gerund: gerund.shown } : {}),
    ...(participle ? { participle: participle.shown } : {}),
    groups: GROUPS.map(({ title, tenses }) => ({
      title,
      tenses: tenses.map((row) => tense(table, regular, passed, examples, row)),
    })),
    credits: creditsOf(source),
  };
}
