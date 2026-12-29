// The data of the screenshot tests: fixed, typed from the contract, with English as the language
// the Learner studies. The same text in every run keeps the saved images from changing.
import type {
  Dictionary,
  Digest,
  Homework,
  HomeworkList,
  LanguageList,
  Material,
  MaterialCostList,
  MaterialList,
  MessageList,
  Profile,
  ProfileList,
  SourceText,
  Textbook,
  TrainerStart,
  WorkoutMinutes,
} from "../../../../libs/contract/src/client/api.schemas.ts";

const CREATED = "2026-03-14T09:30:00Z";

export const PROFILE: Profile = {
  id: "p1",
  language: "en",
  name: "Английский",
  createdAt: "2026-03-01T08:00:00Z",
};

const SPANISH: Profile = {
  id: "p2",
  language: "es",
  name: "Испанский",
  createdAt: "2026-03-02T08:00:00Z",
};

export const PROFILES: ProfileList = {
  items: [PROFILE, SPANISH],
  classes: [],
  tutor: false,
  removalMessageDue: false,
};

export const LANGUAGES: LanguageList = {
  items: [
    { code: "en", name: "Английский" },
    { code: "es", name: "Испанский" },
    { code: "fr", name: "Французский" },
    { code: "de", name: "Немецкий" },
    { code: "it", name: "Итальянский" },
  ],
};

export const MATERIAL_ID = "m1";

export const MATERIAL_LIST: MaterialList = {
  items: [
    {
      id: MATERIAL_ID,
      profileId: PROFILE.id,
      title: "Past Simple",
      status: "digestReady",
      textbookStatus: "done",
      blockCount: 2,
      createdAt: CREATED,
    },
    {
      id: "m2",
      profileId: PROFILE.id,
      status: "processing",
      createdAt: "2026-03-15T18:05:00Z",
    },
  ],
};

export const MATERIAL: Material = {
  id: MATERIAL_ID,
  profileId: PROFILE.id,
  title: "Past Simple",
  status: "digestReady",
  textbookStatus: "done",
  createdAt: CREATED,
  sources: [
    {
      id: "s1",
      fileName: "lesson-12.pdf",
      kind: "pdf",
      mimeType: "application/pdf",
      size: 1_204_000,
      status: "extracted",
    },
    {
      id: "s2",
      fileName: "recording.mp3",
      kind: "audio",
      mimeType: "audio/mpeg",
      size: 8_400_000,
      durationSeconds: 754,
      status: "extracted",
    },
  ],
};

export const MESSAGES: MessageList = {
  items: [
    {
      id: "c1",
      author: "tutor",
      text: "Конспект готов. Начните с правила «Past Simple»: в нём всё, что было на уроке.",
      createdAt: "2026-03-14T09:41:00Z",
    },
    {
      id: "c2",
      author: "learner",
      text: "Спасибо! А что делать с неправильными глаголами?",
      createdAt: "2026-03-14T09:43:00Z",
    },
  ],
};

export const DIGEST: Digest = {
  about:
    "Урок про прошедшее время: как образуются правильные и неправильные глаголы и как задать вопрос.",
  map: [
    { title: "Правильные глаголы", blockId: "b1" },
    { title: "Неправильные глаголы", blockId: "b2" },
  ],
  blocks: [
    {
      id: "b1",
      title: "Правильные глаголы",
      rules: ["К глаголу добавляют окончание -ed.", "После -e остаётся только -d."],
      table: {
        columns: ["Глагол", "Прошедшее время"],
        rows: [
          [
            { segments: [{ text: "walk", changed: false }] },
            {
              segments: [
                { text: "walk", changed: false },
                { text: "ed", changed: true },
              ],
            },
          ],
          [
            { segments: [{ text: "dance", changed: false }] },
            {
              segments: [
                { text: "dance", changed: false },
                { text: "d", changed: true },
              ],
            },
          ],
        ],
      },
      examples: [
        { target: "We walked to school.", translation: "Мы шли в школу пешком." },
        { target: "She danced all night.", translation: "Она танцевала всю ночь." },
      ],
    },
    {
      id: "b2",
      title: "Неправильные глаголы",
      rules: ["У таких глаголов своя форма, её нужно выучить."],
      examples: [{ target: "He went home.", translation: "Он пошёл домой." }],
    },
  ],
  words: [
    { word: "walk", translation: "ходить пешком" },
    { word: "dance", translation: "танцевать", note: "глагол и существительное" },
  ],
  keyPhrases: ["прошедшее время", "окончание -ed"],
};

export const TEXTBOOK: Textbook = {
  sections: [
    {
      key: "grammar",
      title: "Грамматика",
      topics: [
        {
          id: "t1",
          title: "Прошедшее время",
          entries: [
            {
              id: "e1",
              title: "Past Simple",
              rule: ["Правильные глаголы получают окончание -ed."],
              table: {
                columns: ["Глагол", "Прошедшее время"],
                rows: [
                  [
                    { segments: [{ text: "walk", changed: false }] },
                    {
                      segments: [
                        { text: "walk", changed: false },
                        { text: "ed", changed: true },
                      ],
                    },
                  ],
                ],
              },
              examples: [{ target: "We walked to school.", translation: "Мы шли в школу пешком." }],
              seeAlso: [{ id: "e2", title: "Неправильные глаголы" }],
              angles: [
                {
                  heading: "Из урока 12",
                  text: "Окончание -ed читается по-разному: [t], [d] или [ɪd].",
                },
              ],
            },
            {
              id: "e2",
              title: "Неправильные глаголы",
              rule: ["Форму каждого такого глагола учат отдельно."],
              examples: [{ target: "He went home.", translation: "Он пошёл домой." }],
              seeAlso: [],
              angles: [],
            },
          ],
        },
      ],
    },
    {
      key: "functions",
      title: "Речевые функции",
      topics: [
        {
          id: "t2",
          title: "Путешествия",
          entries: [
            {
              id: "e3",
              title: "В дороге",
              rule: ["Так просят о помощи в поездке."],
              examples: [
                { target: "Where is my luggage?", translation: "Где мой багаж?" },
                { target: "I need a ticket.", translation: "Мне нужен билет." },
              ],
              seeAlso: [],
              angles: [],
            },
          ],
        },
      ],
    },
  ],
};

const plan = (
  minutes: WorkoutMinutes,
  [words, minRules, maxRules]: [number, number, number],
  each: number[],
) => ({
  minutes,
  words,
  minRules,
  maxRules,
  steps: (
    ["recallWords", "buildPhrase", "writeFromMemory", "practiceRule", "showResult"] as const
  ).map((step, i) => ({ step, minutes: each[i]! })),
});

export const TRAINER_START: TrainerStart = {
  ready: true,
  plans: [plan(10, [15, 1, 2], [1, 2, 2, 4, 1]), plan(30, [45, 3, 5], [4, 6, 7, 11, 2])],
  levels: { recognise: 20, build: 14, write: 11 },
};

/** The lessons of the «Домашка» card, one in each state. */
export const HOMEWORK_LIST: HomeworkList = {
  items: [
    { materialId: "m3", title: "Дом и комнаты", createdAt: CREATED, state: "started" },
    { materialId: "m2", title: "В кафе", createdAt: CREATED, state: "new" },
    {
      materialId: "m1",
      title: "Поездка",
      createdAt: CREATED,
      state: "done",
      doneAt: "2026-03-15T12:00:00Z",
    },
  ],
};

/** A homework that is made and not yet answered; its texts are cut short. */
export const HOMEWORK: Homework = {
  materialId: "m3",
  title: "Дом и комнаты",
  createdAt: CREATED,
  status: "ready",
  done: false,
  read: {
    title: "Письмо от Kate",
    text: "Hi Anna,\nI have moved into a new flat. The kitchen is small, but it is very light.",
    choices: [{ question: "What is the kitchen like?", options: ["big", "small", "dark"] }],
    questions: [{ question: "What did Kate do?" }],
    checked: false,
  },
  gaps: {
    title: "Ответ Anna",
    pieces: ["Hi Kate,\nI ", " moved too. ", " a chemist’s near my house."],
    gaps: [{ hint: "have / has" }, { hint: "there is / it is" }],
    checked: false,
  },
  write: {
    topic: "Ваша комната",
    points: ["Что в ней есть: a bed, a wardrobe.", "Где это стоит.", "Что вы хотите изменить."],
    checked: false,
  },
};

/** A group of the Topics a word can be moved to. */
const choiceGroup = (title: string, topics: [key: string, title: string][]) => ({
  title,
  topics: topics.map(([key, title]) => ({ key, title })),
});

export const DICTIONARY: Dictionary = {
  choices: [
    choiceGroup("Общие, для любого разговора", [
      ["movement", "Место и движение"],
      ["time", "Время и частота"],
      ["numbers", "Числа и количество"],
      ["qualities", "Свойства и оценки"],
      ["thought", "Мысли и речь"],
      ["being", "Быть, иметь, мочь"],
      ["function", "Служебные слова"],
    ]),
    choiceGroup("По темам жизни", [
      ["body", "Тело и внешность"],
      ["feelings", "Чувства и характер"],
      ["self", "О себе"],
      ["family", "Семья и отношения"],
      ["food", "Еда и кухня"],
      ["home", "Дом и быт"],
      ["study", "Учёба и язык"],
      ["work", "Работа"],
      ["leisure", "Отдых и искусство"],
      ["tech", "Связь и техника"],
      ["city", "Город и услуги"],
      ["shopping", "Покупки и одежда"],
      ["health", "Здоровье и уход"],
      ["travel", "Путешествия и транспорт"],
      ["society", "Общество и деньги"],
      ["nature", "Природа и погода"],
    ]),
  ],
  topics: [
    {
      id: "dt0",
      title: "Разобрать",
      unsorted: true,
      words: [{ id: "w9", word: "tinte", article: "el", translation: "краска" }],
    },
    {
      id: "dt1",
      title: "Дом и быт",
      words: [
        {
          id: "w1",
          word: "almohada",
          article: "la",
          translation: "подушка",
          example: "Quiero una almohada más blanda.",
        },
        { id: "w2", word: "lámpara", article: "la", translation: "лампа; светильник" },
        {
          id: "w3",
          word: "manta",
          article: "la",
          translation: "одеяло; плед",
          example: "Necesito otra manta.",
        },
        { id: "w4", word: "sábana", article: "la", translation: "простыня" },
      ],
    },
    {
      id: "dt2",
      title: "Еда",
      words: [
        { id: "w5", word: "arroz", article: "el", translation: "рис" },
        { id: "w6", word: "manzana", article: "la", translation: "яблоко" },
        { id: "w7", word: "ñoqui", article: "el", translation: "ньокки" },
      ],
    },
    {
      id: "dt3",
      title: "Чувства и отношения между людьми",
      words: [
        {
          id: "w8",
          word: "soñar",
          preposition: "con",
          translation: "мечтать о",
          example: "Sueño con viajar a Perú.",
        },
      ],
    },
  ],
};

export const SOURCE_TEXT: SourceText = {
  sourceId: "s2",
  fileName: "recording.mp3",
  materialId: MATERIAL_ID,
  profileId: PROFILE.id,
  markdown: [
    "[00:00:05] Today we talk about the past simple.",
    "[00:00:21] Yesterday we walked to school, and she danced all night.",
    "[00:01:02] Remember: go becomes went, not goed.",
  ].join("\n\n"),
};

export const COSTS: MaterialCostList = {
  items: [
    {
      materialId: MATERIAL_ID,
      title: "Past Simple",
      createdAt: CREATED,
      costMicroUsd: 48_200,
      steps: [
        {
          step: "digest",
          role: "tutor",
          models: ["model-a"],
          calls: 2,
          inputTokens: 18_400,
          outputTokens: 3_100,
          reasoningTokens: 900,
          audioMinutes: 0,
          costMicroUsd: 41_000,
        },
        {
          step: "transcribe",
          role: "worker",
          models: ["model-b"],
          calls: 1,
          inputTokens: 600,
          outputTokens: 2_200,
          reasoningTokens: 0,
          audioMinutes: 12.6,
          costMicroUsd: 7_200,
        },
      ],
      calls: [
        {
          step: "digest",
          role: "tutor",
          model: "model-a",
          inputTokens: 9_200,
          outputTokens: 1_500,
          reasoningTokens: 400,
          audioMinutes: 0,
          costMicroUsd: 20_500,
          createdAt: "2026-03-14T09:36:10Z",
        },
      ],
      versions: [
        { flow: "digest", round: 0, score: 9, accepted: false, chosen: false },
        { flow: "digest", round: 1, score: 3, accepted: false, chosen: true },
        { flow: "digest", round: 2, score: 5, accepted: false, chosen: false },
      ],
    },
    {
      materialId: "m2",
      createdAt: "2026-03-15T18:05:00Z",
      costMicroUsd: 1_000,
      steps: [],
      calls: [],
      versions: [],
    },
  ],
};
