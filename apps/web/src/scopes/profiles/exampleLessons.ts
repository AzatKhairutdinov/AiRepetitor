// The lesson of «Посмотреть пример», the topic «В кафе», in each language that the entry offers. It
// is written here, so the example opens at once and asks the server for nothing.
import type {
  DigestExample,
  DigestWord,
  LanguageCode,
} from "../../../../../libs/contract/src/client/api.schemas.ts";

export interface ExampleLesson {
  words: DigestWord[];
  rule: { heading: string; example: DigestExample };
  /** A sentence with one gap: the text before and after it, and what can go in. */
  task: {
    before: string;
    after: string;
    answer: string;
    /** In the order of the screen, mixed by hand: the right one does not always lead. */
    choices: string[];
  };
}

const POLITE = "Вежливая просьба";
const A_COFFEE = "Я бы хотел(а) кофе, пожалуйста.";

export const EXAMPLE_LESSONS: Partial<Record<LanguageCode, ExampleLesson>> = {
  es: {
    words: [
      { word: "el café", translation: "кофе" },
      { word: "el té", translation: "чай" },
      { word: "el agua", translation: "вода" },
      { word: "la cuenta", translation: "счёт" },
      { word: "la carta", translation: "меню" },
    ],
    rule: {
      heading: POLITE,
      example: { target: "Quería un café, por favor.", translation: A_COFFEE },
    },
    task: {
      before: "",
      after: " un té, por favor.",
      answer: "Quería",
      choices: ["Querías", "Quería", "Quieren"],
    },
  },
  en: {
    words: [
      { word: "coffee", translation: "кофе" },
      { word: "tea", translation: "чай" },
      { word: "water", translation: "вода" },
      { word: "bill", translation: "счёт" },
      { word: "menu", translation: "меню" },
    ],
    rule: {
      heading: POLITE,
      example: { target: "I'd like a coffee, please.", translation: A_COFFEE },
    },
    task: {
      before: "I'd ",
      after: " a tea, please.",
      answer: "like",
      choices: ["likes", "liking", "like"],
    },
  },
  sr: {
    words: [
      { word: "kafa", translation: "кофе" },
      { word: "čaj", translation: "чай" },
      { word: "voda", translation: "вода" },
      { word: "račun", translation: "счёт" },
      { word: "jelovnik", translation: "меню" },
    ],
    rule: {
      heading: "В просьбе kafa меняется на kafu",
      example: { target: "Jednu kafu, molim vas.", translation: "Один кофе, пожалуйста." },
    },
    task: {
      before: "Jednu ",
      after: ", molim vas.",
      answer: "kafu",
      choices: ["kafa", "kafu", "kafe"],
    },
  },
  fr: {
    words: [
      { word: "le café", translation: "кофе" },
      { word: "le thé", translation: "чай" },
      { word: "l'eau", translation: "вода" },
      { word: "l'addition", translation: "счёт" },
      { word: "la carte", translation: "меню" },
    ],
    rule: {
      heading: POLITE,
      example: { target: "Je voudrais un café, s'il vous plaît.", translation: A_COFFEE },
    },
    task: {
      before: "Je ",
      after: " un thé, s'il vous plaît.",
      answer: "voudrais",
      choices: ["voudrait", "voudrions", "voudrais"],
    },
  },
  de: {
    words: [
      { word: "der Kaffee", translation: "кофе" },
      { word: "der Tee", translation: "чай" },
      { word: "das Wasser", translation: "вода" },
      { word: "die Rechnung", translation: "счёт" },
      { word: "die Speisekarte", translation: "меню" },
    ],
    rule: {
      heading: POLITE,
      example: { target: "Ich möchte einen Kaffee, bitte.", translation: A_COFFEE },
    },
    task: {
      before: "Ich ",
      after: " einen Tee, bitte.",
      answer: "möchte",
      choices: ["möchtest", "möchte", "möchten"],
    },
  },
};
