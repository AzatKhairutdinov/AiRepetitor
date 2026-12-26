// A made-up draft of «Конспект» of the size of a real one, with four known faults, for the tests of
// the narrow fix (ADR 0048). No real lesson stands here.
import type {
  DigestBlock,
  LessonWordAnswer,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { wordList } from "./digest.ts";

const cell = (text: string) => ({ segments: [{ text, changed: false }] });

/** A rule of the present tense of one regular verb: its stem, its endings and what it says. */
const rule = (
  id: string,
  stem: string,
  [you, she, we]: [string, string, string],
  meaning: string,
  place: [spanish: string, russian: string],
): DigestBlock => {
  const forms = [
    ["yo", `${stem}o`, "Я"],
    ["tú", `${stem}${you}`, "Ты"],
    ["ella", `${stem}${she}`, "Она"],
    ["nosotros", `${stem}${we}`, "Мы"],
  ] as const;
  return {
    id,
    title: `Как сказать «${meaning}»`,
    rules: [
      `Так говорят, когда хотят сказать «${meaning}» о себе и о других.`,
      "Окончание глагола сразу показывает, кто это делает сейчас или обычно.",
      "Поэтому местоимение в испанской фразе часто можно не называть совсем.",
    ],
    view: {
      kind: "table",
      table: {
        columns: ["Кто", "Форма"],
        rows: forms.map(([who, form]) => [cell(who), cell(form)]),
      },
      formulas: [
        {
          parts: [
            { text: stem, changed: false },
            { text: "o", changed: true },
          ],
          result: `${stem}o`,
        },
      ],
    },
    examples: [
      ...forms.map(([who, form, russian]) => ({
        target: `Hoy ${who} ${form} en ${place[0]}.`,
        translation: `Сегодня ${russian.toLowerCase()} это делает в ${place[1]}.`,
        marked: [form],
      })),
      ...forms.slice(0, 2).map(([who, form, russian]) => ({
        target: `¿Cuándo ${form} ${who} con Ana?`,
        translation: `Когда ${russian.toLowerCase()} это делает вместе с Аной?`,
        marked: [form],
      })),
    ],
  };
};

const AR: [string, string, string] = ["as", "a", "amos"];
const ER: [string, string, string] = ["es", "e", "emos"];
const IR: [string, string, string] = ["es", "e", "imos"];

const blocks = [
  rule("b1", "habl", AR, "говорить", ["casa", "доме"]),
  rule("b2", "com", ER, "есть", ["la cocina", "кухне"]),
  rule("b3", "viv", IR, "жить", ["Madrid", "Мадриде"]),
  rule("b4", "tom", AR, "брать", ["el bar", "баре"]),
  rule("b5", "beb", ER, "пить", ["el parque", "парке"]),
  rule("b6", "escrib", IR, "писать", ["la oficina", "офисе"]),
  rule("b7", "cant", AR, "петь", ["el teatro", "театре"]),
  rule("b8", "aprend", ER, "учить", ["la escuela", "школе"]),
];

const NOUNS: [string, string][] = [
  ["la mesa", "стол"],
  ["la silla", "стул"],
  ["la cama", "кровать"],
  ["la puerta", "дверь"],
  ["la ventana", "окно"],
  ["el armario", "шкаф"],
  ["la lámpara", "лампа"],
  ["el espejo", "зеркало"],
  ["la alfombra", "ковёр"],
  ["la cortina", "штора"],
  ["la almohada", "подушка"],
  ["la manta", "одеяло"],
  ["el reloj", "часы"],
  ["la llave", "ключ"],
  ["el vaso", "стакан"],
  ["la taza", "чашка"],
  ["el plato", "тарелка"],
  ["la cuchara", "ложка"],
  ["el tenedor", "вилка"],
  ["el cuchillo", "нож"],
  ["la olla", "кастрюля"],
  ["la sartén", "сковорода"],
  ["la nevera", "холодильник"],
  ["el horno", "духовка"],
  ["el jabón", "мыло"],
  ["la toalla", "полотенце"],
  ["el peine", "расчёска"],
  ["la ducha", "душ"],
  ["el sofá", "диван"],
  ["la estantería", "полка"],
  ["el cuadro", "картина"],
  ["la escalera", "лестница"],
  ["el balcón", "балкон"],
  ["el jardín", "сад"],
  ["la pared", "стена"],
  ["el techo", "потолок"],
  ["el suelo", "пол"],
  ["la basura", "мусор"],
  ["la escoba", "метла"],
  ["el cubo", "ведро"],
];

const lessonWords: LessonWordAnswer[] = NOUNS.map(([word, translation], i) => {
  const [article, noun] = word.split(" ");
  return {
    topic: "Дом и быт",
    word: noun!,
    translation,
    article: article!,
    example: `Aquí está ${word} de Ana.`,
    partOfSpeech: "noun",
    used: noun!,
    group: { verb: false, topic: i < 20 ? "Вещи в доме" : "Дом и уборка" },
  };
});

/** The draft with no fault: what a fix of every fault gives. */
export const soundDraft = {
  about: "Глаголы в настоящем времени и вещи в доме.",
  map: blocks.map((b) => ({ title: b.title, blockId: b.id })),
  blocks,
  words: wordList(lessonWords),
  keyPhrases: [],
  lessonWords,
};

const LONG_TOPIC = "Все вещи которые стоят в нашей спальне";

const faultyWords: LessonWordAnswer[] = lessonWords.map((w, i) => ({
  ...w,
  ...(i === 0 && { translation: "данный стол" }),
  ...(i < 20 && { group: { verb: false, topic: LONG_TOPIC } }),
}));

/**
 * The faults: a branch of the map and a word with a forbidden word, a sentence too long in the block
 * «b3» and a topic of words with a heading too long.
 */
export const faultyDraft: typeof soundDraft = {
  ...soundDraft,
  map: soundDraft.map.map((m) =>
    m.blockId === "b5" ? { ...m, title: "Что является напитком" } : m,
  ),
  blocks: blocks.map((b) =>
    b.id === "b3"
      ? {
          ...b,
          rules: [
            "Так говорят, когда хотят рассказать своему новому другу о том, где сейчас живут сами и где живут все его родные люди.",
            ...b.rules.slice(1),
          ],
        }
      : b,
  ),
  words: wordList(faultyWords),
  lessonWords: faultyWords,
};

/** The answer of a narrow fix that repairs every fault. */
export const narrowAnswer = {
  map: [soundDraft.map[4]!],
  blocks: [blocks[2]!],
  words: [{ word: "la mesa", translation: "стол" }],
  topics: [{ topic: LONG_TOPIC, name: "Вещи в доме" }],
};
