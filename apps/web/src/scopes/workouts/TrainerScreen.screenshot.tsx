import {
  getTrainerGetStartQueryKey,
  getTrainerListHomeworkQueryKey,
} from "@airepetitor/contract/react-query";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type {
  LanguageCode,
  WordLevels,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { HOMEWORK, HOMEWORK_LIST, PROFILE, TRAINER_START } from "../../screenshot/fixtures.ts";
import { expectFullSheets, matchScreen, parkPointer, show } from "../../screenshot/harness.tsx";
import { TrainerScreen } from "./TrainerScreen.tsx";

const open = ({
  language = PROFILE.language,
  ready = true,
  levels = TRAINER_START.levels,
}: { language?: LanguageCode; ready?: boolean; levels?: WordLevels } = {}) =>
  show(<TrainerScreen />, {
    at: `/profiles/${PROFILE.id}/trainer`,
    route: "/profiles/:profileId/trainer",
    inProfile: { profile: { ...PROFILE, language }, materials: [] },
    seed: (put) => {
      put(getTrainerGetStartQueryKey(PROFILE.id), { ...TRAINER_START, ready, levels });
      put(getTrainerListHomeworkQueryKey(PROFILE.id), HOMEWORK_LIST);
    },
  });

const CHOICE = {
  kind: "choice",
  number: 1,
  word: "la manta",
  options: ["простыня", "одеяло", "подушка", "пуховое одеяло"],
  wordId: "w1",
};
const PAIRS = {
  kind: "pairs",
  number: 2,
  words: ["la manta", "la sábana", "la almohada"],
  translations: ["подушка", "одеяло", "простыня"],
};
const LETTERS = {
  kind: "letters",
  number: 1,
  translation: "кот",
  letters: ["t", "a", "o", "g"],
  wordId: "w5",
};
const GAP = {
  kind: "gap",
  number: 2,
  before: "Yo ",
  after: " el pan.",
  options: ["bebo", "como", "vivo"],
  translation: "Я ем хлеб.",
  wordId: "w6",
};
const SENTENCE = {
  kind: "sentence",
  number: 3,
  translation: "Я ем хлеб.",
  blocks: ["pan", "como", "leche", "Yo", "el"],
  wordId: "w7",
};
const WRITE = { kind: "write", number: 4, translation: "подушка", wordId: "w2" };
const REPLY = { kind: "reply", number: 3, question: "¿Dónde está la manta?", wordId: "w1" };
const SAMPLE = "La manta está en la cama.";
/** A reply that fits REPLY, and one that does not. */
const FITS = {
  correct: true,
  rightAnswers: [{ word: "la manta", translation: "одеяло" }],
  sample: SAMPLE,
  days: 3,
};
const FITS_NOT = { ...FITS, correct: false, again: true, days: 1 };
/** A right answer to each of LETTERS, GAP, SENTENCE and WRITE. */
const BUILT = [
  { word: "el gato", translation: "кот" },
  { word: "como", translation: "есть" },
  { word: "Yo como el pan.", translation: "Я ем хлеб." },
  { word: "la almohada", translation: "подушка" },
].map((right) => ({ correct: true, rightAnswers: [right] }));
const WRONG = {
  correct: false,
  rightAnswers: [{ word: "la manta", translation: "одеяло" }],
  explanation: [{ text: "«простыня» — это", target: "la sábana" }],
  again: true,
  days: 1,
};
const HINT = { lines: [{ text: "Слово в предложении:", target: "La manta es muy suave." }] };
/** The words of a session, as «Что вернётся» lists them. */
const RETURNS = [
  { word: "la manta", translation: "одеяло", days: 1 },
  { word: "la sábana", translation: "простыня", days: 3 },
  { word: "la almohada", translation: "подушка", days: 7 },
];
const VERDICTS = [
  WRONG,
  {
    correct: true,
    rightAnswers: [
      { word: "la manta", translation: "одеяло" },
      { word: "la sábana", translation: "простыня" },
      { word: "la almohada", translation: "подушка" },
    ],
  },
];

const FORM = { kind: "form", number: 1, cue: "tener · yo" };
const SORT = {
  kind: "sort",
  number: 2,
  groups: ["el", "la"],
  words: ["manta", "radiador", "sábana", "dormitorio"],
};
const ERROR = { kind: "error", number: 3, words: ["Me", "gusta", "las", "películas"] };
const CHANGE = {
  kind: "change",
  number: 1,
  sentence: "Me gusta la película.",
  change: "много фильмов",
};
const RULE = { entryId: "e1", topicId: "t1" };
const SPEAK = { kind: "speak", number: 1, text: "Одеяло не красное.", wordId: "w1" };
/** What the check of SPEAK says about «la manta roja». */
const SAID = {
  correct: false,
  rightAnswers: [{ word: "La manta no es roja.", translation: "Одеяло не красное." }],
  explanation: [{ text: "Нет отрицания: одеяло не красное." }],
};

/** A recorder of the browser that gives one chunk when it stops. */
class FakeRecorder {
  static isTypeSupported = () => true;
  state: "inactive" | "recording" = "inactive";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["voice"]) });
    this.onstop?.();
  }
}

/** A device whose microphone records, or refuses with the error of this name. */
function microphone(refusal?: string) {
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  const stream = { getTracks: () => [] } as unknown as MediaStream;
  vi.spyOn(navigator.mediaDevices, "getUserMedia").mockImplementation(async () => {
    if (refusal) throw new DOMException("no", refusal);
    return stream;
  });
}
/** What the server says about a recording that was not recognised, then about the next one. */
const RETRY = "Не получилось распознать запись. Нажмите „Попробовать ещё раз“ или напишите ответ.";
const NOT_HEARD_AGAIN = "Запись снова не распознана. Напишите ответ.";
/** What comes with the next task once voice is off. */
const FAILED_VOICE = "Голос выключен: распознавание речи дважды не ответило.";
const SPENT_VOICE = "Голос выключен: лимит голоса этого занятия израсходован.";
/** An answer that nothing checked: the model gave no answer. */
const UNCHECKED = {
  correct: false,
  rightAnswers: [],
  reason: "Проверка ответа сейчас не работает. Ошибка не засчитана.",
};
/** A wrong answer to FORM and to SORT, and a right one to ERROR. */
const RULED = [
  {
    correct: false,
    rule: RULE,
    rightAnswers: [{ word: "tengo", translation: "у меня есть" }],
    explanation: [{ text: "У «tener» в первом лице своя форма." }],
    again: true,
    days: 1,
  },
  {
    correct: false,
    rule: RULE,
    rightAnswers: [
      { word: "manta", translation: "la" },
      { word: "radiador", translation: "el" },
      { word: "sábana", translation: "la" },
      { word: "dormitorio", translation: "el" },
    ],
    again: true,
    days: 1,
  },
  {
    correct: true,
    rule: RULE,
    rightAnswers: [{ word: "Me gustan las películas.", translation: "Мне нравятся фильмы." }],
    days: 3,
  },
];

/** Answers the calls of a session in place of the API, and keeps what the screen sent. */
function api({
  tasks = [CHOICE, PAIRS] as object[],
  verdicts = VERDICTS as object[],
  failures = {} as Record<string, number>,
  returns = RETURNS,
  reread = [] as string[],
  minutes = 10,
  preparation = {} as { reason?: string },
  hint = HINT as object,
  heard = [{ text: "la manta roja", again: true }] as object[],
  voiceEnds = [] as (string | undefined)[],
  homework = HOMEWORK as object,
  checkedHomework = HOMEWORK as object,
  held = {} as Record<string, Promise<unknown>>,
} = {}) {
  let heardCount = 0;
  const sent: { call: string; body: Record<string, unknown> }[] = [];
  let given = 0;
  let checked = 0;
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    // The mark «Знаю» is a call of «Словарь», not of «Тренажёр».
    const call = String(input).endsWith("/known")
      ? "known"
      : String(input).split("/trainer")[1]!.split("/").at(-1) || "start";
    // A recording is sent as a form, every other body as JSON.
    const body =
      init?.body instanceof FormData
        ? Object.fromEntries(init.body)
        : init?.body
          ? JSON.parse(String(init.body))
          : {};
    sent.push({ call, body });
    // A call in `held` gets its answer only when its promise ends.
    const reply = (status: number, data: object) =>
      Promise.resolve(held[call]).then(() => new Response(JSON.stringify(data), { status }));
    if (failures[call]) {
      failures[call]--;
      return reply(500, {});
    }
    // The homework of the lesson «Дом и комнаты», its saved answers and its check.
    if (call === "homework") return reply(200, HOMEWORK_LIST);
    if (call === "m3" || call === "answers") return reply(200, homework);
    if (call === "check") return reply(200, checkedHomework);
    if (call === "workouts") return reply(201, { id: "w1", minutes });
    if (call === "rules") return reply(200, preparation);
    if (call === "next") return reply(200, { voiceOff: voiceEnds[given], task: tasks[given++] });
    if (call === "hint") return reply(200, hint);
    if (call === "heard") return reply(200, heard[heardCount++]!);
    if (call === "known") return reply(200, sent.at(-1)!.body);
    if (call === "answer") return reply(200, verdicts[checked++]!);
    if (call === "w1")
      return reply(200, { minutes: 1, tasks: 2, rightFirst: 1, written: 1, returns, reread });
    return reply(200, TRAINER_START);
  });
  return sent;
}

const button = (name: RegExp | string) => page.getByRole("button", { name });
const start = () => button("Начать: 10 минут").click();
/**
 * A session with the first of these tasks on the screen. A test opens the task it is about and does
 * not walk to it: a long walk runs out of the time of its test on a busy computer.
 */
async function session(replies: Parameters<typeof api>[0]) {
  const sent = api(replies);
  open();
  await start();
  return sent;
}
const answers = (sent: ReturnType<typeof api>) =>
  sent.filter((s) => s.call === "answer").map((s) => s.body);
const field = () => page.getByRole("textbox", { name: "Ваш ответ" });
/** Records with the button of this name, then stops. */
const record = async (name = "Говорить") => {
  await button(name).click();
  await button("Стоп").click();
};
/** A letter or a word of a task, by its whole name. */
const block = (name: string) => page.getByRole("button", { name, exact: true });
const phoneFits = () => expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
// The time the session's clock reads in a timed test. It is not the time of the fake timers: the
// library moves those on its own while a click waits, so a busy computer added seconds to a session.
let now = 0;
/** A session whose clock moves only by `pass`, with its first task on the screen. */
async function timed(minutes: number, tasks: object[]) {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const sent = api({ minutes, tasks });
  open();
  // A session of 60 minutes is only one that was open before, so no card starts it.
  await button(`Начать: ${minutes === 30 ? 30 : 10} минут`).click();
  await expect.element(page.getByText("Выберите перевод")).toBeVisible();
  return sent;
}
const pass = (minutes: number) => {
  now += minutes * 60_000;
  // The screen shows the new time at its next tick.
  vi.advanceTimersByTime(minutes * 60_000);
};

describe("a session", () => {
  it("checks an answer and goes on to the next task", async () => {
    const sent = await session({ tasks: [CHOICE, PAIRS] });
    await expect.element(page.getByText("Выберите перевод")).toBeVisible();

    await button(/^простыня/).click();
    await expect.element(page.getByText("Правильно: la manta — одеяло")).toBeVisible();
    expect(answers(sent)).toMatchObject([{ number: 1, choice: "простыня" }]);

    await button("Дальше").click();
    await expect.element(page.getByText("Найдите пары")).toBeVisible();
  });

  it("sends the pairs with the last one", async () => {
    const sent = await session({ tasks: [PAIRS], verdicts: [VERDICTS[1]!] });
    for (const name of [/^la manta/, /^одеяло/, /^простыня/, /^la sábana/])
      await button(name).click();
    await button(/^la almohada/).click();
    await button(/^подушка/).click();
    await expect.element(page.getByText("Верно, запомнили")).toBeVisible();
    expect(answers(sent)).toMatchObject([{ number: 2, pairs: ["одеяло", "простыня", "подушка"] }]);
  });

  it("shows the result when no task is left, and starts again", async () => {
    const sent = await session({ tasks: [CHOICE], reread: ["Дом"] });
    await button(/^простыня/).click();
    // No task left: the time is over.
    await button("Дальше").click();
    await expect.element(page.getByRole("heading", { name: "Готово" })).toBeVisible();
    await expect.element(page.getByText("2 задания за 1 минуту.", { exact: false })).toBeVisible();
    await expect.element(page.getByText("1 слово вы теперь пишете сами.")).toBeVisible();
    await expect.element(page.getByText("Стоит перечитать")).toBeVisible();

    await button("Ещё 10 минут").click();
    await expect
      .poll(() => sent.filter((s) => s.call === "workouts").map((s) => s.body))
      .toEqual([{ minutes: 10 }, { minutes: 10 }]);
  });

  it("builds a word from its letters", async () => {
    const sent = await session({ tasks: [LETTERS], verdicts: [BUILT[0]!] });
    // A letter goes back by a tap on it in the answer.
    await block("o").click();
    await page.getByRole("group", { name: "Ваш ответ" }).getByRole("button").click();
    for (const letter of ["g", "a", "t", "o"]) await block(letter).click();
    await button("Проверить").click();
    await expect.element(page.getByText("Верно, запомнили")).toBeVisible();
    expect(answers(sent)).toMatchObject([{ number: 1, text: "gato" }]);
  });

  it("fills a gap", async () => {
    const sent = await session({ tasks: [GAP], verdicts: [BUILT[1]!] });
    await block("como").click();
    await expect.element(page.getByText("Верно, запомнили")).toBeVisible();
    expect(answers(sent)).toMatchObject([{ number: 2, choice: "como" }]);
  });

  it("builds a sentence from words", async () => {
    const sent = await session({ tasks: [SENTENCE], verdicts: [BUILT[2]!] });
    for (const word of ["Yo", "como", "el", "pan"]) await block(word).click();
    await button("Проверить").click();
    await expect.element(page.getByText("Верно, запомнили")).toBeVisible();
    expect(answers(sent)).toMatchObject([{ number: 3, text: "Yo como el pan" }]);
  });

  it("writes a word", async () => {
    const sent = await session({ tasks: [WRITE], verdicts: [BUILT[3]!] });
    await page.getByRole("textbox", { name: "Ваш ответ" }).fill("la almohada");
    await button("Проверить").click();
    await expect.element(page.getByText("Верно, запомнили")).toBeVisible();
    expect(answers(sent)).toMatchObject([{ number: 4, text: "la almohada" }]);
  });

  it("sends a reply and shows the sample reply", async () => {
    const sent = await session({ tasks: [REPLY], verdicts: [FITS] });
    await expect.element(page.getByText("Ответьте собеседнику")).toBeVisible();
    await page.getByRole("textbox", { name: "Ваш ответ" }).fill("En la cama.");
    await button("Проверить").click();
    await expect.element(page.getByText("Ответ подходит")).toBeVisible();
    await expect.element(page.getByText("Можно и так:")).toBeVisible();
    await expect.element(page.getByText(SAMPLE)).toBeVisible();
    await expect.element(button("Дальше")).toBeVisible();
    expect(answers(sent)).toMatchObject([{ number: 3, text: "En la cama." }]);
  });

  it("shows a hint, then the answer on request", async () => {
    const sent = api({ failures: { hint: 1 }, verdicts: [WRONG] });
    open();
    await start();
    await button("Показать подсказку").click();
    await expect.element(page.getByText("Что-то пошло не так на сервере.")).toBeVisible();
    await button("Повторить").click();
    await expect.element(page.getByText("La manta es muy suave.")).toBeVisible();

    await button("Показать ответ").click();
    await expect.element(page.getByText("Правильно: la manta — одеяло")).toBeVisible();
    await expect.element(page.getByText("La manta es muy suave.")).not.toBeInTheDocument();
    await expect.element(button("Показать ответ")).not.toBeInTheDocument();
    expect(sent.filter((s) => s.call === "hint" || s.call === "answer")).toMatchObject([
      { call: "hint", body: { number: 1 } },
      { call: "hint", body: { number: 1 } },
      { call: "answer", body: { number: 1, showAnswer: true } },
    ]);
  });

  it("opens the Russian of a hint on request, until the next task", async () => {
    const translation = "Это лежит на кровати.";
    const hint = { lines: [{ text: "", target: "Está en la cama.", translation }] };
    const next = { ...WRITE, number: 5 };
    const sent = await session({ tasks: [WRITE, next], verdicts: [BUILT[3]!], hint });
    await button("Показать подсказку").click();
    await expect.element(page.getByText("Está en la cama.")).toBeVisible();
    await expect.element(page.getByText(translation)).not.toBeInTheDocument();

    const calls = sent.length;
    await button("Показать перевод").click();
    await expect.element(page.getByText(translation)).toBeVisible();
    expect(sent).toHaveLength(calls);

    await page.getByRole("textbox", { name: "Ваш ответ" }).fill("la almohada");
    await button("Проверить").click();
    await button("Дальше").click();
    await button("Показать подсказку").click();
    await expect.element(button("Показать перевод")).toBeVisible();
    await expect.element(page.getByText(translation)).not.toBeInTheDocument();
  });

  it("shows the reason and «Повторить» when the session does not start", async () => {
    api({ failures: { workouts: 1 } });
    open();
    await start();
    await expect.element(page.getByText("Что-то пошло не так на сервере.")).toBeVisible();
    await button("Повторить").click();
    await expect.element(page.getByText("Выберите перевод")).toBeVisible();
  });

  it("sends the same answer again by «Повторить»", async () => {
    const sent = api({ failures: { answer: 1 } });
    open();
    await start();
    await button(/^простыня/).click();
    await expect.element(page.getByText("Что-то пошло не так на сервере.")).toBeVisible();
    await button("Повторить").click();
    await expect.element(page.getByText("Правильно: la manta — одеяло")).toBeVisible();
    expect(sent.filter((s) => s.call === "answer").map((s) => s.body["choice"])).toEqual([
      "простыня",
      "простыня",
    ]);
  });

  it("goes back to the start when it is closed with no answer", async () => {
    api();
    open();
    await start();
    await button("Закончить").click();
    await expect.element(page.getByRole("heading", { name: "Тренажёр" })).toBeVisible();
  });

  it("shows Serbian words in Cyrillic by the switch", async () => {
    api({ tasks: [{ ...CHOICE, word: "voda" }] });
    open({ language: "sr" });
    await start();
    await button("Ћирилица").click();
    await expect.element(page.getByText("вода", { exact: true })).toBeVisible();
  });

  it("shows Serbian letters in Cyrillic and sends the answer as the task has it", async () => {
    const sent = api({ tasks: [{ ...LETTERS, letters: ["a", "lj"] }], verdicts: BUILT });
    open({ language: "sr" });
    await start();
    await button("Ћирилица").click();
    await block("љ").click();
    await block("а").click();
    await button("Проверить").click();
    await expect.element(page.getByText("Верно, запомнили")).toBeVisible();
    // The server takes both scripts.
    expect(sent.find((s) => s.call === "answer")!.body["text"]).toBe("lja");
  });
});

describe("a session with rule tasks", () => {
  it("opens the rule after a wrong form", async () => {
    const sent = await session({ tasks: [FORM], verdicts: [RULED[0]!] });
    await page.getByRole("textbox", { name: "Ваш ответ" }).fill("tiene");
    await button("Проверить").click();
    const link = page.getByRole("link", { name: "Открыть правило" });
    await expect.element(link).toHaveAttribute("target", "_blank");
    await expect
      .element(link)
      .toHaveAttribute("href", `/profiles/${PROFILE.id}/textbook/t1#study-e1`);
    // The link looks as the round button beside it.
    expect(getComputedStyle(link.element()).textDecorationLine).toBe("none");
    expect(link.element().getBoundingClientRect().height).toBe(
      button("Дальше").element().getBoundingClientRect().height,
    );
    expect(answers(sent)).toMatchObject([{ number: 1, text: "tiene" }]);
  });

  it("sends the group of each word", async () => {
    const sent = await session({ tasks: [SORT], verdicts: [RULED[1]!] });
    for (const group of ["la", "el", "el", "el"]) await block(group).click();
    // A group is one button, with its words inside.
    expect(block("la").element().textContent).toBe("lamanta");
    expect(block("el").element().textContent).toBe("elradiadorsábanadormitorio");
    await expect.element(page.getByText("sábana — la")).toBeVisible();
    expect(answers(sent)).toMatchObject([{ number: 2, groups: ["la", "el", "el", "el"] }]);
  });

  it("sends the wrong word, with no link to the rule after a right answer", async () => {
    const sent = await session({ tasks: [ERROR], verdicts: [RULED[2]!] });
    await block("gusta").click();
    await expect.element(page.getByText("Me gustan las películas.")).toBeVisible();
    await expect
      .element(page.getByRole("link", { name: "Открыть правило" }))
      .not.toBeInTheDocument();
    expect(answers(sent)).toMatchObject([{ number: 3, wrongWord: 1 }]);
  });

  it("goes on by «Дальше» when nothing could check a changed sentence", async () => {
    const sent = api({ tasks: [CHANGE, FORM], verdicts: [UNCHECKED] });
    open();
    await start();
    const field = page.getByRole("textbox", { name: "Ваш ответ" });
    await field.fill("Me gustan las pelis.");
    await button("Проверить").click();
    await expect.element(page.getByText(UNCHECKED.reason)).toBeVisible();
    // It is no mistake: the answer is not struck through and there is no rule to read.
    expect(getComputedStyle(field.element()).textDecorationLine).toBe("none");
    await expect
      .element(page.getByRole("link", { name: "Открыть правило" }))
      .not.toBeInTheDocument();

    await button("Дальше").click();
    await expect.element(page.getByText("Впишите форму")).toBeVisible();
    expect(sent.find((s) => s.call === "answer")!.body).toMatchObject({
      number: 1,
      text: "Me gustan las pelis.",
    });
    // The preparation is asked for once, at the start.
    expect(sent.filter((s) => s.call === "rules")).toHaveLength(1);
  });

  const grammarWait = () => page.getByText("Готовим задания по грамматике, это займёт до минуты");

  it("waits for the preparation when there is no task before it", async () => {
    let prepare = () => {};
    const rules = new Promise<void>((resolve) => (prepare = resolve));
    const sent = api({ tasks: [undefined as unknown as object, FORM], held: { rules } });
    open();
    await start();
    await expect.element(grammarWait()).toBeVisible();
    await expect.element(page.getByText("Загрузка…")).not.toBeInTheDocument();

    prepare();
    await expect.element(page.getByText("Впишите форму")).toBeVisible();
    await expect.element(grammarWait()).not.toBeInTheDocument();
    expect(sent.map((s) => s.call)).toEqual(["workouts", "rules", "next", "next"]);
  });

  it("shows «Загрузка…» while a session with a ready first task starts", async () => {
    let answer = () => {};
    const next = new Promise<void>((resolve) => (answer = resolve));
    api({ tasks: [FORM], held: { next } });
    open();
    await start();
    await expect.element(page.getByText("Загрузка…")).toBeVisible();
    await expect.element(grammarWait()).not.toBeInTheDocument();

    answer();
    await expect.element(page.getByText("Впишите форму")).toBeVisible();
  });

  it("shows the reason and «Повторить» when no task can be prepared", async () => {
    const reason = "Не получилось подготовить задания по правилам. Попробуйте ещё раз.";
    api({ tasks: [], preparation: { reason } });
    open();
    await start();
    await expect.element(page.getByText(reason)).toBeVisible();
    await expect.element(button("Повторить")).toBeVisible();
  });
});

describe("a phone 360 px wide, with rule tasks", () => {
  // A long German word, which has no place to break.
  const word = "Aufenthaltsgenehmigungsbehörde";

  it("has no sideways scroll in «Разложи по группам»", async () => {
    await page.viewport(360, 800);
    await session({
      tasks: [{ ...SORT, number: 1, groups: ["der", "die", "das"], words: [word, "Stadt"] }],
      verdicts: [RULED[0]!],
    });
    await expect.element(block("die")).toBeVisible();
    phoneFits();
    await block("der").click();
    // The groups stand side by side with one size, also when one holds a long word.
    // A tenth of a pixel hides how the browser rounds three equal columns.
    const boxes = ["der", "die", "das"].map((g) => block(g).element().getBoundingClientRect());
    const sizes = boxes.map((box) =>
      [box.top, box.height, box.width].map((n) => n.toFixed(1)).join(" "),
    );
    expect(new Set(sizes).size).toBe(1);
    phoneFits();
    await block("die").click();
    // «Открыть правило» and «Дальше» stand under the verdict.
    await expect.element(page.getByRole("link", { name: "Открыть правило" })).toBeVisible();
    phoneFits();
  });

  it("has no sideways scroll in «Найди ошибку»", async () => {
    await page.viewport(360, 800);
    await session({
      tasks: [{ ...ERROR, number: 2, words: ["Die", word] }],
      verdicts: [RULED[2]!],
    });
    await block(word).click();
    await expect.element(button("Дальше")).toBeVisible();
    phoneFits();
  });

  it("has no sideways scroll in «Ответьте собеседнику»", async () => {
    await page.viewport(360, 800);
    await session({
      tasks: [{ ...REPLY, question: `${word}?` }],
      verdicts: [{ ...FITS_NOT, sample: word }],
    });
    await page.getByRole("textbox", { name: "Ваш ответ" }).fill(word);
    phoneFits();
    await button("Проверить").click();
    await expect.element(page.getByText("Ответ не подходит")).toBeVisible();
    phoneFits();
  });

  it("has no sideways scroll in «Измени предложение»", async () => {
    await page.viewport(360, 800);
    await session({ tasks: [{ ...CHANGE, number: 3, sentence: word }], verdicts: [UNCHECKED] });
    await page.getByRole("textbox", { name: "Ваш ответ" }).fill(word);
    phoneFits();
    await button("Проверить").click();
    await expect.element(page.getByText(UNCHECKED.reason)).toBeVisible();
    phoneFits();
  });
});

describe("a phone 360 px wide", () => {
  it("shows every screen of a session with no sideways scroll", async () => {
    await page.viewport(360, 800);
    // A long German word, which has no place to break.
    const word = "Aufenthaltsgenehmigungsbehörde";
    api({
      tasks: [
        { ...CHOICE, word, options: [word, "одеяло"] },
        { ...PAIRS, words: [word, "la sábana", "la almohada"] },
      ],
      verdicts: [{ ...WRONG, rightAnswers: [{ word, translation: "одеяло" }] }, VERDICTS[1]!],
      returns: [{ word, translation: "разрешение на пребывание", days: 14 }],
    });
    open();
    await expect.element(button("Начать: 30 минут")).toBeVisible();
    phoneFits();

    await start();
    await button("Показать подсказку").click();
    await expect.element(button("Показать ответ")).toBeVisible();
    phoneFits();
    await button(/^Aufenthalts/).click();
    await expect.element(button("Дальше")).toBeVisible();
    phoneFits();

    await button("Дальше").click();
    for (const name of [/^Aufenthalts/, /^одеяло/, /^la sábana/, /^простыня/]) {
      await button(name).click();
    }
    await button(/^la almohada/).click();
    await button(/^подушка/).click();
    await expect.element(page.getByText("Верно, запомнили")).toBeVisible();
    phoneFits();

    await button("Дальше").click();
    await expect.element(page.getByRole("heading", { name: "Готово" })).toBeVisible();
    phoneFits();
  });

  it("keeps each word of «Что вернётся» whole", async () => {
    await page.viewport(360, 800);
    api({ tasks: [CHOICE] });
    open();
    await start();
    await button(/^простыня/).click();
    await button("Дальше").click();
    await expect.element(page.getByRole("heading", { name: "Что вернётся" })).toBeVisible();
    for (const text of RETURNS.flatMap((r) => [r.word, r.translation])) {
      // A range has one box for each line of its text.
      const lines = document.createRange();
      lines.selectNodeContents(page.getByText(text, { exact: true }).element());
      expect(lines.getClientRects(), text).toHaveLength(1);
    }
  });
});

describe("a phone 360 px wide, with long words to build and write", () => {
  it("has no sideways scroll", async () => {
    await page.viewport(360, 800);
    const word = "Aufenthaltsgenehmigungsbehörde";
    api({
      tasks: [
        { ...GAP, before: "Die ", options: [word, "Stadt"] },
        { ...SENTENCE, blocks: [word, "die"] },
        { ...WRITE, translation: "разрешительный".repeat(3) },
        { ...LETTERS, letters: [...word] },
      ],
      verdicts: BUILT,
    });
    open();
    await start();
    await expect.element(block(word)).toBeVisible();
    phoneFits();

    await block("Stadt").click();
    await button("Дальше").click();
    await block(word).click();
    await expect.element(button("Проверить")).toBeVisible();
    phoneFits();

    await button("Проверить").click();
    await button("Дальше").click();
    await page.getByRole("textbox", { name: "Ваш ответ" }).fill(word);
    phoneFits();

    await button("Проверить").click();
    await button("Дальше").click();
    // Thirty letters and their places stand in one row.
    await block("f").click();
    phoneFits();
  });

  it("has no sideways scroll when the red pen corrects long wrong answers", async () => {
    await page.viewport(360, 800);
    const word = "Aufenthaltsgenehmigungsbehörde";
    const wrong = (right: string) => ({
      ...WRONG,
      rightAnswers: [{ word: right, translation: "учреждение" }],
    });
    api({
      tasks: [
        { ...GAP, before: "Die ", options: [word, "Stadt"] },
        { ...SENTENCE, blocks: [word, "die"] },
        WRITE,
      ],
      verdicts: [wrong(word), wrong(`die ${word}`), wrong(`die ${word}`)],
    });
    open();
    await start();
    await block(word).click();
    await expect.element(button("Дальше")).toBeVisible();
    phoneFits();

    await button("Дальше").click();
    await block(word).click();
    await block("die").click();
    await button("Проверить").click();
    await expect.element(button("Дальше")).toBeVisible();
    phoneFits();

    await button("Дальше").click();
    await field().fill(`${word} ${word}`);
    await button("Проверить").click();
    await expect.element(button("Дальше")).toBeVisible();
    phoneFits();
  });
});

describe("«Соберите слово из букв» in one row", () => {
  const tiles = () => [
    ...page.getByRole("group", { name: "Из чего собрать" }).element().querySelectorAll("button"),
  ];
  /** The cells of the answer, and those of the copy that holds the line of the pen. */
  const cells = () => [
    ...page
      .getByRole("group", { name: "Ваш ответ" })
      .element()
      .querySelectorAll('[data-slot="cell"]'),
  ];
  const box = (element: Element) => element.getBoundingClientRect();
  const oneRow = () => expect(new Set(cells().map((cell) => box(cell).top)).size).toBe(1);
  const tapTiles = () => {
    for (const tile of tiles()) flushSync(() => tile.click());
  };
  const lettersInCells = () => {
    for (const cell of cells().filter((c) => c.textContent)) {
      const text = document.createRange();
      text.selectNodeContents(cell.querySelector("button > span")!);
      const letter = text.getBoundingClientRect();
      const { left, right, top, bottom } = box(cell);
      expect(letter.left, cell.textContent).toBeGreaterThanOrEqual(left);
      expect(letter.right, cell.textContent).toBeLessThanOrEqual(right);
      expect(letter.top, cell.textContent).toBeGreaterThanOrEqual(top);
      expect(letter.bottom, cell.textContent).toBeLessThanOrEqual(bottom);
    }
  };

  it("shows square cells of 48 px for a short word, empty and filled", async () => {
    await page.viewport(360, 800);
    await session({ tasks: [LETTERS] });
    await expect.element(block("g")).toBeVisible();
    const square = () => {
      for (const cell of cells()) expect([box(cell).width, box(cell).height]).toEqual([48, 48]);
    };
    square();
    tapTiles();
    square();
    oneRow();
  });

  it.each([
    ["vitrocerámica", [..."vitrocerámica"]],
    ["a word of 30 letters", [..."Aufenthaltsgenehmigungsbehörde"]],
    ["Serbian letters", ["dž", "nj", "lj", ..."mwšđčćžaeiou", "dž", "nj", "lj"]],
  ])("keeps the cells in one row on a phone 360 px wide: %s", async (_, letters) => {
    await page.viewport(360, 800);
    const word = letters.join("");
    await session({
      tasks: [{ ...LETTERS, letters }],
      verdicts: [{ ...WRONG, rightAnswers: [{ word: `die ${word}`, translation: "кот" }] }],
    });
    await expect.element(button("Проверить")).toBeVisible();
    const whole = () => {
      oneRow();
      phoneFits();
      for (const tile of tiles()) {
        expect(box(tile).width).toBeGreaterThanOrEqual(44);
        expect(box(tile).height).toBeGreaterThanOrEqual(44);
      }
    };
    whole();
    tapTiles();
    whole();
    lettersInCells();

    // The red pen crosses out the word, and the blue one writes the right word over it.
    await button("Проверить").click();
    await expect.element(button("Дальше")).toBeVisible();
    oneRow();
    phoneFits();
    lettersInCells();
    const written = document.querySelector('[data-slot="pen-write"]')!;
    const parts = [...written.querySelectorAll("span")];
    // Every word has its own part, which keeps it on one line.
    expect(parts.map((part) => part.textContent)).toEqual(["die", word]);
    for (const part of parts) {
      // A range has one box for each line of its text.
      const lines = document.createRange();
      lines.selectNodeContents(part);
      expect(lines.getClientRects(), part.textContent).toHaveLength(1);
      expect(box(part).right).toBeLessThanOrEqual(box(written.parentElement!).right);
    }
  });
});

/**
 * A drawing as a picture of a task has one, 512 × 512: on white, a box of a navy line from 120 to
 * 392 with a pale blue shade on its right. Left of the line, 2 pale pixels stand for its soft edge.
 */
const DRAWING = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">' +
    '<rect width="512" height="512" fill="white"/>' +
    '<rect x="128" y="128" width="256" height="256" fill="none" stroke="navy" stroke-width="16"/>' +
    '<rect x="264" y="136" width="112" height="240" fill="lightblue"/>' +
    '<rect x="118" y="128" width="2" height="256" fill="lightblue"/>' +
    "</svg>",
)}`;
const PICTURE = {
  kind: "picture",
  number: 1,
  word: "la manta",
  pictures: ["a", "b", "c", "d"].map((id) => ({ id, url: DRAWING })),
};
/** The task of a picture that the browser cannot read. */
const BROKEN = {
  ...PICTURE,
  pictures: [...PICTURE.pictures.slice(1), { id: "x", url: "data:image/gif;base64,AAAA" }],
};

describe("«Выберите картинку»", () => {
  /** The red, green, blue and opacity that a colour of CSS paints. */
  const painted = (colour: string) => {
    const canvas = document.createElement("canvas").getContext("2d")!;
    canvas.fillStyle = colour;
    canvas.fillRect(0, 0, 1, 1);
    return [...canvas.getImageData(0, 0, 1, 1).data];
  };
  const skips = (sent: ReturnType<typeof api>) =>
    sent.filter((s) => s.call === "next").map((s) => s.body["skipPictures"]);

  /** How opaque the paper, the shade and the line of a drawing are at pixels of its middle row. */
  const masked = async (drawing: Element, at: number[]) => {
    const layers = await Promise.all(
      [...drawing.querySelectorAll("mask image")].map(async (mask) => {
        const image = new Image();
        image.src = mask.getAttribute("href")!;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 512;
        const context = canvas.getContext("2d")!;
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 256, 512, 1).data;
      }),
    );
    return at.map((x) => layers.map((row) => row[4 * x + 3]));
  };
  const style = (element: Element) => getComputedStyle(element);
  const token = (name: string) => painted(style(document.documentElement).getPropertyValue(name));

  it("shows four drawings two in a row on the sheet, in the colours of the theme", async () => {
    await page.viewport(360, 800);
    await session({ tasks: [PICTURE] });
    const drawn = () => button("Вариант 4").element().querySelectorAll("rect[data-layer]");
    await expect.poll(() => drawn().length).toBe(3);
    phoneFits();
    const tops = [1, 2, 3, 4].map(
      (i) => button(`Вариант ${i}`).element().getBoundingClientRect().top,
    );
    expect(tops[1]).toBe(tops[0]);
    expect(tops[3]).toBe(tops[2]);
    expect(tops[2]).toBeGreaterThan(tops[0]!);

    // No square stands behind a drawing: the squares of the sheet show around it.
    const answer = button("Вариант 4").element();
    for (const part of [answer, ...answer.querySelectorAll("span, svg")])
      expect(painted(style(part).backgroundColor)[3]).toBe(0);
    const drawing = answer.querySelector("svg")!;
    const { width, height } = drawing.getBoundingClientRect();
    expect(height).toBeCloseTo(width);

    // The paper, the shade and the line at each pixel.
    expect(await masked(drawing, [40, 118, 119, 128, 192, 320])).toEqual([
      [0, 0, 0], // the white round the drawing is see-through
      [0, 0, 0], // the soft edge of the line leaves no pale ring
      [255, 0, 255], // the line is 1 px wider
      [255, 0, 255], // the line
      [255, 0, 0], // white inside the drawing is paper
      [255, 255, 0], // the shade
    ]);

    const root = document.documentElement;
    const before = root.dataset["theme"];
    const shades = ["light", "dark"].map((theme) => {
      root.dataset["theme"] = theme;
      const fills = [...drawn()].map((layer) => painted(style(layer).fill));
      expect(fills).toEqual([token("--card"), token("--picture-shade"), token("--brand")]);
      return fills[1];
    });
    // The next tests draw their screens in the theme of the run.
    root.dataset["theme"] = before;
    expect(shades[1]).not.toEqual(shades[0]);
  });

  it("draws a circle round the tapped picture and round the right one", async () => {
    const right = { word: "la manta", translation: "одеяло", picture: "b" };
    const sent = await session({
      tasks: [PICTURE],
      verdicts: [{ ...WRONG, rightAnswers: [right] }],
    });
    const oval = (i: number) => style(button(`Вариант ${i}`).element().lastElementChild!);
    await expect.element(button("Вариант 4")).toBeVisible();
    expect(oval(3).opacity).toBe("0");
    await button("Вариант 3").hover();
    expect(oval(3).opacity).toBe("0.55");

    await button("Вариант 1").click();
    await expect.element(page.getByText("Правильно: la manta — одеяло")).toBeVisible();
    expect(answers(sent)).toMatchObject([{ number: 1, choice: "a" }]);
    expect([oval(1).opacity, oval(2).opacity, oval(4).opacity]).toEqual(["1", "1", "0"]);
    expect(painted(oval(1).color)).toEqual(token("--changed"));
    expect(painted(oval(2).color)).toEqual(token("--brand"));
    // No yellow square and no red line.
    for (const i of [1, 2]) {
      const answer = button(`Вариант ${i}`).element();
      expect(painted(style(answer).backgroundColor)[3]).toBe(0);
      expect(answer.querySelector("del")).toBeNull();
    }
  });

  it("swaps a task whose picture does not load, and asks for no more", async () => {
    const tasks = [BROKEN, { ...CHOICE, number: 2 }, { ...PAIRS, number: 3 }];
    const sent = await session({ tasks });
    await expect.element(page.getByText("Выберите перевод")).toBeVisible();
    expect(answers(sent)).toEqual([]);

    await button(/^простыня/).click();
    await button("Дальше").click();
    await expect.element(page.getByText("Найдите пары")).toBeVisible();
    expect(skips(sent)).toEqual([undefined, true, true]);
  });

  it("goes back to the start when it is closed after such a swap with no answer", async () => {
    await session({ tasks: [BROKEN, { ...CHOICE, number: 2 }] });
    await expect.element(page.getByText("Выберите перевод")).toBeVisible();
    await button("Закончить").click();
    await expect.element(button("Начать: 10 минут")).toBeVisible();
  });
});

/** What each request for a task said about voice. */
const noVoice = (sent: ReturnType<typeof api>) =>
  sent.filter((s) => s.call === "next").map((s) => s.body.noVoice);

describe("«Переведите вслух»", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const say = async () => {
    await button("Говорить").click();
    await button("Стоп").click();
    await expect.element(page.getByText("Приложение услышало")).toBeVisible();
  };

  it("shows the heard text, records again, then checks it", async () => {
    microphone();
    const sent = await session({
      tasks: [SPEAK],
      heard: [{ text: "la manta", again: true }, { text: "la manta roja" }],
      verdicts: [SAID],
    });
    await say();
    await expect.element(page.getByText("la manta", { exact: true })).toBeVisible();
    await button("Сказать ещё раз").click();
    await button("Стоп").click();
    await expect.element(page.getByText("la manta roja")).toBeVisible();
    expect(answers(sent)).toEqual([]);

    await button("Проверить").click();
    await expect.element(page.getByText("Ответ не подходит")).toBeVisible();
    await expect.element(button("Дальше")).toBeVisible();
    expect(answers(sent)).toMatchObject([{ number: 1, checkHeard: true }]);
    const recordings = sent.filter((s) => s.call === "heard");
    expect(recordings.map((s) => s.body.number)).toEqual(["1", "1"]);
    expect(recordings[0]!.body.recording).toBeInstanceOf(File);
  });

  it("stops a recording of 30 seconds", async () => {
    microphone();
    const timers = vi.spyOn(window, "setTimeout");
    await session({ tasks: [SPEAK] });
    await button("Говорить").click();
    await expect.element(button("Стоп")).toBeVisible();
    // The end of the time, without the wait.
    const limit = timers.mock.calls.find(([, ms]) => ms === 30_000)![0] as () => void;
    limit();
    await expect.element(page.getByText("Приложение услышало")).toBeVisible();
  });

  it("gives a task with text after «Сейчас не могу говорить», with no answer", async () => {
    const sent = await session({ tasks: [SPEAK, { ...CHOICE, number: 2 }] });
    await button("Сейчас не могу говорить").click();
    await expect.element(page.getByText("Выберите перевод")).toBeVisible();
    expect(noVoice(sent)).toEqual([undefined, true]);
    expect(answers(sent)).toEqual([]);
  });

  it.each([
    ["NotAllowedError", "Нет доступа к микрофону."],
    ["NotFoundError", "Микрофон не найден."],
  ])("turns voice off when the microphone gives %s", async (refusal, reason) => {
    microphone(refusal);
    const sent = await session({ tasks: [SPEAK, { ...CHOICE, number: 2 }] });
    await button("Говорить").click();
    await expect.element(page.getByText(reason, { exact: false })).toBeVisible();
    await button("Дальше").click();
    await expect.element(page.getByText("Выберите перевод")).toBeVisible();
    expect(noVoice(sent)).toEqual([undefined, true]);
  });

  it("sends a failed recording again by «Попробовать ещё раз»", async () => {
    microphone();
    const sent = await session({
      tasks: [SPEAK],
      heard: [{ text: "", retry: RETRY }, { text: "la manta roja" }],
    });
    await record();
    await expect.element(page.getByText(RETRY)).toBeVisible();
    await expect.element(field()).toBeVisible();
    await expect.element(button("Говорить")).not.toBeInTheDocument();

    await button("Попробовать ещё раз").click();
    await expect.element(page.getByText("la manta roja")).toBeVisible();
    await expect.element(page.getByText(RETRY)).not.toBeInTheDocument();
    await expect.element(button("Сказать ещё раз")).not.toBeInTheDocument();
    const [first, second] = sent.filter((s) => s.call === "heard");
    expect(second!.body.recording).toEqual(first!.body.recording);
  });

  it("checks a typed translation after two failures, then says why voice is off", async () => {
    microphone();
    const sent = await session({
      tasks: [SPEAK, { ...CHOICE, number: 2 }],
      heard: [
        { text: "", retry: RETRY },
        { text: "", voiceOff: NOT_HEARD_AGAIN },
      ],
      voiceEnds: [undefined, FAILED_VOICE],
      verdicts: [SAID],
    });
    await record();
    await button("Попробовать ещё раз").click();
    await expect.element(page.getByText(NOT_HEARD_AGAIN)).toBeVisible();
    await expect.element(button("Попробовать ещё раз")).not.toBeInTheDocument();
    await expect.element(button("Говорить")).not.toBeInTheDocument();
    // The translation waits for its text.
    await expect.element(button("Дальше")).not.toBeInTheDocument();

    await field().fill("La manta roja.");
    await button("Проверить").click();
    await expect.element(page.getByText("Ответ не подходит")).toBeVisible();
    expect(answers(sent)).toMatchObject([{ number: 1, text: "La manta roja." }]);
    await button("Дальше").click();
    await expect.element(page.getByText(FAILED_VOICE)).toBeVisible();
    expect(noVoice(sent)).toEqual([undefined, true]);
  });

  it("keeps a failed translation for typing after «Сейчас не могу говорить»", async () => {
    microphone();
    const sent = await session({ tasks: [SPEAK], heard: [{ text: "", retry: RETRY }] });
    await record();
    await button("Сейчас не могу говорить").click();
    await expect.element(button("Попробовать ещё раз")).not.toBeInTheDocument();
    await expect.element(field()).toBeVisible();
    expect(noVoice(sent)).toEqual([undefined]);
  });

  it("sends the same recording again by «Повторить»", async () => {
    microphone();
    const sent = await session({ tasks: [SPEAK], failures: { heard: 1 } });
    await button("Говорить").click();
    await button("Стоп").click();
    await button("Повторить").click();
    await expect.element(page.getByText("Приложение услышало")).toBeVisible();
    const [first, second] = sent.filter((s) => s.call === "heard");
    expect(second!.body.recording).toEqual(first!.body.recording);
  });

  it("asks for no voice from the start in a browser that cannot record", async () => {
    vi.stubGlobal("MediaRecorder", undefined);
    const sent = await session({ tasks: [CHOICE] });
    await expect.element(page.getByText("Выберите перевод")).toBeVisible();
    expect(noVoice(sent)).toEqual([true]);
  });
});

describe("«Ответьте собеседнику» by voice", () => {
  beforeEach(() => microphone());
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const question = () => page.getByText(REPLY.question);
  const heardTitle = () => page.getByText("Приложение услышало");
  const NEXT = { ...CHOICE, number: 4 };

  it("shows the heard text, records again, then checks what it showed", async () => {
    const sent = await session({
      tasks: [REPLY],
      heard: [{ text: "en la mesa", again: true }, { text: "en la cama" }],
      verdicts: [FITS],
    });
    await record();
    await expect.element(page.getByText("en la mesa")).toBeVisible();
    await record("Сказать ещё раз");
    await expect.element(page.getByText("en la cama")).toBeVisible();
    await expect.element(page.getByText("en la mesa")).not.toBeInTheDocument();
    // The session cannot pay one more recording.
    await expect.element(button("Сказать ещё раз")).not.toBeInTheDocument();
    expect(answers(sent)).toEqual([]);

    await button("Проверить").click();
    await expect.element(page.getByText("Ответ подходит")).toBeVisible();
    await expect.element(page.getByText(SAMPLE)).toBeVisible();
    await expect.element(page.getByText("en la cama")).toBeVisible();
    await expect.element(field()).not.toBeInTheDocument();
    expect(answers(sent)).toMatchObject([{ number: 3, checkHeard: true }]);
    expect(answers(sent)[0]).not.toHaveProperty("text");
  });

  it("checks either the typed text or the heard one, whichever it shows", async () => {
    const sent = await session({ tasks: [REPLY], verdicts: [FITS] });
    await field().fill("En la mesa.");
    await record();
    await expect.element(field()).toHaveValue("");
    await expect.element(heardTitle()).toBeVisible();
    await field().fill("En la cama.");
    await expect.element(heardTitle()).not.toBeInTheDocument();

    await button("Проверить").click();
    await expect.element(page.getByText("Ответ подходит")).toBeVisible();
    expect(answers(sent)).toMatchObject([{ number: 3, text: "En la cama." }]);
    expect(answers(sent)[0]).not.toHaveProperty("checkHeard");
  });

  it("counts nothing and says so when it hears nothing", async () => {
    const sent = await session({ tasks: [REPLY], heard: [{ text: "", again: true }] });
    await record();
    await expect.element(page.getByText("Ничего не слышно. Скажите ещё раз.")).toBeVisible();
    await expect.element(button("Проверить")).toBeDisabled();
    expect(answers(sent)).toEqual([]);
  });

  it("keeps the question for typing after «Сейчас не могу говорить»", async () => {
    const sent = await session({ tasks: [REPLY, NEXT], verdicts: [FITS] });
    await button("Сейчас не могу говорить").click();
    await expect.element(button("Говорить")).not.toBeInTheDocument();
    await expect.element(question()).toBeVisible();

    await field().fill("En la cama.");
    await button("Проверить").click();
    await button("Дальше").click();
    await expect.element(page.getByText("Выберите перевод")).toBeVisible();
    expect(noVoice(sent)).toEqual([undefined, true]);
  });

  it.each([
    ["NotAllowedError", "Нет доступа к микрофону."],
    ["NotFoundError", "Микрофон не найден."],
  ])("keeps the question when the microphone gives %s", async (refusal, reason) => {
    microphone(refusal);
    await session({ tasks: [REPLY] });
    await button("Говорить").click();
    await expect.element(page.getByText(reason, { exact: false })).toBeVisible();
    await expect.element(question()).toBeVisible();
    await expect.element(field()).toBeVisible();
    await expect.element(button("Говорить")).not.toBeInTheDocument();
    await expect.element(button("Дальше")).not.toBeInTheDocument();
  });

  it("keeps the question for typing when recognition fails twice", async () => {
    const sent = await session({
      tasks: [REPLY],
      heard: [
        { text: "", retry: RETRY },
        { text: "", voiceOff: NOT_HEARD_AGAIN },
      ],
      verdicts: [FITS],
    });
    await record();
    await expect.element(page.getByText(RETRY)).toBeVisible();
    await button("Попробовать ещё раз").click();
    await expect.element(page.getByText(NOT_HEARD_AGAIN)).toBeVisible();
    await expect.element(question()).toBeVisible();
    await expect.element(button("Говорить")).not.toBeInTheDocument();
    await expect.element(button("Дальше")).not.toBeInTheDocument();

    await field().fill("En la cama.");
    await button("Проверить").click();
    await expect.element(page.getByText("Ответ подходит")).toBeVisible();
    expect(answers(sent)).toMatchObject([{ number: 3, text: "En la cama." }]);
  });

  it("says with a new task why the session gives no more voice, and only there", async () => {
    await session({
      tasks: [CHOICE, { ...REPLY, noRecording: true }, NEXT],
      voiceEnds: [undefined, SPENT_VOICE],
      verdicts: [WRONG, FITS],
    });
    await button(/^простыня/).click();
    await button("Дальше").click();
    await expect.element(page.getByText(SPENT_VOICE)).toBeVisible();
    await expect.element(field()).toBeVisible();
    await expect.element(button("Говорить")).not.toBeInTheDocument();
    await expect.element(button("Сейчас не могу говорить")).not.toBeInTheDocument();

    await field().fill("En la cama.");
    await button("Проверить").click();
    await button("Дальше").click();
    await expect.element(page.getByText("Выберите перевод")).toBeVisible();
    await expect.element(page.getByText(SPENT_VOICE)).not.toBeInTheDocument();
  });

  it("shows no «Говорить» in a browser that cannot record", async () => {
    vi.stubGlobal("MediaRecorder", undefined);
    await session({ tasks: [REPLY] });
    await expect.element(field()).toBeVisible();
    await expect.element(button("Говорить")).not.toBeInTheDocument();
    await expect.element(button("Сейчас не могу говорить")).not.toBeInTheDocument();
  });
});

describe("«Уже знаю» in a session", () => {
  const marks = (sent: ReturnType<typeof api>) =>
    sent.filter((s) => s.call === "known").map((s) => s.body);

  it("gives the next task in place of one with no answer, and offers «Отменить»", async () => {
    const sent = await session({ tasks: [CHOICE, PAIRS] });
    await button("Уже знаю").click();
    await expect.element(page.getByText("Найдите пары")).toBeVisible();
    await expect.element(page.getByText("Слово «la manta» отмечено «Знаю»")).toBeVisible();

    await button("Отменить").click();
    await vi.waitFor(() => expect(marks(sent)).toEqual([{ known: true }, { known: false }]));
    expect(answers(sent)).toEqual([]);
  });

  it("keeps a task with an answer, with the mark in place of the button", async () => {
    const sent = await session({ tasks: [CHOICE] });
    await button(/^простыня/).click();
    await expect.element(page.getByText("Правильно: la manta — одеяло")).toBeVisible();

    await button("Уже знаю").click();
    await expect.element(page.getByText("Знаю", { exact: true })).toBeVisible();
    await expect.element(page.getByText(/Слово вернётся/)).not.toBeInTheDocument();
    await button("Отменить").click();
    await expect.element(button("Уже знаю")).toBeVisible();
    expect(sent.filter((s) => s.call === "next")).toHaveLength(1);
  });
});

describe("«Домашка»", () => {
  const read = HOMEWORK.read!;
  const checked = {
    ...HOMEWORK,
    read: {
      ...read,
      choices: [{ ...read.choices[0]!, chosen: 1, answer: 1 }],
      questions: [{ ...read.questions[0]!, text: "She has moved.", right: true }],
      checked: true,
    },
  };

  it("saves the answers, checks the part, goes on and leaves", async () => {
    const sent = api({ checkedHomework: checked });
    open();
    await button("Продолжить: Дом и комнаты").click();
    await expect.element(page.getByRole("heading", { name: "Письмо от Kate" })).toBeVisible();
    expectFullSheets();
    await button("small").click();
    await page.getByRole("textbox", { name: "Ответ на вопрос 2" }).fill("She has moved.");
    await button("Проверить").click();
    await expect.element(page.getByText("Верно 2 из 2")).toBeVisible();
    // The answers reach the server before the check.
    const calls = sent.filter((s) => s.call === "answers" || s.call === "check");
    expect(calls.at(-1)).toEqual({ call: "check", body: { part: "read" } });
    expect(Object.assign({}, ...calls.slice(0, -1).map((s) => s.body))).toEqual({
      choices: [1],
      questions: ["She has moved."],
    });

    await button("Дальше").click();
    await expect.element(page.getByRole("heading", { name: "Ответ Anna" })).toBeVisible();
    await page.getByRole("textbox", { name: "Пропуск 1: have / has" }).fill("have");
    await button("Выйти, ответы сохранятся").click();
    await expect.element(page.getByRole("heading", { name: "Тренажёр" })).toBeVisible();
    expect(sent.filter((s) => s.call === "answers").at(-1)!.body).toEqual({ gaps: ["have", ""] });
  });

  it("fits a phone 360 px wide with long words", async () => {
    await page.viewport(360, 800);
    const word = "Aufenthaltsgenehmigungsbehörde";
    api({
      homework: {
        ...HOMEWORK,
        title: word,
        read: { ...read, choices: [{ question: word, options: [word, "a", "b"] }] },
      },
    });
    open();
    await button("Продолжить: Дом и комнаты").click();
    await expect.element(button("Проверить")).toBeVisible();
    phoneFits();
    await button(/^Заполнить/).click();
    await expect.element(page.getByRole("heading", { name: "Ответ Anna" })).toBeVisible();
    phoneFits();
    await button(/^Написать/).click();
    await expect.element(page.getByRole("textbox", { name: "Ваше письмо" })).toBeVisible();
    phoneFits();
  });
});

describe("the break of a session", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("comes in 60 minutes after the current task", async () => {
    await page.viewport(360, 800);
    await timed(60, [CHOICE, PAIRS]);
    pass(30);
    // The task on the screen stays until the Learner goes on.
    await expect.element(page.getByText("30 из 60 мин")).toBeVisible();
    await button(/^простыня/).click();
    await button("Дальше").click();
    await expect.element(page.getByRole("heading", { name: "Перерыв" })).toBeVisible();
    phoneFits();

    await button("Продолжить").click();
    await expect.element(page.getByText("Найдите пары")).toBeVisible();
  });

  it("comes once, and its time does not count", async () => {
    const sent = await timed(60, [CHOICE, GAP, WRITE]);
    pass(30);
    await button(/^простыня/).click();
    await button("Дальше").click();
    await expect.element(page.getByRole("heading", { name: "Перерыв" })).toBeVisible();
    pass(10);
    await button("Продолжить").click();

    await block("como").click();
    await button("Дальше").click();
    await expect.element(page.getByText("Напишите слово")).toBeVisible();
    // The ten minutes of the break are not in the time the server gets.
    expect(sent.filter((s) => s.call === "next").map((s) => s.body["activeSeconds"])).toEqual([
      0, 1800, 1800,
    ]);
  });

  it.each([10, 30])("does not come in a session of %i minutes", async (minutes) => {
    await timed(minutes, [CHOICE, PAIRS]);
    pass(minutes - 1);
    await button(/^простыня/).click();
    await button("Дальше").click();
    await expect.element(page.getByText("Найдите пары")).toBeVisible();
  });
});

describe("the two sheets of the start screen", () => {
  const box = (name: string) =>
    page.getByRole("heading", { name }).element().getBoundingClientRect();

  it.each([
    ["side by side on a computer", 1280, true],
    ["one under another in a window narrower than 900 px", 880, false],
    ["one under another on a phone", 360, false],
  ])("are %s", async (_, width, beside) => {
    await page.viewport(width, 800);
    open();
    await expect.element(button("Посмотреть: Поездка")).toBeVisible();
    const [left, right] = [box("Тренажёр"), box("Домашка по уроку")];
    expect(right.left > left.right).toBe(beside);
    expect(right.top > left.bottom).toBe(!beside);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
  });
});

describe("pictures", () => {
  // The bar of a session follows the real time, so its width would differ from run to run. The
  // clock stands here, so a tick shows 0 seconds.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    vi.spyOn(performance, "now").mockImplementation(() => now);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("of the start screen", async () => {
    open();
    await expect.element(button("Начать: 30 минут")).toBeVisible();
    expectFullSheets();
    await matchScreen("trainer");
  });

  it("of the start screen on a phone", async () => {
    await page.viewport(360, 800);
    open();
    await expect.element(button("Начать: 30 минут")).toBeVisible();
    await matchScreen("trainer-phone", undefined, 360);
  });

  it("of the start screen with no words", async () => {
    open({ ready: false });
    await expect.element(page.getByText("Загрузите урок, и здесь появятся задания.")).toBeVisible();
    await matchScreen("trainer-empty");
  });

  it("of a wrong answer", async () => {
    api();
    open();
    await start();
    await button(/^простыня/).click();
    await expect.element(button("Дальше")).toBeVisible();
    await parkPointer();
    expectFullSheets();
    await matchScreen("trainer-wrong");
  });

  it("of an open hint", async () => {
    api();
    open();
    await start();
    await button("Показать подсказку").click();
    await expect.element(button("Показать ответ")).toBeVisible();
    await parkPointer();
    await matchScreen("trainer-hint");
  });

  it("of a right answer", async () => {
    api({ verdicts: [{ ...VERDICTS[1]!, rightAnswers: WRONG.rightAnswers, days: 3 }] });
    open();
    await start();
    await button(/^одеяло/).click();
    await expect.element(button("Дальше")).toBeVisible();
    await parkPointer();
    await matchScreen("trainer-right");
  });

  it("of «Найди пары» on a phone", async () => {
    await page.viewport(360, 800);
    api({ tasks: [{ ...PAIRS, number: 1 }] });
    open();
    await start();
    await button(/^la manta/).click();
    await button(/^одеяло/).click();
    await parkPointer();
    await matchScreen("trainer-pairs-phone", undefined, 360);
  });

  it("of «Слово из букв»", async () => {
    api({ tasks: [LETTERS] });
    open();
    await start();
    await block("g").click();
    await block("a").click();
    await parkPointer();
    await matchScreen("trainer-letters");
  });

  it("of a wrong word in «Пропуск в предложении»", async () => {
    api({
      tasks: [{ ...GAP, number: 1 }],
      verdicts: [
        {
          ...WRONG,
          rightAnswers: [{ word: "como", translation: "есть" }],
          explanation: [{ text: "«пить» — это", target: "bebo" }],
        },
      ],
    });
    open();
    await start();
    await block("bebo").click();
    await expect.element(button("Дальше")).toBeVisible();
    await parkPointer();
    await matchScreen("trainer-gap-wrong");
  });

  it("of «Собери предложение» on a phone", async () => {
    await page.viewport(360, 800);
    api({ tasks: [{ ...SENTENCE, number: 1 }] });
    open();
    await start();
    await block("Yo").click();
    await block("como").click();
    await parkPointer();
    await matchScreen("trainer-sentence-phone", undefined, 360);
  });

  it("of «Напиши слово»", async () => {
    api({ tasks: [{ ...WRITE, number: 1 }] });
    open();
    await start();
    await expect.element(button("Проверить")).toBeVisible();
    await parkPointer();
    await matchScreen("trainer-write");
  });

  it("of a heard phrase, on a phone", async () => {
    await page.viewport(360, 800);
    microphone();
    api({ tasks: [SPEAK] });
    open();
    await start();
    await button("Говорить").click();
    await button("Стоп").click();
    await expect.element(page.getByText("Приложение услышало")).toBeVisible();
    await parkPointer();
    await matchScreen("trainer-speak-phone", undefined, 360);
  });

  it("of a recording that was not recognised, on a phone", async () => {
    await page.viewport(360, 800);
    microphone();
    await session({ tasks: [SPEAK], heard: [{ text: "", retry: RETRY }] });
    await record();
    await expect.element(button("Попробовать ещё раз")).toBeVisible();
    await parkPointer();
    await matchScreen("trainer-recording-failed-phone", undefined, 360);
  });

  it("of a new task that says why voice is off", async () => {
    await session({
      tasks: [CHOICE, { ...REPLY, noRecording: true }],
      voiceEnds: [undefined, FAILED_VOICE],
      verdicts: [WRONG],
    });
    await button(/^простыня/).click();
    await button("Дальше").click();
    await expect.element(page.getByText(FAILED_VOICE)).toBeVisible();
    await parkPointer();
    await matchScreen("trainer-voice-off");
  });

  it("of the check of a said phrase", async () => {
    microphone();
    api({ tasks: [SPEAK], verdicts: [SAID] });
    open();
    await start();
    await button("Говорить").click();
    await button("Стоп").click();
    await button("Проверить").click();
    await expect.element(button("Дальше")).toBeVisible();
    await parkPointer();
    await matchScreen("trainer-speak-checked");
  });

  it("of a reply that fits", async () => {
    api({ tasks: [{ ...REPLY, number: 1 }], verdicts: [FITS] });
    open();
    await start();
    await page.getByRole("textbox", { name: "Ваш ответ" }).fill("En la cama.");
    await button("Проверить").click();
    await expect.element(button("Дальше")).toBeVisible();
    await parkPointer();
    await matchScreen("trainer-reply-right");
  });

  it("of a reply with a slip", async () => {
    const corrected = {
      ...FITS,
      correction: [
        { text: "La manta ", changed: false },
        { text: "está", changed: true },
        { text: " en la cama.", changed: false },
      ],
      note: "Слово «está» пишется со знаком над буквой.",
    };
    api({ tasks: [{ ...REPLY, number: 1 }], verdicts: [corrected] });
    open();
    await start();
    await page.getByRole("textbox", { name: "Ваш ответ" }).fill("La manta esta en la cama.");
    await button("Проверить").click();
    await expect.element(button("Дальше")).toBeVisible();
    await parkPointer();
    await matchScreen("trainer-reply-corrected");
  });

  it("of a reply that does not fit, on a phone", async () => {
    await page.viewport(360, 800);
    api({ tasks: [{ ...REPLY, number: 1 }], verdicts: [FITS_NOT] });
    open();
    await start();
    await page.getByRole("textbox", { name: "Ваш ответ" }).fill("Me gusta el pan.");
    await button("Проверить").click();
    await expect.element(button("Дальше")).toBeVisible();
    await parkPointer();
    await matchScreen("trainer-reply-wrong-phone", undefined, 360);
  });

  it("of the result", async () => {
    api({ tasks: [CHOICE] });
    open();
    await start();
    await button(/^простыня/).click();
    await button("Дальше").click();
    await expect.element(page.getByRole("heading", { name: "Готово" })).toBeVisible();
    expectFullSheets();
    await matchScreen("trainer-result");
  });

  it("of the result on a phone", async () => {
    await page.viewport(360, 800);
    api({ tasks: [CHOICE] });
    open();
    await start();
    await button(/^простыня/).click();
    await button("Дальше").click();
    await expect.element(page.getByRole("heading", { name: "Готово" })).toBeVisible();
    await matchScreen("trainer-result-phone", undefined, 360);
  });

  it("of «Разложи по группам» on a phone", async () => {
    await page.viewport(360, 800);
    api({ tasks: [{ ...SORT, number: 1 }] });
    open();
    await start();
    await block("la").click();
    await block("el").click();
    await parkPointer();
    await matchScreen("trainer-sort-phone", undefined, 360);
  });

  it("of a wrong form with «Открыть правило»", async () => {
    api({ tasks: [FORM], verdicts: RULED });
    open();
    await start();
    await page.getByRole("textbox", { name: "Ваш ответ" }).fill("tiene");
    await button("Проверить").click();
    await expect.element(page.getByRole("link", { name: "Открыть правило" })).toBeVisible();
    await parkPointer();
    await matchScreen("trainer-form-wrong");
  });

  it("of a found error", async () => {
    api({ tasks: [{ ...ERROR, number: 1 }], verdicts: [RULED[2]!] });
    open();
    await start();
    await block("gusta").click();
    await expect.element(button("Дальше")).toBeVisible();
    await parkPointer();
    await matchScreen("trainer-error-right");
  });

  it("of a found place of a missing preposition", async () => {
    api({
      tasks: [{ kind: "error", number: 1, words: ["El", "libro", "está", "encima", "la", "mesa"] }],
      verdicts: [
        {
          ...RULED[2]!,
          rightAnswers: [
            { word: "El libro está encima de la mesa.", translation: "Книга лежит на столе." },
          ],
        },
      ],
    });
    open();
    await start();
    await block("encima").click();
    await expect.element(button("Дальше")).toBeVisible();
    await parkPointer();
    await matchScreen("trainer-error-missing-word");
  });

  it("of «Измени предложение» on a phone", async () => {
    await page.viewport(360, 800);
    api({ tasks: [CHANGE] });
    open();
    await start();
    await page.getByRole("textbox", { name: "Ваш ответ" }).fill("Me gustan las películas.");
    await parkPointer();
    await matchScreen("trainer-change-phone", undefined, 360);
  });

  it("of an answer that nothing checked", async () => {
    api({ tasks: [CHANGE], verdicts: [UNCHECKED] });
    open();
    await start();
    await page.getByRole("textbox", { name: "Ваш ответ" }).fill("Me gustan las pelis.");
    await button("Проверить").click();
    await expect.element(button("Дальше")).toBeVisible();
    await parkPointer();
    await matchScreen("trainer-unchecked");
  });

  const openBreak = async () => {
    await timed(60, [CHOICE]);
    pass(30);
    await button(/^простыня/).click();
    await button("Дальше").click();
    await expect.element(page.getByRole("heading", { name: "Перерыв" })).toBeVisible();
    await parkPointer();
  };

  it("of the break", async () => {
    await openBreak();
    await matchScreen("trainer-break");
  });

  it("of the break on a phone", async () => {
    await page.viewport(360, 800);
    await openBreak();
    await matchScreen("trainer-break-phone", undefined, 360);
  });

  /** «Домашка» with «Прочитать» and «Заполнить» checked, one gap of it wrong. */
  const filled = {
    ...HOMEWORK,
    read: {
      ...HOMEWORK.read!,
      choices: [{ ...HOMEWORK.read!.choices[0]!, chosen: 1, answer: 1 }],
      questions: [{ ...HOMEWORK.read!.questions[0]!, text: "She has moved.", right: true }],
      checked: true,
    },
    gaps: {
      ...HOMEWORK.gaps!,
      gaps: [
        { hint: "have / has", text: "have", right: true },
        {
          hint: "there is / it is",
          text: "There is",
          right: false,
          wrong: "It is",
          reason: "«There is» говорит, что где-то что-то есть.",
        },
      ],
      checked: true,
    },
  };
  /** «Написать» checked with two fixes; «Заполнить» is not checked yet. */
  const written = {
    ...filled,
    gaps: HOMEWORK.gaps!,
    write: {
      ...HOMEWORK.write!,
      result: [
        { text: "My room is small. ", changed: false },
        {
          text: "There is",
          changed: true,
          number: 1,
          was: "It is",
          reason: "«There is» говорит, что где-то что-то есть.",
        },
        { text: " a bed and a wardrobe. The bed ", changed: false },
        {
          text: "is",
          changed: true,
          number: 2,
          was: "are",
          reason: "Кровать одна, поэтому «is».",
        },
        { text: " near the window. I want a new lamp.", changed: false },
      ],
      editable: true,
      checked: true,
    },
  };
  const done = {
    ...filled,
    write: { ...written.write, editable: false },
    done: true,
    returns: ["there is"],
  };

  describe.each([
    ["on a computer", 1280, ""],
    ["on a phone", 360, "-phone"],
  ])("of «Домашка» %s", (_, width, suffix) => {
    const openHomework = async (homework: object) => {
      await page.viewport(width, 800);
      api({ homework });
      open();
      await button("Продолжить: Дом и комнаты").click();
    };
    const shot = async (name: string) => {
      await parkPointer();
      await matchScreen(`homework-${name}${suffix}`, undefined, width);
    };

    it("shows «Прочитать» before the check", async () => {
      await openHomework(HOMEWORK);
      await button("small").click();
      await shot("read");
    });

    it("shows «Заполнить» after the check", async () => {
      await openHomework(filled);
      await button(/^Заполнить/).click();
      await expect.element(page.getByText("Верно 1 из 2")).toBeVisible();
      await shot("gaps-checked");
    });

    it("shows «Написать» after the check", async () => {
      await openHomework(written);
      await button(/^Написать/).click();
      await expect.element(button("Изменить текст")).toBeVisible();
      await shot("write-checked");
    });

    it("shows the result", async () => {
      await openHomework(done);
      await expect.element(page.getByRole("heading", { name: "Домашка сделана" })).toBeVisible();
      await shot("result");
    });
  });
});
