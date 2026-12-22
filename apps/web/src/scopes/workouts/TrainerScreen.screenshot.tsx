import { getTrainerGetStartQueryKey } from "@airepetitor/contract/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { LanguageCode } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { PROFILE, TRAINER_START } from "../../screenshot/fixtures.ts";
import { matchScreen, parkPointer, show } from "../../screenshot/harness.tsx";
import { TrainerScreen } from "./TrainerScreen.tsx";

const open = ({
  language = PROFILE.language,
  ready = true,
}: { language?: LanguageCode; ready?: boolean } = {}) =>
  show(<TrainerScreen />, {
    at: `/profiles/${PROFILE.id}/trainer`,
    route: "/profiles/:profileId/trainer",
    inProfile: { profile: { ...PROFILE, language }, materials: [] },
    seed: (put) => put(getTrainerGetStartQueryKey(PROFILE.id), { ...TRAINER_START, ready }),
  });

const CHOICE = {
  kind: "choice",
  number: 1,
  word: "la manta",
  options: ["простыня", "одеяло", "подушка", "пуховое одеяло"],
};
const PAIRS = {
  kind: "pairs",
  number: 2,
  words: ["la manta", "la sábana", "la almohada"],
  translations: ["подушка", "одеяло", "простыня"],
};
const VERDICTS = [
  { correct: false, rightAnswers: [{ word: "la manta", translation: "одеяло" }] },
  {
    correct: true,
    rightAnswers: [
      { word: "la manta", translation: "одеяло" },
      { word: "la sábana", translation: "простыня" },
      { word: "la almohada", translation: "подушка" },
    ],
  },
];

/** Answers the calls of a session in place of the API, and keeps what the screen sent. */
function api({
  tasks = [CHOICE, PAIRS] as object[],
  verdicts = VERDICTS,
  failures = {} as Record<string, number>,
} = {}) {
  const sent: { call: string; body: Record<string, unknown> }[] = [];
  let given = 0;
  let checked = 0;
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const call = String(input).split("/trainer")[1]!.split("/").at(-1) || "start";
    sent.push({ call, body: init?.body ? JSON.parse(String(init.body)) : {} });
    const reply = (status: number, data: object) =>
      Promise.resolve(new Response(JSON.stringify(data), { status }));
    if (failures[call]) {
      failures[call]--;
      return reply(500, {});
    }
    if (call === "workouts") return reply(201, { id: "w1", minutes: 10 });
    if (call === "next") return reply(200, { task: tasks[given++] });
    if (call === "answer") return reply(200, verdicts[checked++]!);
    if (call === "w1") return reply(200, { minutes: 1, tasks: 2, rightFirst: 1 });
    return reply(200, TRAINER_START);
  });
  return sent;
}

const button = (name: RegExp | string) => page.getByRole("button", { name });
const start = () => button(/^10 минут/).click();
const phoneFits = () => expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);

describe("a session", () => {
  it("gives a task, checks the answer, goes on and shows the result", async () => {
    const sent = api();
    open();
    await start();
    await expect.element(page.getByText("Выберите перевод")).toBeVisible();

    await button(/^простыня/).click();
    await expect.element(page.getByText("Правильно: la manta — одеяло")).toBeVisible();

    await button("Дальше").click();
    await expect.element(page.getByText("Найдите пары")).toBeVisible();
    for (const name of [/^la manta/, /^одеяло/, /^простыня/, /^la sábana/])
      await button(name).click();
    await button(/^la almohada/).click();
    await button(/^подушка/).click();
    await expect.element(page.getByText("Верно, запомнили")).toBeVisible();
    expect(sent.filter((s) => s.call === "answer").map((s) => s.body)).toMatchObject([
      { number: 1, choice: "простыня" },
      { number: 2, pairs: ["одеяло", "простыня", "подушка"] },
    ]);

    // No task left: the time is over.
    await button("Дальше").click();
    await expect.element(page.getByRole("heading", { name: "Готово" })).toBeVisible();
    await expect.element(page.getByText("2 задания за 1 минуту.", { exact: false })).toBeVisible();

    await button("Ещё 10 минут").click();
    await expect
      .poll(() => sent.filter((s) => s.call === "workouts").map((s) => s.body))
      .toEqual([{ minutes: 10 }, { minutes: 10 }]);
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
    await expect.element(page.getByText("Сколько у вас есть времени?")).toBeVisible();
  });

  it("shows Serbian words in Cyrillic by the switch", async () => {
    api({ tasks: [{ ...CHOICE, word: "voda" }] });
    open({ language: "sr" });
    await start();
    await button("Ћирилица").click();
    await expect.element(page.getByText("вода", { exact: true })).toBeVisible();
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
      verdicts: [{ correct: false, rightAnswers: [{ word, translation: "одеяло" }] }, VERDICTS[1]!],
    });
    open();
    await expect.element(button(/^60 минут/)).toBeVisible();
    phoneFits();

    await start();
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
});

describe("pictures", () => {
  // The bar of a session follows the real time, so its width would differ from run to run. With no
  // tick of the clock, a picture shows 0 seconds.
  beforeEach(() => void vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] }));
  afterEach(() => void vi.useRealTimers());

  it("of the start screen", async () => {
    open();
    await expect.element(button(/^60 минут/)).toBeVisible();
    await matchScreen("trainer");
  });

  it("of the start screen on a phone", async () => {
    await page.viewport(360, 800);
    open();
    await expect.element(button(/^60 минут/)).toBeVisible();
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
    await matchScreen("trainer-wrong");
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

  it("of the result", async () => {
    api({ tasks: [CHOICE] });
    open();
    await start();
    await button(/^простыня/).click();
    await button("Дальше").click();
    await expect.element(page.getByRole("heading", { name: "Готово" })).toBeVisible();
    await matchScreen("trainer-result");
  });
});
