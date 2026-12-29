import {
  getTrainerGetStartQueryKey,
  getTrainerListHomeworkQueryKey,
} from "@airepetitor/contract/react-query";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Outlet, Route, Routes, matchRoutes } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type * as SerbianScript from "@/shared/serbian/script.tsx";
import type {
  Homework,
  HomeworkGapText,
  HomeworkReading,
  HomeworkWriting,
  WorkoutTask,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { HOMEWORK, HOMEWORK_LIST, TRAINER_START } from "../../screenshot/fixtures.ts";
import { HomeworkGaps, textSheets } from "./HomeworkGaps.tsx";
import type { Draft } from "./homeworkPart.tsx";
import { HomeworkRead } from "./HomeworkRead.tsx";
import { HomeworkResult } from "./HomeworkResult.tsx";
import { homeworkKey, HomeworkScreen } from "./HomeworkScreen.tsx";
import { HomeworkWrite } from "./HomeworkWrite.tsx";
import { ResultView, resultText } from "./ResultView.tsx";
import { workoutsRoutes } from "./routes.tsx";
import { SessionScreen } from "./SessionScreen.tsx";
import { TaskView, Verdict } from "./TaskView.tsx";
import { type Answer, Notes } from "./task.tsx";
import { TrainerScreen } from "./TrainerScreen.tsx";

// The choice of Serbian script lives in the browser, so a static page has none to read.
vi.mock("@/shared/serbian/script.tsx", async (original) => ({
  ...(await original<typeof SerbianScript>()),
  useSerbianScript: () => ["latin", () => undefined],
}));

/** The lessons of the language, the newest first: «Урок 3» is the first one. */
const materials = HOMEWORK_LIST.items.map((item) => ({ id: item.materialId }));

const draw = (answer?: object, language = "es", lessons = HOMEWORK_LIST) => {
  const client = new QueryClient();
  if (answer) client.setQueryData(getTrainerGetStartQueryKey("p1"), answer);
  client.setQueryData(getTrainerListHomeworkQueryKey("p1"), { status: 200, data: lessons });
  const profile = { id: "p1", language, name: "Язык", createdAt: "2026-03-01T08:00:00Z" };
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/profiles/p1/trainer"]}>
        <Routes>
          <Route path="/profiles/:profileId" element={<Outlet context={{ profile, materials }} />}>
            <Route path="trainer" element={<TrainerScreen />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

/** The text a person reads, without the tags. */
const text = (out: string) => out.replaceAll("<!-- -->", "").replace(/<[^>]*>/g, "|");
const same = (value: string) => value;
const nothing = () => undefined;

describe("workoutsRoutes", () => {
  it("has the page of «Тренажёр»", () => {
    expect(matchRoutes(workoutsRoutes, "/trainer")?.at(-1)?.route.path).toBe("trainer");
  });
});

describe("TrainerScreen", () => {
  it("shows the heading «Тренажёр», two times with their counts and «Домашка по уроку»", () => {
    const out = draw({ status: 200, data: TRAINER_START });
    expect(out).toMatch(/<h1[^>]*>Тренажёр<\/h1>/);
    for (const old of ["Что делаем сегодня?", "Короткая тренировка", "Можно остановиться"])
      expect(out).not.toContain(old);
    expect(text(out)).toContain("|10 минут||около 15 слов, 1–2 правила|");
    expect(text(out)).toContain("|30 минут||около 45 слов, 3–5 правил|");
    for (const minutes of [10, 30]) expect(out).toContain(`aria-label="Начать: ${minutes} минут"`);
    expect(out).not.toContain("60 минут");
    expect(text(out)).toContain("|Домашка по уроку|");
  });

  it.each([
    [[1, 0, 0], "около 1 слова"],
    [[21, 1, 1], "около 21 слова, 1 правило"],
    [[22, 2, 2], "около 22 слов, 2 правила"],
    [[5, 1, 5], "около 5 слов, 1–5 правил"],
  ])("writes the counts %j of a time in the right forms", ([words, minRules, maxRules], label) => {
    const plans = [{ ...TRAINER_START.plans[0]!, words, minRules, maxRules }];
    const out = text(draw({ status: 200, data: { ...TRAINER_START, plans } }));
    expect(out).toContain(`|${label}|`);
  });

  it("lists the lessons of «Домашка», each with its number, box and action", () => {
    const out = draw({ status: 200, data: TRAINER_START });
    for (const row of [
      /Урок 3\. Дом и комнаты\|+Продолжить/,
      /Урок 2\. В кафе\|+Начать/,
      /Урок 1\. Поездка\|+Посмотреть/,
    ])
      expect(text(out)).toMatch(row);
    expect(out.match(/aria-label="Не сделана"/g)).toHaveLength(2);
    expect(out.match(/aria-label="Сделана"/g)).toHaveLength(1);
    expect(out).not.toContain("Показать все уроки");
  });

  it("shows 7 lessons of more and «Показать все уроки»", () => {
    const items = Array.from({ length: 9 }, (_, i) => ({
      ...HOMEWORK_LIST.items[1]!,
      materialId: `x${i}`,
      title: `Тема ${i}`,
    }));
    const out = text(draw({ status: 200, data: TRAINER_START }, "es", { items }));
    expect(out).toContain("|Тема 6|");
    expect(out).not.toContain("|Тема 7|");
    expect(out).toContain("|Показать все уроки|");
  });

  it("shows how many words the Learner recognises, builds from letters and writes", () => {
    const out = text(draw({ status: 200, data: TRAINER_START }));
    expect(out).toContain("|Как закрепились 45 слов|");
    for (const part of [/20\|+узнаёте/, /14\|+собираете из букв/, /11\|+пишете сами/])
      expect(out).toMatch(part);
  });

  it.each([
    [1, "Как закрепилось 1 слово"],
    [21, "Как закрепилось 21 слово"],
    [2, "Как закрепились 2 слова"],
    [5, "Как закрепились 5 слов"],
    [11, "Как закрепились 11 слов"],
  ])("names %i words in the heading", (recognise, heading) => {
    const levels = { recognise, build: 0, write: 0 };
    const out = text(draw({ status: 200, data: { ...TRAINER_START, levels } }));
    expect(out).toContain(`|${heading}|`);
  });

  it("asks for a lesson in place of the cards when there are no words", () => {
    const out = text(draw({ status: 200, data: { ...TRAINER_START, ready: false } }));
    expect(out).toContain("Загрузите урок, и здесь появятся задания.");
    expect(out).toContain("Загрузить материал");
    expect(out).not.toContain("около");
    expect(out).not.toContain("Как закрепились");
    // «Домашка» stands also when the sessions have nothing to ask.
    expect(out).toContain("|Урок 3. Дом и комнаты|");
  });

  it("says how to return a word when every word is known and there are no rule tasks", () => {
    const data = { ...TRAINER_START, ready: false, allKnown: true };
    const out = text(draw({ status: 200, data }));
    expect(out).toContain(
      "|Все слова отмечены «Знаю». Чтобы тренировать слово, верните его в «Словаре».|",
    );
    expect(out).not.toContain("Загрузить материал");
    expect(out).not.toContain("около");
    // With rule tasks there is still a session to start.
    const rules = text(draw({ status: 200, data: { ...TRAINER_START, allKnown: true } }));
    expect(rules).toContain("около");
    expect(rules).not.toContain("Все слова отмечены");
  });

  it("shows no levels to a Learner with rules and no words", () => {
    const levels = { recognise: 0, build: 0, write: 0 };
    const out = text(draw({ status: 200, data: { ...TRAINER_START, levels } }));
    expect(out).toContain("около");
    expect(out).not.toContain("Как закрепил");
  });

  it("shows the reason and «Повторить» when the screen cannot be read", () => {
    const out = draw({ status: 404, data: { message: "Профиль не найден" } });
    expect(out).toContain("Не удалось открыть Тренажёр.");
    expect(out.match(/<button/g)).toHaveLength(1);
    expect(out).toContain(">Повторить</button>");
  });

  it("offers no session for a language the trainer does not have", () => {
    const out = text(draw(undefined, "ja"));
    expect(out).toContain("Тренажёр для этого языка скоро появится.");
    expect(out).not.toContain("минут");
    expect(out).not.toContain("Домашка");
  });
});

/** The homework screen of the lesson of the fixture, with what the server said about it. */
const drawHomework = (homework?: Homework, made = true) => {
  const client = new QueryClient();
  if (homework) client.setQueryData(homeworkKey("p1", "m3"), { status: 200, data: homework });
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <HomeworkScreen
        profileId="p1"
        language="es"
        languageName="Испанский"
        materialId="m3"
        lesson="Урок 3. Дом и комнаты"
        made={made}
        onLeave={nothing}
      />
    </QueryClientProvider>,
  );
};

const draft: Draft = { choices: [-1], questions: [""], gaps: ["", ""], text: "" };
const part = {
  draft,
  language: "es",
  script: same,
  locked: false,
  onChange: nothing,
  action: null,
  head: null,
  foot: null,
};
const { materialId, createdAt } = HOMEWORK;
const failed: Homework = { materialId, createdAt, status: "failed", done: false };

describe("HomeworkScreen", () => {
  it("says what goes on while the homework is made", () => {
    expect(drawHomework(undefined, false)).toContain("Готовим домашку");
    expect(drawHomework({ ...failed, status: "making" })).toContain("Готовим домашку");
    expect(drawHomework(undefined)).not.toContain("Готовим домашку");
  });

  it("shows the reason and «Повторить» after a failed try", () => {
    const out = drawHomework({ ...failed, reason: "Не получилось.", retry: true });
    expect(out).toContain("Не получилось.");
    expect(out).toContain(">Повторить</button>");
  });

  it("offers no new try when the tries are used up", () => {
    const out = drawHomework({ ...failed, reason: "Новых не будет.", retry: false });
    expect(out).toContain(">К началу</button>");
    expect(out).not.toContain("Повторить");
  });

  it("opens with the first part, its questions and no right answer", () => {
    const markup = drawHomework(HOMEWORK);
    const out = text(markup);
    for (const name of ["Прочитать", "Заполнить", "Написать"]) expect(out).toContain(`|${name}|`);
    for (const part of [
      "Урок 3. Дом и комнаты",
      "Письмо от Kate",
      "Обведите правильный ответ.",
      "Проверить",
      "Выйти, ответы сохранятся",
    ])
      expect(out).toContain(`|${part}|`);
    expect(markup).not.toContain('aria-label="Сделано"');
    expect(out).not.toContain("Можно так");
  });

  it("has a tick on the tab of a checked part", () => {
    const read = { ...HOMEWORK.read!, checked: true };
    const out = drawHomework({ ...HOMEWORK, read });
    expect(out.match(/aria-label="Сделано"/g)).toHaveLength(1);
  });

  it("shows a done homework with what comes back", () => {
    const out = text(drawHomework({ ...HOMEWORK, done: true, returns: ["la cama"] }));
    expect(out).toContain("|Домашка сделана|");
    expect(out).toContain("То, что не вышло в пропусках: la cama.");
  });
});

describe("a checked part of «Домашка»", () => {
  /** How the answer with this text is circled. */
  const circle = (out: string, label: string) =>
    out.match(new RegExp(`data-mark="(\\w+)"(?:(?!</button>).)*>${label}<`))![1];

  it("circles the right and the wrong choice and shows the answers in own words", () => {
    const read: HomeworkReading = {
      ...HOMEWORK.read!,
      choices: [{ ...HOMEWORK.read!.choices[0]!, chosen: 0, answer: 1 }],
      questions: [
        { question: "Uno?", text: "Se ha mudado.", right: true, corrected: true },
        { question: "Dos?", right: false, sample: "Hay luz." },
      ],
      checked: true,
    };
    const out = renderToStaticMarkup(
      <HomeworkRead read={read} inLanguage="по-испански" {...part} />,
    );
    expect(circle(out, "big")).toBe("wrong");
    expect(circle(out, "small")).toBe("right");
    expect(circle(out, "dark")).toBe("none");
    expect(text(out)).toContain("|Чуть точнее: |Se ha mudado.|");
    expect(text(out)).toContain("|Можно так: |Hay luz.|");
    expect(text(out)).toContain("|Верно 1 из 3|");
    expect(out).not.toContain("Обведите");
  });

  const gaps = (wrong?: string): HomeworkGapText => ({
    ...HOMEWORK.gaps!,
    gaps: [
      { hint: "have / has", text: "have", right: true },
      { hint: "there is / it is", text: "There is", right: false, wrong, reason: "Так вводят." },
    ],
    checked: true,
  });

  it("numbers a wrong gap, with the struck answer, the right form and the reason", () => {
    const out = renderToStaticMarkup(<HomeworkGaps gaps={gaps("It is")} {...part} />);
    expect(out).toMatch(/data-slot="fix-number"[^>]*>1</);
    expect(out).toMatch(/<del[^>]*>It is</);
    for (const line of ["There is", "Так вводят.", "Верно 1 из 2", "there is / it is"])
      expect(text(out)).toContain(`|${line}|`);
    expect(out).not.toContain("<input");
  });

  // An empty gap, and a gap checked before the app kept the wrong answer.
  it("shows no struck answer where there is none", () => {
    const out = renderToStaticMarkup(<HomeworkGaps gaps={gaps()} {...part} />);
    expect(out).not.toContain("<del");
    expect(text(out)).toContain("|Так вводят.|");
  });

  it("says «Все правила на месте.» when every gap is right", () => {
    const [right] = gaps().gaps;
    const out = renderToStaticMarkup(
      <HomeworkGaps gaps={{ ...gaps(), gaps: [right!, right!] }} {...part} />,
    );
    expect(out).toContain("Все правила на месте.");
  });

  it("runs the text of the gaps over two sheets after a sentence", () => {
    expect(textSheets(["I ", " tea. Then I ", " home."])).toEqual([
      { first: 0, pieces: ["I ", " tea."] },
      { first: 1, pieces: ["Then I ", " home."] },
    ]);
    expect(textSheets(["I ", " tea and ", " home."])).toEqual([
      { first: 0, pieces: ["I ", " tea and ", " home."] },
    ]);
  });

  const letter = (write: Partial<HomeworkWriting>, onEdit?: () => void) =>
    renderToStaticMarkup(
      <HomeworkWrite
        write={{ ...HOMEWORK.write!, editable: true, checked: true, ...write }}
        inLanguage="по-испански"
        editing={false}
        onEdit={onEdit}
        {...part}
      />,
    );
  const fixed = (reason?: string) => [
    { text: "There ", changed: false },
    { text: "is", changed: true, number: 1, was: "are", reason },
    { text: " a bed.", changed: false },
  ];

  it("numbers each fix of the letter and says under «Что исправлено» what was and why", () => {
    const out = letter({ result: fixed("Предмет один.") }, nothing);
    expect(out).toMatch(/text-changed"[^>]*>is<sup data-slot="fix-number"[^>]*>1</);
    // On the left sheet, and under the letter on a phone.
    expect(out.match(/>Что исправлено</g)).toHaveLength(2);
    expect(out).toMatch(/<del[^>]*>are</);
    expect(text(out)).toContain("|Предмет один.|");
    expect(text(out)).toContain("|4 слова|");
    expect(out).toContain("Изменить текст");
    for (const old of ["Советы", "Чуть точнее", "Все правила на месте."])
      expect(out).not.toContain(old);
    expect(letter({ result: fixed() })).not.toContain("Изменить текст");
  });

  it("lists a mistake that was made again once, with all its numbers", () => {
    const place = { text: "huevos.", changed: true, was: "juevos", now: "huevos" };
    const result = [
      { ...place, number: 1, reason: "Так пишут." },
      { text: " ", changed: false },
      { ...place, number: 2, sameAs: 1 },
    ];
    const out = letter({ result });
    // Each place keeps its number in the letter.
    for (const number of [1, 2])
      expect(out).toMatch(new RegExp(`data-slot="fix-number"[^>]*>${number}<`));
    expect(text(out)).toContain("|1, 2|");
    expect(text(out)).toContain("|huevos|");
    // One line, on the left sheet and under the letter on a phone.
    expect(out.match(/<del/g)).toHaveLength(2);
  });

  it("keeps the red places and the tips of a letter checked before", () => {
    const result = [
      { text: "There ", changed: false },
      { text: "is", changed: true },
    ];
    const out = letter({ result, tips: ["Пишите длиннее."] });
    expect(out).toMatch(/text-changed"[^>]*>is</);
    for (const line of ["Чуть точнее:", "Советы", "Пишите длиннее."])
      expect(text(out)).toContain(`|${line}|`);
    expect(out).not.toContain("Что исправлено");
    expect(out).not.toContain("fix-number");
  });

  it("says «Все правила на месте.» when the letter has nothing to fix", () => {
    const result = [{ text: "There is a bed.", changed: false }];
    expect(letter({ result })).toContain("Все правила на месте.");
    // A letter that nothing checked says why.
    const out = letter({ result, reason: "Проверки закончились." });
    expect(out).toContain("Проверки закончились.");
    expect(out).not.toContain("Все правила на месте.");
  });

  it("sums up the three parts", () => {
    const out = text(
      renderToStaticMarkup(
        <HomeworkResult
          homework={HOMEWORK}
          lesson="Урок 3. Дом и комнаты"
          script={same}
          head={null}
          foot={null}
          onReview={nothing}
          onLeave={nothing}
        />,
      ),
    );
    for (const line of ["Урок 3. Дом и комнаты", "Прочитать", "Заполнить", "Написать"])
      expect(out).toContain(`|${line}|`);
    expect(out).toContain("|Вернётся в «Тренажёр»|");
  });
});

const choice = {
  kind: "choice" as const,
  number: 1,
  word: "la manta",
  options: ["простыня", "одеяло"],
};

/** A session with voice that has heard nothing yet. */
const speaking = {
  quiet: false,
  sending: false,
  leaving: false,
  onStart: nothing,
  onRecorded: nothing,
  onRetry: nothing,
  onNoMicrophone: nothing,
  onQuiet: nothing,
};

describe("TaskView", () => {
  /** What the red pen writes in blue; over letters, each word has its own element. */
  const penned = /<span data-slot="pen-write"[^>]*>((?:<span[^>]*>[^<]*<\/span>|[^<])*)<\/span>/g;
  const written = (out: string) =>
    [...out.matchAll(penned)].map((match) => match[1]!.replace(/<[^>]*>/g, ""));
  /** The whole button with this text or name; what the pen writes in it is not its text. */
  const button = (out: string, label: string) =>
    out
      .match(/<button[^>]*>(?:(?!<\/button>)[\s\S])*<\/button>/g)!
      .find(
        (b) =>
          b.includes(`aria-label="${label}"`) ||
          text(b.replace(penned, "")).split("|").includes(label),
      )!;
  /** The marks of a right answer and of a wrong one. */
  const marked = 'aria-current="true"';
  const struck = "<del";
  const view = (props: Partial<Parameters<typeof TaskView>[0]> = {}) =>
    renderToStaticMarkup(
      <TaskView task={choice} script={same} onAnswer={nothing} speaking={speaking} {...props} />,
    );

  it("asks a question with its answers, none chosen", () => {
    const out = view();
    expect(out).toContain("Выберите перевод");
    expect(out).toContain(">la manta<");
    expect(out).not.toContain('aria-pressed="true"');
  });

  it("marks a wrong choice and the right one", () => {
    const out = view({
      sent: { choice: "простыня" },
      verdict: { correct: false, rightAnswers: [{ word: "la manta", translation: "одеяло" }] },
    });
    expect(button(out, "простыня")).toContain(struck);
    expect(written(button(out, "простыня"))).toEqual(["одеяло"]);
    expect(button(out, "одеяло")).toContain(marked);
    expect(button(out, "одеяло")).not.toContain(struck);
  });

  it("shows the word in the chosen script", () => {
    expect(view({ script: () => "манта" })).toContain(">манта<");
  });

  const pictures = {
    kind: "picture" as const,
    number: 1,
    word: "la manta",
    pictures: ["a", "b", "c", "d"].map((id) => ({ id, url: `/storage/${id}.jpg` })),
  };
  it("asks for the picture of a word, among four that it only numbers", () => {
    const out = view({ task: pictures });
    expect(text(out)).toContain("|Выберите картинку|");
    expect(text(out)).toContain("|la manta|");
    for (const i of [1, 2, 3, 4]) {
      expect(button(out, `Вариант ${i}`)).toContain('data-mark="none"');
      // The drawing is painted, so no file stands on the screen as it is.
      expect(button(out, `Вариант ${i}`)).not.toContain("<img");
    }
    expect(out).not.toContain('aria-pressed="true"');
  });

  it("circles a wrong picture and the right one", () => {
    const right = { word: "la manta", translation: "одеяло", picture: "b" };
    const out = view({
      task: pictures,
      sent: { choice: "a" },
      verdict: { correct: false, rightAnswers: [right] },
    });
    for (const [i, mark] of [
      [1, "wrong"],
      [2, "right"],
      [3, "none"],
    ] as const)
      expect(button(out, `Вариант ${i}`)).toContain(`data-mark="${mark}"`);
    // No red line and no yellow square.
    expect(out).not.toContain(struck);
    expect(out).not.toContain("bg-marker");
  });

  it("asks to build a word from its letters", () => {
    const out = view({
      task: { kind: "letters", number: 1, translation: "кот", letters: ["t", "g", "a", "o"] },
    });
    expect(text(out)).toContain("|кот|");
    for (const letter of ["t", "g", "a", "o"]) expect(out).toContain(`>${letter}</span>`);
    // An empty place for each letter, and nothing to check yet.
    expect(out.match(/aria-hidden="true"/g)).toHaveLength(4);
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*>Проверить</);
  });

  it("marks a wrong word in a gap and the right one, in the chosen script", () => {
    const out = view({
      task: {
        kind: "gap",
        number: 1,
        before: "Ja ",
        after: " vodu.",
        options: ["jedem", "pijem"],
        translation: "Я пью воду.",
      },
      script: (value) => value.toUpperCase(),
      sent: { choice: "jedem" },
      verdict: { correct: false, rightAnswers: [{ word: "pijem", translation: "пить" }] },
    });
    expect(text(out)).toContain("JA ____ VODU.");
    expect(text(out)).toContain("Я пью воду.");
    expect(button(out, "JEDEM")).toContain(struck);
    expect(written(button(out, "JEDEM"))).toEqual(["PIJEM"]);
    expect(button(out, "PIJEM")).toContain(marked);
  });

  it("puts a right answer under the marker: a tapped one and a written one", () => {
    const verdict = { correct: true, rightAnswers: [{ word: "pijem", translation: "пить" }] };
    const gap = {
      kind: "gap" as const,
      number: 1,
      before: "Ja ",
      after: " vodu.",
      options: ["jedem", "pijem"],
      translation: "Я пью воду.",
    };
    const out = view({ task: gap, sent: { choice: "pijem" }, verdict });
    expect(out).toMatch(/<mark[^>]*>pijem<\/mark>/);
    expect(button(out, "pijem")).toContain(marked);
    const write = { kind: "write" as const, number: 1, translation: "подушка" };
    const sent = { text: "la almohada" };
    const right = view({ task: write, sent, verdict });
    expect(right).toMatch(/<mark[^>]*>la almohada<\/mark>/);
    expect(right).not.toContain("<input");
    const wrong = view({ task: write, sent, verdict: { ...verdict, correct: false } });
    expect(wrong).toMatch(/<del[^>]*>la almohada</);
  });

  /** A verdict of a wrong answer whose right one is `word`. */
  const wrongly = (word: string, translation = "") => ({
    correct: false,
    rightAnswers: [{ word, translation }],
  });
  const write = { kind: "write" as const, number: 1, translation: "подушка" };

  it.each<[string, WorkoutTask, Answer, string, string]>([
    ["Выберите перевод", choice, { choice: "простыня" }, "la manta", "одеяло"],
    [
      "Вставьте слово",
      { kind: "gap", number: 1, before: "", after: "", options: ["je", "pije"], translation: "" },
      { choice: "je" },
      "pije",
      "pije",
    ],
    [
      "Соберите слово из букв",
      { kind: "letters", number: 1, translation: "кот", letters: ["t", "a", "g"] },
      { text: "tag" },
      "gat",
      "gat",
    ],
    [
      "Соберите предложение",
      { kind: "sentence", number: 1, translation: "Я пью.", blocks: ["pijem", "Ja"] },
      { text: "pijem Ja" },
      "Ja pijem.",
      "Ja pijem.",
    ],
    ["Напишите слово", write, { text: "la almoada" }, "la almohada", "la almohada"],
    [
      "Впишите форму",
      { kind: "form", number: 1, cue: "tener · yo" },
      { text: "tienes" },
      "tengo",
      "tengo",
    ],
    [
      "Измените предложение",
      { kind: "change", number: 1, sentence: "Tengo un gato.", change: "tú" },
      { text: "Tenes un gato." },
      "Tienes un gato.",
      "Tienes un gato.",
    ],
  ])("corrects a wrong answer of «%s» with the pen", (_, task, sent, word, right) => {
    const out = view({ task, sent, verdict: wrongly(word, "одеяло") });
    expect(out).toContain(struck);
    expect(written(out)).toEqual([right]);
  });

  it("crosses out only the article that the check named, else the whole typed answer", () => {
    const sent = { text: "el almohada" };
    const verdict = wrongly("la almohada");
    const article = view({ task: write, sent, verdict: { ...verdict, wrongWords: "el" } });
    expect(article).toMatch(/<del[^>]*>el<\/del> almohada/);
    expect(written(article)).toEqual(["la almohada"]);
    expect(view({ task: write, sent, verdict })).toMatch(/<del[^>]*>el almohada<\/del>/);
  });

  it("keeps the pen down for any other answer", () => {
    const verdict = wrongly("la almohada", "подушка");
    const picture = { word: "la manta", translation: "одеяло", picture: "b" };
    for (const props of [
      { task: write, sent: { text: "la almohada" }, verdict: { ...verdict, correct: true } },
      { task: write, sent: { showAnswer: true }, verdict },
      { task: write, sent: { text: "x" }, verdict: { ...verdict, reason: "Нет ответа модели." } },
      { task: pictures, sent: { choice: "a" }, verdict: { ...verdict, rightAnswers: [picture] } },
      {
        task: { kind: "trueFalse", number: 1, word: "la manta", translation: "одеяло" },
        sent: { isTrue: false },
        verdict,
      },
      {
        task: { kind: "reply", number: 1, question: "¿Dónde está?" },
        sent: { text: "x" },
        verdict: { ...verdict, sample: "Aquí." },
      },
      { task: { kind: "speak", number: 1, text: "Плед." }, sent: { text: "x" }, verdict },
    ] as Parameters<typeof view>[0][])
      expect(view(props)).not.toContain('data-slot="pen-');
  });

  it("asks to build a sentence from blocks of words", () => {
    const out = view({
      task: { kind: "sentence", number: 1, translation: "Я пью воду.", blocks: ["vodu", "Ja"] },
    });
    expect(out).toContain("Соберите предложение");
    expect(out).toContain(">vodu</span>");
    expect(out).toContain(">Проверить<");
  });

  it("has the help under every task until it has an answer", () => {
    const tasks = [
      choice,
      { kind: "write" as const, number: 1, translation: "подушка" },
      { kind: "sentence" as const, number: 1, translation: "Я пью воду.", blocks: ["Ja"] },
      { kind: "reply" as const, number: 1, question: "¿Dónde está la manta?" },
    ];
    for (const task of tasks) {
      const props = { task, hint: <p>подсказка</p>, help: <button>помощь</button> };
      expect(view(props)).toContain("<p>подсказка</p>");
      expect(view(props)).toContain("<button>помощь</button>");
      expect(view({ ...props, sent: {} })).not.toContain("помощь");
      expect(view({ ...props, sent: {} })).not.toContain("подсказка");
    }
  });

  it("marks only the right choice when the Learner asked for the answer", () => {
    const out = view({
      sent: { showAnswer: true },
      verdict: { correct: false, rightAnswers: [{ word: "la manta", translation: "одеяло" }] },
    });
    expect(button(out, "одеяло")).toContain(marked);
    expect(out).not.toContain(struck);
  });

  it("asks to write a word, with a field the phone does not correct", () => {
    const out = view({ task: { kind: "write", number: 1, translation: "подушка" } });
    expect(out).toContain("Напишите слово");
    expect(out).toContain('aria-label="Ваш ответ"');
    expect(out).toContain('spellCheck="false"');
    expect(out).toContain('autoCapitalize="none"');
  });

  it("asks to reply to a question of «Ответьте собеседнику», in the field of the written tasks", () => {
    const out = view({ task: { kind: "reply", number: 1, question: "¿Dónde está la manta?" } });
    expect(out).toContain("Ответьте собеседнику");
    expect(out).toContain("¿Dónde está la manta?");
    expect(out).toContain('aria-label="Ваш ответ"');
    expect(out).toContain(">Проверить<");
    expect(out).not.toContain("Послушать");
  });

  const reply = { kind: "reply" as const, number: 1, question: "¿Dónde está la manta?" };
  /** The opening tag of the «Проверить» button. */
  const check = (out: string) => out.match(/<button[^>]*>(?=Проверить<)/)![0];

  it("asks to say or write a reply, with no check before there is one", () => {
    const out = view({ task: reply });
    expect(out).toContain(">Говорить</button>");
    expect(out).toContain('aria-label="Ваш ответ"');
    expect(out).toContain(">Сейчас не могу говорить</button>");
    expect(check(out)).toContain('disabled=""');
    expect(out).not.toContain("Приложение услышало");
  });

  it("shows the heard text of a reply before its check", () => {
    const out = view({ task: reply, speaking: { ...speaking, heard: "en la cama" } });
    expect(text(out)).toContain("|Приложение услышало|");
    expect(text(out)).toContain("|en la cama|");
    expect(out).toContain(">Сказать ещё раз</button>");
    expect(check(out)).not.toContain('disabled=""');
  });

  it("takes only typing for a reply that offers no recording", () => {
    const out = view({ task: { ...reply, noRecording: true } });
    expect(out).toContain('aria-label="Ваш ответ"');
    expect(out).not.toContain("Говорить</button>");
    expect(out).not.toContain("Сейчас не могу говорить");
  });

  it("takes only typing for a reply while voice is off, and says why where it went off", () => {
    const off = "Микрофон не найден. Дальше будут задания с текстом.";
    for (const quiet of [
      { ...speaking, quiet: true },
      { ...speaking, quiet: true, off },
    ]) {
      const out = view({ task: reply, speaking: quiet });
      expect(out).toContain('aria-label="Ваш ответ"');
      expect(out).not.toContain("Говорить</button>");
      expect(out).not.toContain("Сейчас не могу говорить");
      expect(out.includes(off)).toBe("off" in quiet);
    }
  });

  it("keeps the said reply over its judgement, with no empty field", () => {
    const out = view({
      task: reply,
      speaking: { ...speaking, heard: "en la cama" },
      sent: { checkHeard: true },
      verdict: { correct: true, rightAnswers: [], sample: "Está en la cama." },
    });
    expect(out).toMatch(/<mark[^>]*>en la cama<\/mark>/);
    expect(out).not.toContain("Ваш ответ");
    expect(out).not.toContain("<button");
  });

  const speak = { kind: "speak" as const, number: 1, text: "Плед красный." };

  it("asks to translate aloud, with no check before something is heard", () => {
    const out = view({ task: speak });
    expect(out).toContain("Переведите вслух");
    expect(out).toContain("Плед красный.");
    expect(out).toContain(">Говорить</button>");
    expect(out).toContain(">Сейчас не могу говорить</button>");
    expect(out).not.toContain("Проверить");
    expect(out).not.toContain("Приложение услышало");
    expect(out).not.toContain("Послушать");
  });

  it("shows the heard text as heard, with a new try and the check", () => {
    const out = view({
      task: speak,
      script: (value) => value.toUpperCase(),
      speaking: { ...speaking, heard: "la manta roja" },
    });
    // The Russian is not of the chosen script.
    expect(text(out)).toContain("|Плед красный.|");
    expect(text(out)).toContain("|Приложение услышало|");
    expect(text(out)).toContain("|la manta roja|");
    expect(out).toContain(">Сказать ещё раз</button>");
    expect(out).toContain(">Проверить</button>");
  });

  it("says that it heard nothing, and offers to say it again", () => {
    const out = view({ task: speak, speaking: { ...speaking, heard: "" } });
    expect(out).toContain("Ничего не слышно. Скажите ещё раз.");
    expect(out).toContain(">Говорить</button>");
    expect(out).not.toContain("Проверить");
  });

  const failed = "Не получилось распознать запись.";
  it.each([reply, speak])(
    "sends a failed recording again, with a field to type beside it: $kind",
    (task) => {
      const out = view({ task, speaking: { ...speaking, failed, typing: true } });
      expect(out).toContain(failed);
      expect(out).toContain(">Попробовать ещё раз</button>");
      expect(out).not.toContain("Говорить</button>");
      expect(out).toContain('aria-label="Ваш ответ"');
      expect(check(out)).toContain('disabled=""');
    },
  );

  it.each([reply, speak])("offers no new recording when none is left: $kind", (task) => {
    const out = view({ task, speaking: { ...speaking, heard: "la manta", last: true } });
    expect(text(out)).toContain("|la manta|");
    expect(out).not.toContain("Сказать ещё раз");
    expect(out).not.toContain("Говорить</button>");
    expect(check(out)).not.toContain('disabled=""');
  });

  it("asks to type a translation when it heard nothing and no recording is left", () => {
    const out = view({
      task: speak,
      speaking: { ...speaking, heard: "", last: true, typing: true },
    });
    expect(out).toContain("Ничего не слышно. Напишите ответ.");
    expect(out).not.toContain("Говорить</button>");
    expect(out).toContain('aria-label="Ваш ответ"');
  });

  it("asks to type a translation that offers no recording", () => {
    const out = view({ task: { ...speak, noRecording: true } });
    expect(out).toContain('aria-label="Ваш ответ"');
    expect(out).not.toContain("Говорить</button>");
    expect(out).not.toContain("Сейчас не могу говорить");
  });

  it("gives the reason and no voice control when voice is off", () => {
    const off = "Распознавание речи сейчас не работает.";
    const out = view({ task: speak, speaking: { ...speaking, off } });
    expect(out).toContain(off);
    expect(out).not.toContain("Говорить</button>");
    expect(out).not.toContain("Сейчас не могу говорить");
  });
});

describe("SessionScreen", () => {
  const draw = (first: Parameters<typeof SessionScreen>[0]["first"]) =>
    renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <SessionScreen
          profileId="p1"
          language="es"
          workout={{ id: "s1", minutes: 10 }}
          first={first}
          onAgain={nothing}
          onLeave={nothing}
        />
      </QueryClientProvider>,
    );

  it("puts the time and the task on the two sheets, with «Закончить»", () => {
    const out = draw(choice);
    expect(out).toContain('data-slot="spread-row"');
    expect(text(out)).toContain("|0 из 10 мин|");
    expect(out).toContain(">Закончить</button>");
  });

  it("has no doodle beside a task", () => {
    expect(draw(choice)).not.toContain('data-slot="doodles"');
  });

  it("shows «Уже знаю» on a task about one word", () => {
    expect(draw({ ...choice, wordId: "w1" })).toContain(">Уже знаю</button>");
    const write = { kind: "write" as const, number: 1, translation: "подушка", wordId: "w2" };
    expect(draw(write)).toContain(">Уже знаю</button>");
    const reply = { kind: "reply" as const, number: 1, question: "¿La manta?", wordId: "w3" };
    expect(draw(reply)).toContain(">Уже знаю</button>");
    const speak = { kind: "speak" as const, number: 1, text: "плед", wordId: "w4" };
    expect(draw(speak)).toContain(">Уже знаю</button>");
  });

  it("shows no «Уже знаю» on «Найдите пары» and on a task about a rule", () => {
    const pairs = { kind: "pairs" as const, number: 1, words: ["la manta"], translations: ["x"] };
    const rule = { kind: "form" as const, number: 1, cue: "tener · yo" };
    for (const task of [pairs, rule]) expect(draw(task)).not.toContain("Уже знаю");
  });

  it("offers the answer at once on a task with no hint", () => {
    const write = { kind: "write" as const, number: 1, translation: "подушка", wordId: "w2" };
    const hinted = draw(write);
    expect(hinted).toContain(">Показать подсказку</button>");
    expect(hinted).not.toContain("Показать ответ");
    const bare = draw({ ...write, noHint: true });
    expect(bare).toContain(">Показать ответ</button>");
    expect(bare).not.toContain("Показать подсказку");
    const speak = { kind: "speak" as const, number: 1, text: "плед", noHint: true };
    expect(draw(speak)).toContain(">Показать ответ</button>");
  });
});

describe("Notes", () => {
  const lines = [{ text: "", target: "Está en la cama.", translation: "Это лежит на кровати." }];

  it("keeps the Russian of a line closed behind «Показать перевод»", () => {
    const out = renderToStaticMarkup(<Notes lines={lines} script={same} />);
    expect(text(out)).toContain("|Показать перевод|");
    expect(out).toContain("<b>Está en la cama.</b>");
    expect(out).not.toContain("Это лежит на кровати.");
  });
});

describe("a task about a rule", () => {
  const view = (props: Omit<Parameters<typeof TaskView>[0], "speaking">) =>
    renderToStaticMarkup(<TaskView speaking={speaking} {...props} />);
  const base = { script: same, onAnswer: nothing };
  const sort = {
    kind: "sort" as const,
    number: 1,
    groups: ["el", "la"],
    words: ["manta", "radiador", "sábana", "dormitorio"],
  };

  it("asks to write a form, with the word and what the form is for", () => {
    const out = view({ ...base, task: { kind: "form", number: 1, cue: "tener · yo" } });
    expect(out).toContain("Впишите форму");
    expect(text(out)).toContain("|tener · yo|");
    expect(out).toContain('aria-label="Ваш ответ"');
    expect(out).toContain(">Проверить<");
  });

  it("asks to put the words into groups, one word at a time", () => {
    const out = view({ ...base, task: sort, help: <button>помощь</button> });
    expect(out).toContain("Разложите по группам");
    for (const group of sort.groups) expect(out).toContain(`aria-label="${group}"`);
    expect(out).toContain(">manta<");
    expect(out).not.toContain("radiador");
    expect(out).toContain("<button>помощь</button>");
  });

  it("asks to tap the wrong word, then marks the chosen one", () => {
    const task = { kind: "error" as const, number: 1, words: ["Me", "gusta", "las", "películas"] };
    const out = view({ ...base, task });
    expect(out).toContain("Нажмите на слово с ошибкой");
    for (const word of task.words) expect(out).toContain(`>${word}</span>`);
    expect(out).not.toContain("bg-destructive");
    const after = view({
      ...base,
      task,
      sent: { wrongWord: 1 },
      verdict: {
        correct: true,
        rightAnswers: [{ word: "Me gustan las películas.", translation: "Мне нравятся фильмы." }],
      },
    });
    expect(after).toMatch(/<button[^>]*bg-marker[^>]*><span[^>]*>gusta</);
    expect(after).toContain('Me gusta<span class="text-changed">n</span> las películas.');
    expect(text(after)).toContain("Мне нравятся фильмы.");
  });

  it.each([
    ["a right tap", true, 3],
    ["a wrong tap", false, 1],
  ])("marks the added word once after %s on a missing preposition", (_, correct, wrongWord) => {
    const words = ["El", "libro", "está", "encima", "la", "mesa"];
    const task = { kind: "error" as const, number: 1, words };
    const right = "El libro está encima de la mesa.";
    const marked = 'El libro está encima <span class="text-changed">de</span> la mesa.';
    const verdict = { correct, rightAnswers: [{ word: right, translation: "Книга на столе." }] };
    const out = [
      view({ ...base, task, sent: { wrongWord }, verdict }),
      renderToStaticMarkup(<Verdict task={task} verdict={verdict} script={same} />),
    ]
      .join("")
      .replaceAll("<!-- -->", "");
    expect(out.split(marked)).toHaveLength(2);
    expect(text(out)).toContain(correct ? "|Целиком: " : "|Правильно: ");
    expect(text(out)).toContain("Книга на столе.");
  });

  it("asks to change a sentence, with what to change and a field", () => {
    const task = {
      kind: "change" as const,
      number: 1,
      sentence: "Me gusta la película.",
      change: "много фильмов",
    };
    const out = view({ ...base, task, script: (value) => value.toUpperCase() });
    expect(out).toContain("Измените предложение");
    expect(text(out)).toContain("|ME GUSTA LA PELÍCULA.|");
    // What to change is Russian, so the chosen script does not touch it.
    expect(text(out)).toContain("|много фильмов|");
    expect(out).toContain('aria-label="Ваш ответ"');
    expect(out).toContain(">Проверить<");
  });

  it("says under the field of «Измените предложение» what to write, until the answer", () => {
    const note = "Всё предложение или только изменённое";
    const task = {
      kind: "change" as const,
      number: 1,
      sentence: "Como mucha tapa.",
      change: "много закусок",
    };
    expect(view({ ...base, task })).toContain(note);
    expect(view({ ...base, task, sent: { text: "muchas tapas" } })).not.toContain(note);
    const form = { kind: "form" as const, number: 1, cue: "tener · yo" };
    expect(view({ ...base, task: form })).not.toContain(note);
    expect(view({ ...base, task: { kind: "write", number: 1, translation: "кот" } })).not.toContain(
      note,
    );
  });

  const rule = { entryId: "e1", topicId: "t1" };

  it.each([
    ["an added letter", "Me gusta las.", "Me gustan las.", "Me gusta[n] las."],
    ["another ending", "Yo tiene pan.", "Yo tengo pan.", "Yo t[engo] pan."],
    ["another letter inside", "Veo los casas.", "Veo las casas.", "Veo l[a]s casas."],
    ["a removed letter", "Ella gustan leer.", "Ella gusta leer.", "Ella [gusta] leer."],
    ["marks around the words", "Dónde esta él", "¿Dónde está él?", "¿Dónde est[á] él?"],
  ])("marks the corrected letters after a wrong answer: %s", (_, wrong, right, marked) => {
    const out = renderToStaticMarkup(
      <Verdict
        task={{ kind: "error", number: 1, words: wrong.replaceAll(".", "").split(" ") }}
        verdict={{ correct: false, rule, rightAnswers: [{ word: right, translation: "Перевод" }] }}
        script={same}
      />,
    );
    const shown = marked.replace("[", '<span class="text-changed">').replace("]", "</span>");
    expect(out.replaceAll("<!-- -->", "")).toContain(`Правильно: ${shown} — Перевод`);
  });

  it("says when the rule comes back", () => {
    const verdict = (correct: boolean) => ({
      correct,
      rule,
      rightAnswers: [{ word: "tengo", translation: "у меня есть" }],
      again: !correct,
      days: 3,
    });
    const out = (correct: boolean) =>
      text(renderToStaticMarkup(<Verdict verdict={verdict(correct)} script={same} />));
    expect(out(true)).toContain("Правило вернётся через 3 дня.");
    expect(out(false)).toContain("Правильно: tengo — у меня есть");
    expect(out(false)).toContain("Правило вернётся в конце тренировки и завтра.");
  });

  it("shows each word with its group, both in the chosen script", () => {
    const rightAnswers = [
      { word: "manta", translation: "la" },
      { word: "radiador", translation: "el" },
    ];
    const out = text(
      renderToStaticMarkup(
        <Verdict
          verdict={{ correct: false, rule, rightAnswers }}
          script={(value) => value.toUpperCase()}
        />,
      ),
    );
    expect(out).toContain("MANTA — LA");
    expect(out).toContain("RADIADOR — EL");
  });
});

describe("Verdict", () => {
  /** The verdict of «Переведите вслух», with the text between its tags. */
  const translated = (correct: boolean, mistake?: string, sent: Answer = { checkHeard: true }) =>
    text(
      renderToStaticMarkup(
        <Verdict
          task={{ kind: "speak", number: 1, text: "Плед." }}
          sent={sent}
          verdict={{
            correct,
            rightAnswers: [{ word: "La manta.", translation: "Плед." }],
            ...(mistake && { explanation: [{ text: mistake }] }),
          }}
          script={(value) => value.toUpperCase()}
        />,
      ),
    );

  it("says that a translation fits, or what was wrong, after the phrase of the lesson", () => {
    const right = translated(true);
    expect(right).toMatch(/Ответ подходит\|+Можно и так:\|+LA MANTA\./);
    const wrong = translated(false, "Нет отрицания.");
    expect(wrong).toMatch(/Ответ не подходит\|+Фраза из урока\|+LA MANTA\.\|+Нет отрицания\./);
    for (const out of [right, wrong]) {
      expect(out).not.toContain("запомнили");
      expect(out).not.toContain("вернётся");
    }
  });

  it("shows only the phrase of the lesson after «Показать ответ»", () => {
    const out = translated(false, undefined, { showAnswer: true });
    expect(out).toMatch(/Фраза из урока\|+LA MANTA\./);
    expect(out).not.toContain("Ответ не подходит");
  });

  const show = (correct: boolean, words: string[]) =>
    renderToStaticMarkup(
      <Verdict
        verdict={{ correct, rightAnswers: words.map((word) => ({ word, translation: "дом" })) }}
        script={same}
      />,
    );

  it("says that the answer is right", () => {
    expect(show(true, ["casa"])).toContain("Верно, запомнили");
    expect(show(true, ["casa"])).not.toContain("Правильно");
  });

  it("shows the right answer after a wrong one, every pair of «Найди пары»", () => {
    expect(show(false, ["la casa"])).toContain("Правильно: la casa — дом");
    const pairs = text(show(false, ["la casa", "el hogar", "el piso"]));
    for (const line of ["la casa — дом", "el hogar — дом", "el piso — дом"])
      expect(pairs).toContain(line);
  });

  const read = (verdict: Partial<Parameters<typeof Verdict>[0]["verdict"]>, words = 1) =>
    text(
      renderToStaticMarkup(
        <Verdict
          verdict={{
            correct: true,
            rightAnswers: Array.from({ length: words }, (_, i) => ({
              word: `w${i}`,
              translation: "дом",
            })),
            ...verdict,
          }}
          script={(value) => value.toUpperCase()}
        />,
      ),
    );

  it("shows the whole sentence and its translation after a right part only", () => {
    const out = read({ part: true, days: 3 });
    expect(out).toContain("Верно, запомнили");
    expect(out).toContain("|Целиком: W0 — дом|");
    expect(out.indexOf("Целиком:")).toBeLessThan(out.indexOf("Слово вернётся"));
    expect(read({ days: 3 })).not.toContain("Целиком:");
  });

  it("does not say that a known word comes back", () => {
    for (const verdict of [{ days: 3 }, { correct: false, again: true, days: 1 }]) {
      const out = renderToStaticMarkup(
        <Verdict
          verdict={{
            correct: true,
            rightAnswers: [{ word: "la manta", translation: "одеяло" }],
            ...verdict,
          }}
          script={same}
          known
        />,
      );
      expect(out).not.toContain("вернётся");
    }
  });

  it("does not say that a known word comes back after a reply", () => {
    for (const verdict of [
      { correct: true, days: 3 },
      { correct: false, again: true, days: 1 },
    ]) {
      const out = renderToStaticMarkup(
        <Verdict
          verdict={{ rightAnswers: [], sample: "Está en la cama.", ...verdict }}
          script={same}
          known
        />,
      );
      expect(out).toContain("Está en la cama.");
      expect(out).not.toContain("вернётся");
    }
  });

  it("shows only the reason when nothing checked the answer", () => {
    const reason = "Проверка ответа сейчас не работает. Ошибка не засчитана.";
    const out = read({ correct: false, rightAnswers: [], reason });
    expect(out).toContain(reason);
    expect(out).not.toContain("Правильно");
    expect(out).not.toContain("верн");
  });

  it("says when a word with a right answer comes back", () => {
    expect(read({ days: 1 })).toContain("Слово вернётся завтра.");
    expect(read({ days: 3 })).toContain("Слово вернётся через 3 дня.");
    expect(read({ days: 7 }, 3)).toContain("Слова вернутся через неделю.");
    expect(read({ days: 30 })).toContain("Слово вернётся через месяц.");
    expect(read({})).not.toContain("верн");
  });

  it("explains a wrong answer and says that the word comes back", () => {
    const explanation = [{ text: "«дом» — это", target: "la casa" }];
    const out = read({ correct: false, explanation, again: true, days: 1 });
    expect(out).toContain("|«дом» — это |LA CASA|");
    expect(out).toContain("Слово вернётся в конце тренировки и завтра.");
    expect(read({ correct: false, again: true }, 3)).toContain(
      "Слова с ошибкой вернутся в конце тренировки и завтра.",
    );
    expect(read({ correct: false, again: false })).toContain("Слово вернётся завтра.");
  });

  const sample = "Está en la cama.";

  it("says that a reply fits the question and shows the sample reply", () => {
    const out = read({ sample, days: 3 });
    expect(out).toContain("Ответ подходит");
    expect(out).toContain("|Можно и так:|");
    expect(out).not.toContain("Образец ответа");
    expect(out).toContain("|ESTÁ EN LA CAMA.|");
    expect(out).toContain("Слово вернётся через 3 дня.");
    expect(out).not.toContain("Верно, запомнили");
  });

  /** The check of a right reply, with no task, and of a right translation. */
  const checks = (verdict: Partial<Parameters<typeof Verdict>[0]["verdict"]>) =>
    [undefined, { kind: "speak" as const, number: 1, text: "Плед." }].map((task) =>
      renderToStaticMarkup(
        <Verdict
          task={task}
          verdict={{
            correct: true,
            rightAnswers: [{ word: "La manta.", translation: "Плед." }],
            ...(!task && { sample }),
            ...verdict,
          }}
          script={(value) => value.toUpperCase()}
        />,
      ),
    );

  it("shows the right form of an answer with a slip, its changed words marked, and why", () => {
    const correction = [
      { text: "Me gusta ", changed: false },
      { text: "el", changed: true },
      { text: " tinte.", changed: false },
    ];
    for (const markup of checks({ correction, note: "Перед «tinte» нужен артикль «el»." })) {
      expect(text(markup)).toMatch(
        /Ответ подходит\|+Чуть точнее:\|+ME GUSTA \|+EL\|+ TINTE\.\|+Перед «tinte» нужен артикль «el»\./,
      );
      expect(markup).toContain('<span class="text-changed">EL</span>');
      expect(markup).not.toMatch(/Образец ответа|Фраза из урока|Можно и так|LA MANTA|LA CAMA/);
    }
  });

  it("gives no other sentence when the Learner said that one", () => {
    for (const markup of checks({ sameAsAnswer: true })) {
      expect(markup).toContain("Ответ подходит");
      expect(markup).not.toMatch(/Образец ответа|Фраза из урока|Можно и так|LA MANTA|LA CAMA/);
    }
  });

  it("says that a reply does not fit, without a right answer to copy", () => {
    const out = read({ correct: false, sample, again: true, days: 1 });
    expect(out).toContain("Ответ не подходит");
    expect(out).toContain("|Образец ответа|");
    expect(out).toContain("Слово вернётся в конце тренировки и завтра.");
    expect(out).not.toContain("Правильно");
    expect(read({ correct: false, sample, again: false })).toContain("Слово вернётся завтра.");
  });

  it("gives the sample reply without a judgement after «Показать ответ»", () => {
    const out = renderToStaticMarkup(
      <Verdict
        verdict={{ correct: false, rightAnswers: [], sample, again: true }}
        sent={{ showAnswer: true }}
        script={same}
      />,
    );
    expect(out).toContain(sample);
    expect(out).not.toContain("подходит");
  });
});

describe("ResultView", () => {
  it("shows «Готово», the numbers and the two buttons", () => {
    const out = text(
      renderToStaticMarkup(
        <ResultView
          result={{ minutes: 10, tasks: 14, rightFirst: 12, written: 4, returns: [], reread: [] }}
          onAgain={nothing}
          onLeave={nothing}
        />,
      ),
    );
    for (const part of ["Готово", "14 заданий за 10 минут.", "Ещё 10 минут", "Закончить"])
      expect(out).toContain(part);
    // The number with its word is bold.
    expect(out).toContain("|4 слова| вы теперь пишете сами.|");
  });

  it("says nothing of written words when no word reached writing", () => {
    const result = { minutes: 10, tasks: 14, rightFirst: 12, written: 0, returns: [], reread: [] };
    const out = renderToStaticMarkup(
      <ResultView result={result} onAgain={nothing} onLeave={nothing} />,
    );
    expect(out).not.toContain("пишете сами");
    expect(out).not.toContain("Что вернётся");
    expect(out).not.toContain("завтра");
  });

  it("lists under «Что вернётся» each word with the time it comes back", () => {
    const returns = [
      { word: "la manta", translation: "одеяло", days: 1 },
      { word: "la sábana", translation: "простыня", days: 3 },
      { word: "el gato", translation: "кот", days: 14 },
    ];
    const out = text(
      renderToStaticMarkup(
        <ResultView
          result={{ minutes: 10, tasks: 4, rightFirst: 2, written: 0, returns, reread: [] }}
          onAgain={nothing}
          onLeave={nothing}
        />,
      ),
    );
    expect(out).toContain("|1 слово| вернётся завтра.|");
    expect(out).toContain("|Что вернётся|");
    for (const part of ["la manta", "простыня", "завтра", "через 3 дня", "через 2 недели"])
      expect(out).toContain(`|${part}|`);
  });

  it("lists a rule with its Topic and the Topics to read again", () => {
    const returns = [
      { word: "Род существительных", translation: "Дом", days: 1, rule: true },
      { word: "la manta", translation: "одеяло", days: 1 },
    ];
    const out = text(
      renderToStaticMarkup(
        <ResultView
          result={{ minutes: 10, tasks: 4, rightFirst: 2, written: 0, returns, reread: ["Дом"] }}
          onAgain={nothing}
          onLeave={nothing}
        />,
      ),
    );
    expect(out).toContain("|Род существительных|");
    // The rule is not counted as a word.
    expect(out).toContain("|1 слово| вернётся завтра.|");
    expect(out).toContain("|Стоит перечитать|");
    expect(out).toContain("Две ошибки или больше в теме «Дом» в учебнике.");
  });

  it("uses the Russian forms of the numbers", () => {
    const rest = { written: 0, returns: [], reread: [] };
    expect(resultText({ tasks: 1, minutes: 1, rightFirst: 1, ...rest })).toBe(
      "1 задание за 1 минуту. 1 верное с первого раза.",
    );
    expect(resultText({ tasks: 22, minutes: 3, rightFirst: 2, ...rest })).toBe(
      "22 задания за 3 минуты. 2 верных с первого раза.",
    );
  });
});
