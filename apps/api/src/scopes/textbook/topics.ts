// The fixed Topics of «Словарь» (ADR 0031): one list for every Profile and every language. The Tutor
// puts each word into one of them by its meaning, by the rules of the field `topic` in
// content/tutor/textbook.md. A word it is not sure of waits in «Разобрать».

/** A Topic the app makes. `key` marks its row of `dictionary_topic` and never changes. */
export interface FixedTopic {
  key: string;
  title: string;
}

/** Words that a talk about anything needs. */
const GENERAL: readonly FixedTopic[] = [
  { key: "movement", title: "Место и движение" },
  { key: "time", title: "Время и частота" },
  { key: "numbers", title: "Числа и количество" },
  { key: "qualities", title: "Свойства и оценки" },
  { key: "thought", title: "Мысли и речь" },
  { key: "being", title: "Быть, иметь, мочь" },
  { key: "function", title: "Служебные слова" },
];

/** Words by what the thing or the action is for. */
const LIFE: readonly FixedTopic[] = [
  { key: "body", title: "Тело и внешность" },
  { key: "feelings", title: "Чувства и характер" },
  { key: "self", title: "О себе" },
  { key: "family", title: "Семья и отношения" },
  { key: "food", title: "Еда и кухня" },
  { key: "home", title: "Дом и быт" },
  { key: "study", title: "Учёба и язык" },
  { key: "work", title: "Работа" },
  { key: "leisure", title: "Отдых и искусство" },
  { key: "tech", title: "Связь и техника" },
  { key: "city", title: "Город и услуги" },
  { key: "shopping", title: "Покупки и одежда" },
  { key: "health", title: "Здоровье и уход" },
  { key: "travel", title: "Путешествия и транспорт" },
  { key: "society", title: "Общество и деньги" },
  { key: "nature", title: "Природа и погода" },
];

/** The groups a Learner chooses from, in the order «Словарь» shows their Topics. */
export const TOPIC_GROUPS = [
  { title: "Общие, для любого разговора", topics: GENERAL },
  { title: "По темам жизни", topics: LIFE },
] as const;

/** The 23 Topics in the order «Словарь» shows them: the general ones, then those of life. */
export const FIXED_TOPICS: readonly FixedTopic[] = TOPIC_GROUPS.flatMap((g) => g.topics);

/** «Разобрать» is not one of the 23: a word there can get a Topic from a later lesson. */
export const UNSORTED_TOPIC: FixedTopic = { key: "unsorted", title: "Разобрать" };
