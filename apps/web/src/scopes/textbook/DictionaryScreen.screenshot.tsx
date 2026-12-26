import {
  getProfilesGetDictionaryQueryKey,
  getProfilesGetDictionaryWordFormsQueryKey,
} from "@airepetitor/contract/react-query";
import { expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type {
  Dictionary,
  DictionaryWordForms,
  VerbPersonForm,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { DICTIONARY, PROFILE } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { DictionaryScreen } from "./DictionaryScreen.tsx";

/**
 * Draws the screen. The function it gives back puts a new answer of the Dictionary on it. `window` is
 * the answer of the window «Спряжение» of the word «v1».
 */
const open = (
  dictionary: Dictionary = DICTIONARY,
  language: "es" | "sr" | "en" | "fr" = "es",
  window?: DictionaryWordForms,
) => {
  let answer: (next: Dictionary) => void = () => undefined;
  const name = { es: "Испанский", sr: "Сербский", en: "Английский", fr: "Французский" }[language];
  show(<DictionaryScreen />, {
    at: `/profiles/${PROFILE.id}/dictionary`,
    route: "/profiles/:profileId/dictionary",
    inProfile: { profile: { ...PROFILE, language, name }, materials: [] },
    seed: (put) => {
      answer = (next) => put(getProfilesGetDictionaryQueryKey(PROFILE.id), next);
      answer(dictionary);
      if (window) put(getProfilesGetDictionaryWordFormsQueryKey(PROFILE.id, "v1"), window);
    },
  });
  return answer;
};

const heading = (name: string) => page.getByRole("heading", { level: 1, name });
const button = (name: string) => page.getByRole("button", { name });
const search = () => page.getByRole("combobox");
const options = () => [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent);
const letters = () =>
  [...document.querySelectorAll('main[aria-label="Словарь"] h2')].map((h) => h.textContent);
/** For each column of the words, the height on the screen of its first letter. */
const columnTops = () => {
  const tops = new Map<number, number>();
  for (const letter of document.querySelectorAll('main[aria-label="Словарь"] h2')) {
    // The box of the text itself, so the space around the heading does not matter.
    const text = document.createRange();
    text.selectNodeContents(letter);
    const { left, top } = text.getBoundingClientRect();
    tops.set(left, Math.min(top, tops.get(left) ?? top));
  }
  return [...tops.values()];
};
/** The text of the word the page marks. */
const marked = () => document.querySelector("li[aria-current]")?.textContent;
const topicButton = (word: string, topic: string) =>
  button(`Тема слова ${word}: ${topic}. Изменить`);
const dialog = () => page.getByRole("dialog");
const choice = (topic: string) => dialog().getByRole("button", { name: topic, exact: true });

/**
 * A stand-in for the API of the moves and the marks: each save gets the next status, 200 when none is
 * left. Reading the Dictionary again never ends, so the page shows what the change made of it. Gives
 * back the bodies of the saves.
 */
const moves = (...statuses: number[]) => {
  const sent: unknown[] = [];
  vi.stubGlobal("fetch", (_url: string, init?: RequestInit) => {
    if (init?.method !== "PUT") return new Promise<Response>(() => undefined);
    sent.push(JSON.parse(String(init.body)));
    const status = statuses.shift() ?? 200;
    const body = status === 200 ? { previousTopicId: "old" } : { message: "Слово не найдено" };
    return Promise.resolve(Response.json(body, { status }));
  });
  return sent;
};

it("marks a word «Знаю», and removes the mark by «Отменить» or «Вернуть в тренировки»", async () => {
  open();
  const sent = moves();
  await button("Уже знаю: la manta").click();
  await expect.element(page.getByText("Слово «manta» отмечено «Знаю»")).toBeVisible();
  await button("Отменить").click();
  await button("Уже знаю: la manta").click();
  await button("Вернуть в тренировки: la manta").click();
  await expect.element(button("Уже знаю: la manta")).toBeVisible();
  await vi.waitFor(() =>
    expect(sent).toEqual([{ known: true }, { known: false }, { known: true }, { known: false }]),
  );
});

it("says that a mark was not saved, and saves it by «Повторить»", async () => {
  open();
  moves(500);
  await button("Уже знаю: la manta").click();
  await expect
    .element(page.getByText("Не получилось отметить «manta». Отметки «Знаю» нет."))
    .toBeVisible();
  await expect.element(button("Уже знаю: la manta")).toBeVisible();
  await button("Повторить").click();
  await expect.element(button("Вернуть в тренировки: la manta")).toBeVisible();
});

it("shows «Словарь» with its Topics and the words under letter headings", async () => {
  open();
  await expect.element(heading("Все слова")).toBeVisible();
  await matchScreen("dictionary");
});

it("starts the first letters of both columns at the same height", async () => {
  open();
  await expect.element(heading("Все слова")).toBeVisible();
  const [left, right] = columnTops();
  expect(right).toBe(left);
});

it("shows only the words of the chosen Topic, in alphabetical order, under its name", async () => {
  open();
  await button("Еда · 3").click();
  await expect.element(button("Еда · 3")).toHaveAttribute("aria-pressed", "true");
  await expect.element(heading("Еда")).toBeVisible();
  expect(letters()).toEqual(["A", "M", "Ñ"]);
});

it("shows all words when the chosen Topic becomes empty", async () => {
  const answer = open();
  await button("Еда · 3").click();
  await expect.element(heading("Еда")).toBeVisible();
  answer({ ...DICTIONARY, topics: DICTIONARY.topics.filter((t) => t.title !== "Еда") });
  await expect.element(heading("Все слова")).toBeVisible();
  await expect.element(button("Все · 6")).toHaveAttribute("aria-pressed", "true");
});

it("suggests words with their translations from the first letter", async () => {
  open();
  await search().fill("m");
  await expect.element(page.getByRole("listbox")).toBeVisible();
  expect(options()).toEqual(["la mantaодеяло; плед", "la manzanaяблоко"]);
  await matchScreen("dictionary-search");
});

it("marks the word chosen by the keys, among all words", async () => {
  const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
  onTestFinished(() => void scroll.mockRestore());
  open();
  await button("Дом и быт · 4").click();
  await search().fill("m");
  await userEvent.keyboard("{ArrowDown}{Enter}");
  await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
  expect(marked()).toContain("la manzana");
  expect(scroll.mock.contexts).toContain(document.querySelector("li[aria-current]"));
  await expect.element(search()).toHaveValue("manzana");
  await expect.element(button("Все · 9")).toHaveAttribute("aria-pressed", "true");
  await expect.element(heading("Все слова")).toBeVisible();
});

it("marks the word chosen by a click or a tap, and lets the keyboard of a phone go", async () => {
  open();
  await search().fill("под");
  await page.getByRole("option", { name: /la almohada/ }).click();
  await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
  expect(marked()).toContain("la almohada");
  expect(document.activeElement).not.toBe(search().element());
});

it("closes the suggestions by Escape", async () => {
  open();
  await search().fill("m");
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
  expect(marked()).toBeUndefined();
});

it("says that there is no such word", async () => {
  open();
  await search().fill("xyz");
  await expect.element(page.getByText("Такого слова пока нет в словаре")).toBeVisible();
});

it("orders Serbian words by the script on the screen, and finds them in Latin", async () => {
  const words = ["voda", "cvet", "čaj"].map((word, i) => ({
    id: `s${i}`,
    word,
    translation: "слово",
  }));
  open({ ...DICTIONARY, topics: [{ id: "st", title: "Город", words }] }, "sr");
  await expect.element(page.getByRole("heading", { name: "Č" })).toBeVisible();
  expect(letters()).toEqual(["C", "Č", "V"]);
  await page.getByRole("button", { name: "Ћирилица" }).click();
  expect(letters()).toEqual(["В", "Ц", "Ч"]);
  await search().fill("vo");
  await expect.element(page.getByRole("option", { name: /вода/ })).toBeVisible();
});

it("says that words will come after the first material", async () => {
  open({ ...DICTIONARY, topics: [] });
  await expect
    .element(page.getByText("Здесь появятся слова после первого материала."))
    .toBeVisible();
  await matchScreen("dictionary-empty");
});

it("shows «Словарь» on a phone 360 px wide, with no sideways scroll", async () => {
  await page.viewport(360, 800);
  open();
  await expect.element(heading("Все слова")).toBeVisible();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  await matchScreen("dictionary-phone", undefined, 360);
});

it("opens the window of all Topics under a word, those of life first, with its own marked", async () => {
  open();
  await topicButton("la manta", "Дом и быт").click();
  await expect.element(dialog()).toBeVisible();
  await expect.element(dialog()).toHaveAccessibleName("la manta – одеяло; плед");
  await expect
    .element(dialog())
    .toHaveAccessibleDescription("Сейчас в теме «Дом и быт». Куда перенести?");
  const sheet = dialog().element();
  expect([...sheet.querySelectorAll("h3")].map((h) => h.textContent)).toEqual([
    "По темам жизни",
    "Общие, для любого разговора",
  ]);
  expect(sheet.querySelectorAll("section button")).toHaveLength(23);
  expect(sheet.querySelector("button[aria-current]")?.textContent).toBe("Дом и быт");
  await matchScreen("dictionary-topics", dialog());
});

it("closes the window by the cross, Escape, a tap outside and its own Topic, with no change", async () => {
  open();
  const sent = moves();
  const opener = topicButton("la manta", "Дом и быт");
  const closers = [
    () => dialog().getByRole("button", { name: "Закрыть" }).click(),
    () => userEvent.keyboard("{Escape}"),
    () =>
      userEvent.click(document.querySelector('[data-slot="dialog-overlay"]')!, {
        position: { x: 5, y: 5 },
      }),
    () => choice("Дом и быт").click(),
  ];
  for (const close of closers) {
    await opener.click();
    await expect.element(dialog()).toBeVisible();
    await close();
    await expect.element(dialog()).not.toBeInTheDocument();
    await expect.element(opener).toHaveFocus();
  }
  expect(sent).toEqual([]);
  expect(marked()).toBeUndefined();
});

it("moves a word at once, says so, marks it and takes it back on «Отменить»", async () => {
  open();
  const sent = moves();
  await topicButton("el tinte", "не выбрана").click();
  await expect
    .element(dialog())
    .toHaveAccessibleDescription("Приложение не уверено. В какую тему положить?");
  await choice("Здоровье и уход").click();

  await expect.element(page.getByText("«tinte» теперь в теме «Здоровье и уход»")).toBeVisible();
  await expect.element(topicButton("el tinte", "Здоровье и уход")).toBeVisible();
  await expect.element(button("Здоровье и уход · 1")).toBeVisible();
  expect(marked()).toContain("el tinte");
  expect(sent).toEqual([{ topic: "health" }]);

  await button("Отменить").click();
  await expect.element(topicButton("el tinte", "не выбрана")).toBeVisible();
  await expect.element(button("Разобрать · 1")).toBeVisible();
  await expect.element(button("Отменить")).not.toBeInTheDocument();
  expect(marked()).toBeUndefined();
  await expect.poll(() => sent).toEqual([{ topic: "health" }, { topicId: "dt0" }]);
});

it("shows the moved word with its mark and the message at the bottom", async () => {
  open();
  moves();
  await topicButton("el tinte", "не выбрана").click();
  await choice("Здоровье и уход").click();
  await expect.element(button("Отменить")).toBeVisible();
  await matchScreen("dictionary-moved");
});

it("offers to take a move back for 7 seconds", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  onTestFinished(() => void vi.useRealTimers());
  open();
  moves();
  await topicButton("la manta", "Дом и быт").click();
  await choice("Еда и кухня").click();
  await expect.element(button("Отменить")).toBeVisible();
  await vi.advanceTimersByTimeAsync(5000);
  await expect.element(button("Отменить")).toBeVisible();
  await vi.advanceTimersByTimeAsync(2000);
  await expect.element(button("Отменить")).not.toBeInTheDocument();
  expect(marked()).toBeUndefined();
});

it("puts the word back when the move is not saved, and tries again on «Повторить»", async () => {
  open();
  const sent = moves(404);
  await topicButton("la manta", "Дом и быт").click();
  await choice("Здоровье и уход").click();

  const failure = page.getByText(
    "Не получилось перенести «manta». Слово осталось в теме «Дом и быт».",
  );
  await expect.element(failure).toBeVisible();
  await expect.element(topicButton("la manta", "Дом и быт")).toBeVisible();
  expect(marked()).toBeUndefined();

  await button("Повторить").click();
  await expect.element(page.getByText("«manta» теперь в теме «Здоровье и уход»")).toBeVisible();
  await expect.element(topicButton("la manta", "Здоровье и уход")).toBeVisible();
  await expect.element(failure).not.toBeInTheDocument();
  expect(sent).toEqual([{ topic: "health" }, { topic: "health" }]);
});

it("opens the window from the bottom on a phone", async () => {
  await page.viewport(360, 800);
  open();
  await topicButton("el tinte", "не выбрана").click();
  await expect.element(dialog()).toBeVisible();
  const box = dialog().element().getBoundingClientRect();
  expect([box.left, box.width, box.bottom]).toEqual([0, 360, window.innerHeight]);
  await matchScreen("dictionary-topics-phone", dialog(), 360);
});

/** A Dictionary of two verbs; only «conducir» has a ready table. */
const VERBS: Dictionary = {
  choices: [],
  topics: [
    {
      id: "vt",
      title: "Город",
      words: [
        {
          id: "v1",
          word: "conducir",
          translation: "водить",
          form: "yo conduzco",
          hasForms: true,
        },
        { id: "v2", word: "hablar", translation: "говорить" },
      ],
    },
  ],
};

const FRENCH_VERBS: Dictionary = {
  choices: [],
  topics: [
    {
      id: "vt",
      title: "Город",
      words: [
        {
          id: "v1",
          word: "se lever",
          translation: "вставать",
          form: "je me lève",
          hasForms: true,
        },
      ],
    },
  ],
};

const PERSONS = ["yo", "tú", "él / ella", "nosotros", "vosotros", "ellos / ellas"];
/** A card of the window; a form with «*» is one that does not follow the rule. */
const card = (name: string, use: string, forms: string, persons = PERSONS) => ({
  name,
  use,
  forms: forms.split(", ").map((form, i): VerbPersonForm => {
    const person = persons[i]!;
    return form.endsWith("*")
      ? { person, form: form.slice(0, -1), irregular: true }
      : { person, form };
  }),
});

const CREDIT = "Verb forms: Wiktionary contributors. Licence CC BY-SA 4.0. No warranty.";
const CONDUCIR: DictionaryWordForms = {
  verb: "conducir",
  translation: "водить",
  gerund: { form: "conduciendo" },
  participle: { form: "conducido" },
  groups: [
    {
      title: "Настоящее и прошедшее",
      tenses: [
        {
          ...card(
            "Presente",
            "что делаю сейчас или обычно",
            "conduzco*, conduces, conduce, conducimos, conducís, conducen",
          ),
          passed: true,
          example: {
            before: "Yo ",
            form: "conduzco",
            after: " despacio.",
            translation: "Я вожу медленно.",
          },
        },
        card(
          "Pretérito indefinido",
          "что сделал однажды в прошлом",
          "conduje*, condujiste*, condujo*, condujimos*, condujisteis*, condujeron*",
        ),
        {
          ...card(
            "Pretérito imperfecto",
            "что делал раньше, часто",
            "conducía, conducías, conducía, conducíamos, conducíais, conducían",
          ),
          passed: true,
        },
        card(
          "Pretérito perfecto",
          "что уже сделал, и это важно сейчас",
          "he conducido, has conducido, ha conducido, hemos conducido, habéis conducido, han conducido",
        ),
      ],
    },
    {
      title: "Желание и просьба",
      tenses: [
        card("Imperativo", "просьба или приказ", "conduce, conduzca*, conducid", [
          "tú",
          "él / ella",
          "vosotros",
        ]),
      ],
    },
  ],
  credits: [CREDIT],
};

/** The verb of a Profile whose «Учебник» teaches no tense. */
const NOTHING_PASSED: DictionaryWordForms = {
  ...CONDUCIR,
  groups: CONDUCIR.groups.map((group) => ({
    ...group,
    tenses: group.tenses.map((tense) => ({ ...tense, passed: false, example: undefined })),
  })),
};

/** An English Dictionary of one verb with a ready table. */
const ENGLISH_VERBS: Dictionary = {
  choices: [],
  topics: [
    {
      id: "vt",
      title: "Город",
      words: [
        {
          id: "v1",
          word: "go",
          translation: "идти, ехать",
          principalParts: [
            { form: "went", irregular: true },
            { form: "gone", irregular: true },
          ],
          hasForms: true,
        },
      ],
    },
  ],
};

/** A card of an English tense with its example; the first ones are of tenses of «Учебник». */
const englishCard = (
  name: string,
  [before, form, after, translation]: [string, string, string, string],
  passed = false,
) => ({ name, passed, example: { before, form, after, translation } });

const GO: DictionaryWordForms = {
  verb: "go",
  translation: "идти, ехать",
  groups: [],
  row: [
    { form: "go", note: "основа" },
    { form: "goes", note: "he, she, it" },
    { form: "went", irregular: true, note: "вчера" },
    { form: "gone", irregular: true, note: "после have" },
    { form: "going", note: "прямо сейчас" },
  ],
  cards: [
    englishCard("Present Simple", ["I ", "go", " to work.", "Я хожу на работу."], true),
    englishCard("Past Simple", ["I ", "went", " home.", "Я пошёл домой."], true),
    englishCard("Present Continuous", ["I am ", "going", " home.", "Я иду домой."], true),
    englishCard("Present Perfect", ["She has ", "gone", ".", "Она ушла."]),
    englishCard("Future Simple", ["I will ", "go", " tomorrow.", "Я пойду завтра."]),
    englishCard("Past Continuous", ["I was ", "going", " home.", "Я шёл домой."]),
  ],
  credits: [CREDIT],
};

const conjugation = () => button("Спряжение: conducir");
const legend = () => page.getByText("Красным отмечено то, что не по правилу.");
const passedButton = () => button("Пройденные");
const allButton = () => button("Все времена");
const title = (name: string) => page.getByRole("heading", { name, exact: true });

it("opens the window «Спряжение» of a verb with its forms, the irregular ones marked", async () => {
  open(VERBS, "es", CONDUCIR);
  await expect.element(button("Спряжение: hablar")).not.toBeInTheDocument();
  await conjugation().click();
  await expect.element(dialog()).toHaveAccessibleName("conducir");
  await expect.element(dialog()).toHaveAccessibleDescription("водить");
  await expect
    .element(dialog())
    .toMatchTextContent("Gerundio: conduciendo · Participio: conducido");
  await expect.element(legend()).toBeVisible();
  await expect.element(page.getByText(CREDIT)).toBeInTheDocument();
  await matchScreen("dictionary-verb", dialog());
});

it("opens on «Пройденные» with the tenses of «Учебник» only, and shows every tense by «Все времена»", async () => {
  open(VERBS, "es", CONDUCIR);
  await conjugation().click();
  await expect.element(passedButton()).toHaveAttribute("aria-pressed", "true");
  await expect.element(allButton()).toHaveAttribute("aria-pressed", "false");
  await expect.element(title("Presente")).toBeVisible();
  await expect.element(title("Pretérito imperfecto")).toBeVisible();
  await expect.element(title("Pretérito indefinido")).not.toBeInTheDocument();
  await expect.element(title("Настоящее и прошедшее")).not.toBeInTheDocument();
  // «Pretérito imperfecto» has no checked example: its card has none.
  await expect.element(page.getByText("Я вожу медленно.")).toBeVisible();
  const marked = [...dialog().element().querySelectorAll("mark")];
  expect(marked.map((mark) => mark.textContent)).toEqual(["conduzco"]);
  expect(marked[0]!.parentElement!.textContent).toBe("Yo conduzco despacio.Я вожу медленно.");
  await allButton().click();
  await expect.element(allButton()).toHaveAttribute("aria-pressed", "true");
  await expect.element(title("Настоящее и прошедшее")).toBeVisible();
  await expect.element(title("Желание и просьба")).toBeInTheDocument();
  await expect.element(title("Pretérito indefinido")).toBeVisible();
  await expect.element(title("Imperativo")).toBeInTheDocument();
  await matchScreen("dictionary-verb-all", dialog());
});

it("opens on «Все времена» with no passed tense, and says so on «Пройденные»", async () => {
  open(VERBS, "es", NOTHING_PASSED);
  await conjugation().click();
  await expect.element(allButton()).toHaveAttribute("aria-pressed", "true");
  await expect.element(title("Imperativo")).toBeInTheDocument();
  await passedButton().click();
  await expect.element(passedButton()).toHaveAttribute("aria-pressed", "true");
  await expect.element(page.getByText("В «Учебнике» пока нет времён.")).toBeVisible();
  await expect.element(title("Presente")).not.toBeInTheDocument();
  await matchScreen("dictionary-verb-none-passed", dialog());
});

it("shows the line about red only while a red form is on the screen", async () => {
  const [group] = CONDUCIR.groups;
  // «Пройденные» has no red form, «Все времена» has the red «conduje».
  const tenses = [group!.tenses[1]!, group!.tenses[2]!];
  open(VERBS, "es", { ...CONDUCIR, groups: [{ ...group!, tenses }] });
  await conjugation().click();
  await expect.element(dialog()).toMatchTextContent("conducíamos");
  await expect.element(legend()).not.toBeInTheDocument();
  await allButton().click();
  await expect.element(legend()).toBeVisible();
});

it("shows the forms of the head of a French verb above its tables, the irregular ones marked", async () => {
  const head = [
    { label: "Participes", form: { form: "parlant" } },
    { form: { form: "parlé", irregular: true } },
  ];
  open(VERBS, "fr", { ...CONDUCIR, gerund: undefined, participle: undefined, head, groups: [] });
  await conjugation().click();
  await expect.element(dialog()).toMatchTextContent("Participes: parlant · parlé");
  await expect.element(legend()).toBeVisible();
});

it("shows a French verb with its head and its tables by person", async () => {
  const persons = ["je", "tu", "il / elle", "nous", "vous", "ils / elles"];
  const tense = (name: string, use: string, forms: string) => card(name, use, forms, persons);
  open(FRENCH_VERBS, "fr", {
    verb: "se lever",
    translation: "вставать",
    head: [{ label: "Participes", form: { form: "se levant" } }, { form: { form: "levé" } }],
    groups: [
      {
        title: "Настоящее и прошедшее",
        tenses: [
          {
            ...tense(
              "Présent",
              "что делаю сейчас или обычно",
              "me lève*, te lèves*, se lève*, nous levons, vous levez, se lèvent*",
            ),
            passed: true,
            example: {
              before: "Je ",
              form: "me lève",
              after: " tôt.",
              translation: "Я встаю рано.",
            },
          },
          tense(
            "Passé composé",
            "что сделал в прошлом",
            "me suis levé, t'es levé, s'est levé, nous sommes levés, vous êtes levés, se sont levés",
          ),
        ],
      },
      {
        title: "Желание и просьба",
        tenses: [
          tense(
            "Subjonctif présent",
            "после «хочу, чтобы…»",
            "me lève*, te lèves*, se lève*, nous levions, vous leviez, se lèvent*",
          ),
        ],
      },
    ],
    credits: [CREDIT],
  });
  await button("Спряжение: se lever").click();
  await expect.element(dialog()).toMatchTextContent("Participes: se levant · levé");
  await allButton().click();
  await expect.element(title("Subjonctif présent")).toBeInTheDocument();
  await matchScreen("dictionary-verb-french", dialog());
});

it("shows an English verb with one row of forms and an example on each card, with no table", async () => {
  open(ENGLISH_VERBS, "en", GO);
  await button("Спряжение: go").click();
  await expect.element(dialog()).toHaveAccessibleName("go");
  await expect.element(dialog()).toMatchTextContent("после have");
  await expect.element(legend()).toBeVisible();
  await expect.element(title("Present Continuous")).toBeVisible();
  await expect.element(title("Present Perfect")).not.toBeInTheDocument();
  await allButton().click();
  await expect.element(title("Past Continuous")).toBeInTheDocument();
  const sheet = dialog().element();
  expect(sheet.querySelector("table")).toBeNull();
  const red = [...sheet.querySelectorAll("li .text-changed")].map((form) => form.textContent);
  expect(red).toEqual(["went", "gone"]);
  const marked = [...sheet.querySelectorAll("mark")].map((mark) => mark.textContent);
  expect(marked).toEqual(["go", "went", "going", "gone", "go", "going"]);
  await matchScreen("dictionary-verb-english", dialog());
});

it("leaves out the card of a tense that has no example yet", async () => {
  const [, ...written] = GO.cards!;
  const cards = [{ name: "Present Simple", passed: true }, ...written];
  open(ENGLISH_VERBS, "en", { ...GO, cards });
  await button("Спряжение: go").click();
  await expect.element(title("Past Simple")).toBeVisible();
  await expect.element(title("Present Simple")).not.toBeInTheDocument();
});

it.each([1280, 360])(
  "keeps the row of forms of an English verb clear of its cards, %i px wide",
  async (width) => {
    await page.viewport(width, 800);
    open(ENGLISH_VERBS, "en", GO);
    await button("Спряжение: go").click();
    await expect.element(title("Present Simple")).toBeVisible();
    const row = dialog().element().querySelector("ul")!;
    const boxes = [...row.querySelectorAll('[data-slot="card"]')];
    const lowest = Math.max(...boxes.map((box) => box.getBoundingClientRect().bottom));
    // The usual gap of the window, «gap-5».
    expect(row.nextElementSibling!.getBoundingClientRect().top - lowest).toBeCloseTo(20);
    const body = row.closest('[data-slot="dialog-body"]')!;
    expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth);
  },
);

it("takes the whole screen of a phone for the window «Спряжение»", async () => {
  await page.viewport(360, 800);
  open(VERBS, "es", CONDUCIR);
  await conjugation().click();
  await expect.element(dialog()).toBeVisible();
  const box = dialog().element().getBoundingClientRect();
  expect([box.left, box.top, box.width, box.height]).toEqual([0, 0, 360, window.innerHeight]);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  await matchScreen("dictionary-verb-phone", dialog(), 360);
});

it("closes the window «Спряжение» by the cross, Escape and a tap outside", async () => {
  open(VERBS, "es", CONDUCIR);
  const closers = [
    () => dialog().getByRole("button", { name: "Закрыть" }).click(),
    () => userEvent.keyboard("{Escape}"),
    () =>
      userEvent.click(document.querySelector('[data-slot="dialog-overlay"]')!, {
        position: { x: 5, y: 5 },
      }),
  ];
  for (const close of closers) {
    await conjugation().click();
    await expect.element(dialog()).toBeVisible();
    await close();
    await expect.element(dialog()).not.toBeInTheDocument();
    await expect.element(conjugation()).toHaveFocus();
  }
});

it("says why the window could not load, and loads it by «Повторить»", async () => {
  open(VERBS);
  const answers = [
    Response.json({ message: "Формы этого слова не найдены" }, { status: 404 }),
    Response.json(CONDUCIR),
  ];
  vi.stubGlobal("fetch", () => Promise.resolve(answers.shift()));
  await conjugation().click();
  await expect.element(page.getByText("Формы этого слова не найдены")).toBeVisible();
  await button("Повторить").click();
  await expect.element(dialog()).toMatchTextContent("conduzco");
  await expect.element(button("Повторить")).not.toBeInTheDocument();
});

const SERBIAN_VERBS: Dictionary = {
  choices: [],
  topics: [
    {
      id: "vt",
      title: "Город",
      words: [{ id: "v1", word: "raditi", translation: "работать", hasForms: true }],
    },
  ],
};

const SERBIAN_PERSONS = ["ja", "ti", "on / ona", "mi", "vi", "oni / one"];
const serbianCard = (name: string, use: string, forms: string, persons = SERBIAN_PERSONS) =>
  card(name, use, forms, persons);

const RADITI: DictionaryWordForms = {
  verb: "raditi",
  translation: "работать",
  pair: "uraditi",
  groups: [
    {
      title: "Главные времена",
      tenses: [
        serbianCard("Prezent", "что делаю сейчас или обычно", "radim, radiš, radi, radimo"),
        {
          ...serbianCard(
            "Perfekat",
            "что делал; мужской / женский род",
            "radio/radila sam, radio/radila si, radio/radila je, radili/radile smo",
          ),
          passed: true,
          example: {
            before: "Juče sam ",
            form: "radila",
            after: ".",
            translation: "Вчера я работала.",
          },
        },
      ],
    },
    {
      title: "Условие и просьба",
      tenses: [
        serbianCard("Imperativ", "просьба или приказ", "radi, radimo, radite", ["ti", "mi", "vi"]),
      ],
    },
  ],
  credits: [CREDIT],
};

it("shows the window of a Serbian verb in Latin or Cyrillic, as the Learner chose", async () => {
  open(SERBIAN_VERBS, "sr", RADITI);
  await button("Ћирилица").click();
  await button("Спряжение: радити").click();
  await expect.element(dialog()).toHaveAccessibleName("радити");
  await expect.element(dialog()).toMatchTextContent("Пара: радити / урадити");
  await expect.element(dialog()).toMatchTextContent("радио/радила сам");
  await expect.element(title("Перфекат")).toBeVisible();
  expect(dialog().element().querySelector("mark")?.textContent).toBe("радила");
  await matchScreen("dictionary-verb-serbian-cyrillic", dialog());
  await dialog().getByRole("button", { name: "Закрыть" }).click();
  await button("Latinica").click();
  await button("Спряжение: raditi").click();
  await expect.element(dialog()).toMatchTextContent("Пара: raditi / uraditi");
  await expect.element(dialog()).toMatchTextContent("radio/radila sam");
  await matchScreen("dictionary-verb-serbian", dialog());
});

it("shows no pair in the head of a verb with none", async () => {
  open(SERBIAN_VERBS, "sr", { ...RADITI, pair: undefined });
  // The app keeps the choice of the script, so this test makes its own.
  await button("Latinica").click();
  await button("Спряжение: raditi").click();
  await expect.element(title("Perfekat")).toBeVisible();
  await expect.element(dialog()).not.toMatchTextContent("Пара:");
});
