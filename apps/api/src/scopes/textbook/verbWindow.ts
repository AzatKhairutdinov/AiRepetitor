// The window «Спряжение» of a verb of «Словарь»: its ready table, with each form that does not
// follow the regular model marked (ADR 0050, 0052), and each tense that «Учебник» teaches (ADR 0053)
// marked, with its checked example (ADR 0054). A Spanish or Serbian verb has tables by person in groups
// of tenses (ADR 0057), an English one a row of forms and a card for each tense (ADR 0055). French and German take
// the first shape (ADR 0056). It only reads what the jobs saved.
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
  isIrregular as isPersonIrregular,
  regularTable as regularPersonTable,
} from "./personTable.ts";
import { type Examples, readyTables } from "./readyTables.ts";
import { passedTenses } from "./ruleTenses.ts";
import { serbianRegularTable } from "./serbianTable.ts";
import { type TableRow, isIrregular, regularTable } from "./spanishTable.ts";
import { shownExample } from "./verbExamples.ts";
import { type Forms, VERB_LANGUAGES, type VerbLanguageCode } from "./verbLanguages.ts";

/** The person of each form of a tense, with «usted» and «ustedes» beside another person. */
type Person = Pick<VerbPersonForm, "person" | "note">;

const persons = (...names: string[]): Person[] => names.map((person) => ({ person }));

interface Window {
  /** The table that the verb has when it follows the rule; none for a verb with no rule. */
  regular: (verb: string, table: Forms) => Forms | undefined;
  persons: Person[];
  imperative: Person[];
  /** The cards of the window in their groups, each tense with when to use it. */
  groups: { title: string; tenses: [TableRow, string][] }[];
}

const SPANISH_GROUPS: Window["groups"] = [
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

/** The languages with a regular model of their own; French and German share one (ADR 0056). */
type PersonLanguage = Exclude<VerbLanguageCode, "en" | PersonCode>;

const WINDOWS: Record<PersonLanguage, Window> = {
  es: {
    regular: (verb) => regularTable(verb),
    persons: persons("yo", "tú", "él / ella", "nosotros", "vosotros", "ellos / ellas"),
    imperative: [
      { person: "tú" },
      { person: "él / ella", note: "usted" },
      { person: "nosotros" },
      { person: "vosotros" },
      { person: "ellos / ellas", note: "ustedes" },
    ],
    groups: SPANISH_GROUPS,
  },
  sr: {
    regular: (verb, table) => serbianRegularTable(verb, table),
    persons: persons("ja", "ti", "on / ona", "mi", "vi", "oni / one"),
    imperative: persons("ti", "mi", "vi"),
    groups: [
      {
        title: "Главные времена",
        tenses: [
          ["present", "что делаю сейчас или обычно"],
          ["perfect", "что делал; мужской / женский род"],
          ["future", "что буду делать"],
        ],
      },
      {
        title: "Условие и просьба",
        tenses: [
          ["conditional", "что делал бы; мужской / женский род"],
          ["imperative", "просьба или приказ"],
        ],
      },
    ],
  },
};

/**
 * The credits of the sources that the table names, e.g. «wiktionary+freeling» names both. A source
 * with no credit asks for none on the screen, and a table of the rule names no source.
 */
const creditsOf = (source: string) =>
  source.split("+").flatMap((name) => VERB_CREDITS[name as keyof typeof VERB_CREDITS] ?? []);

/** The forms of a row that exist, each marked when the regular model gives another one. */
function shownForms(table: Forms, regular: Forms | undefined, row: TableRow) {
  return (table[row] ?? []).flatMap((form, i) => {
    if (form === null || form === NO_FORM) return [];
    const irregular = isIrregular(regular, row, i, form);
    return [{ i, shown: { form, ...(irregular ? { irregular } : {}) } }];
  });
}

/** The tables by person of a Spanish or Serbian verb. */
function personWindow(
  language: PersonLanguage,
  verb: string,
  table: Forms,
  passed: ReadonlySet<string>,
  examples: Examples,
) {
  const window = WINDOWS[language];
  const regular = window.regular(verb, table);
  const tense = ([row, use]: [TableRow, string]): VerbTense => {
    const names = row === "imperative" ? window.imperative : window.persons;
    const example = passed.has(row) ? shownExample(language, table, row, examples[row]) : undefined;
    return {
      name: VERB_LANGUAGES[language].cards[row]!,
      use,
      ...(passed.has(row) ? { passed: true } : {}),
      ...(example ? { example } : {}),
      forms: shownForms(table, regular, row).map(({ i, shown }) => ({ ...names[i]!, ...shown })),
    };
  };
  const [gerund] = shownForms(table, regular, "gerund");
  const [participle] = shownForms(table, regular, "participle");
  return {
    ...(gerund ? { gerund: gerund.shown } : {}),
    ...(participle ? { participle: participle.shown } : {}),
    groups: window.groups.map(({ title, tenses }) => ({ title, tenses: tenses.map(tense) })),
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

/** A form of a row, marked when it is irregular; none when it does not exist. */
function markedForm(regular: PersonTable | undefined, table: PersonTable, row: string, i: number) {
  const form = table[row]?.[i];
  if (form === null || form === undefined || form === NO_FORM) return undefined;
  return { form, ...(isPersonIrregular(regular, row, i, form) ? { irregular: true } : {}) };
}

/** The tables by person of a French or German verb. */
function rowsWindow(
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
    const forms = table[row]!.flatMap((_, i) => {
      const shown = markedForm(regular, table, row, i);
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
      const form = markedForm(regular, table, row, 0);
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

/** What the window shows of a table, by the language. */
function windowOf(
  language: VerbLanguageCode,
  verb: string,
  table: Forms,
  passed: ReadonlySet<string>,
  examples: Examples,
) {
  switch (language) {
    case "en":
      return englishWindow(verb, table as EnglishTable, passed, examples);
    case "fr":
    case "de":
      return rowsWindow(language, verb, table as PersonTable, passed, examples);
    default:
      return personWindow(language, verb, table, passed, examples);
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
  // A table is ready only in a language that has verb tables.
  const language = word.language as VerbLanguageCode;
  const tables = await readyTables(env, language, [word.key]);
  const ready = tables(word.key, titleKey(word.translation));
  if (!ready) return null;
  const { table, source, pair, examples } = ready;
  const passed = await passedTenses(env, profileId);
  return {
    verb: word.word,
    translation: word.translation,
    ...(pair ? { pair } : {}),
    ...windowOf(language, word.key, table, passed, examples),
    credits: creditsOf(source),
  };
}
