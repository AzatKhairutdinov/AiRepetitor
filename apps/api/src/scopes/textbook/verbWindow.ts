// The window «Спряжение» of a verb of «Словарь»: its ready table, with each form that does not
// follow the regular model marked (ADR 0046, 0048), and each tense that «Учебник» teaches (ADR 0049)
// marked, with its checked example (ADR 0050). A Spanish verb has tables by person in groups of
// tenses, an English one a row of forms and a card for each tense (ADR 0051). French, German,
// Italian, Portuguese and Turkish take the first shape, Japanese and Korean the second (ADR 0052). It
// only reads what the jobs saved.
import { NO_FORM, VERB_CREDITS } from "@airepetitor/formats/verbs";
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
import {
  CARDS,
  type EnglishTable,
  ROW_FORMS,
  type RowForm,
  regularTable as regularEnglishTable,
  rowForm,
} from "./englishTable.ts";
import {
  PERSON_GROUPS,
  PERSON_RULES,
  type PersonCode,
  type PersonTable,
  regularTable as regularPersonTable,
} from "./personTable.ts";
import { type Examples, readyTables } from "./readyTables.ts";
import { ROW_RULES, type RowCode, type RowTable, regularRows } from "./rowTable.ts";
import { passedTenses } from "./ruleTenses.ts";
import {
  TABLE_ROWS,
  type TableRow,
  type VerbTable,
  isIrregular,
  regularTable,
} from "./spanishTable.ts";
import { shownExample } from "./verbExamples.ts";
import type { VerbLanguageCode } from "./verbLanguages.ts";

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

/**
 * The credits of the sources that the table names, e.g. «wiktionary+freeling» names both. A source
 * with no credit asks for none on the screen.
 */
const creditsOf = (source: string) =>
  source.split("+").flatMap((name) => VERB_CREDITS[name as keyof typeof VERB_CREDITS] ?? []);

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
  passed: ReadonlySet<string>,
  examples: Examples,
  [row, use]: [TableRow, string],
): VerbTense {
  const persons = row === "imperative" ? IMPERATIVE_PERSONS : PERSONS;
  const example = passed.has(row) ? shownExample("es", table, row, examples[row]) : undefined;
  return {
    name: TABLE_ROWS[row].name,
    use,
    ...(passed.has(row) ? { passed: true } : {}),
    ...(example ? { example } : {}),
    forms: shownForms(table, regular, row).map(({ i, shown }) => ({ ...persons[i]!, ...shown })),
  };
}

/** The tables by person of a Spanish verb. */
function spanishWindow(
  verb: string,
  table: VerbTable,
  passed: ReadonlySet<string>,
  examples: Examples,
) {
  const regular = regularTable(verb);
  const [gerund] = shownForms(table, regular, "gerund");
  const [participle] = shownForms(table, regular, "participle");
  return {
    ...(gerund ? { gerund: gerund.shown } : {}),
    ...(participle ? { participle: participle.shown } : {}),
    groups: GROUPS.map(({ title, tenses }) => ({
      title,
      tenses: tenses.map((row) => tense(table, regular, passed, examples, row)),
    })),
  };
}

/** The row of forms of an English verb and the cards of the tenses that it has. */
function englishWindow(
  verb: string,
  table: EnglishTable,
  passed: ReadonlySet<string>,
  examples: Examples,
) {
  const regular = regularEnglishTable(verb);
  return {
    groups: [],
    row: (Object.keys(ROW_FORMS) as RowForm[]).flatMap((form) => {
      const shown = rowForm(table, regular, form);
      return shown ? [{ ...shown, note: ROW_FORMS[form].note }] : [];
    }),
    cards: (Object.entries(CARDS) as [keyof typeof CARDS, string][]).flatMap(([row, name]) => {
      // A tense that the verb has no form of has no card, as «beware» in the past.
      if (table[row].every((form) => form === NO_FORM)) return [];
      const example = shownExample("en", table, row, examples[row]);
      return [
        { name, ...(passed.has(row) ? { passed: true } : {}), ...(example ? { example } : {}) },
      ];
    }),
  };
}

/** A form of a row, marked when the regular model has another one; none when it does not exist. */
function markedForm(form: string | null | undefined, regular: string | null | undefined) {
  if (form === null || form === undefined || form === NO_FORM) return undefined;
  return { form, ...(regular && regular !== form ? { irregular: true } : {}) };
}

/** The tables by person of a verb of another language than Spanish. */
function personWindow(
  language: PersonCode,
  verb: string,
  table: PersonTable,
  passed: ReadonlySet<string>,
  examples: Examples,
) {
  const regular = regularPersonTable(language, verb, table);
  const rules = PERSON_RULES[language];
  const tenseOf = (row: string, name: string, use: string): VerbTense[] => {
    const cells = row === "imperative" ? rules.imperative : rules.persons;
    const forms = table[row]!.flatMap((form, i) => {
      const shown = markedForm(form, regular?.[row]?.[i]);
      return shown ? [{ person: cells[i]!, ...shown }] : [];
    });
    // A tense that the verb has no form of is not shown.
    if (!forms.length) return [];
    const isPassed = passed.has(row);
    const example = isPassed ? shownExample(language, table, row, examples[row]) : undefined;
    return [
      { name, use, ...(isPassed ? { passed: true } : {}), ...(example ? { example } : {}), forms },
    ];
  };
  return {
    head: rules.head.flatMap(([label, row]) => {
      const form = markedForm(table[row]?.[0], regular?.[row]?.[0]);
      return form ? [{ ...(label ? { label } : {}), form }] : [];
    }),
    groups: PERSON_GROUPS.flatMap((title, group) => {
      const tenses = rules.tenses.flatMap(([row, name, use, of]) =>
        of === group ? tenseOf(row, name, use) : [],
      );
      return tenses.length ? [{ title, tenses }] : [];
    }),
  };
}

/** The row of forms of a Japanese or Korean verb and its cards. */
function rowsWindow(
  language: RowCode,
  verb: string,
  table: RowTable,
  passed: ReadonlySet<string>,
  examples: Examples,
) {
  const regular = regularRows(language, verb, table);
  return {
    groups: [],
    row: Object.entries(ROW_RULES[language].row).flatMap(([row, note]) => {
      const shown = markedForm(table[row]?.[0], regular[row]?.[0]);
      return shown ? [{ ...shown, note }] : [];
    }),
    cards: Object.entries(ROW_RULES[language].cards).flatMap(([row, name]) => {
      if (table[row]!.every((form) => form === NO_FORM)) return [];
      const example = shownExample(language, table, row, examples[row]);
      return [
        { name, ...(passed.has(row) ? { passed: true } : {}), ...(example ? { example } : {}) },
      ];
    }),
  };
}

/** What the window shows of a table, by the language. */
function windowOf(
  language: VerbLanguageCode,
  verb: string,
  table: unknown,
  passed: ReadonlySet<string>,
  examples: Examples,
) {
  switch (language) {
    case "es":
      return spanishWindow(verb, table as VerbTable, passed, examples);
    case "en":
      return englishWindow(verb, table as EnglishTable, passed, examples);
    case "ja":
    case "ko":
      return rowsWindow(language, verb, table as RowTable, passed, examples);
    default:
      return personWindow(language, verb, table as PersonTable, passed, examples);
  }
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
  const passed = await passedTenses(env, profileId);
  return {
    verb: word.word,
    translation: word.translation,
    // Only a language with verb tables has a ready one.
    ...windowOf(word.language as VerbLanguageCode, word.key, table, passed, examples),
    credits: creditsOf(source),
  };
}
