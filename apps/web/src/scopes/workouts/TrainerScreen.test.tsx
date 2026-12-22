import { getTrainerGetStartQueryKey } from "@airepetitor/contract/react-query";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Outlet, Route, Routes, matchRoutes } from "react-router";
import { describe, expect, it } from "vitest";
import { TRAINER_START } from "../../screenshot/fixtures.ts";
import { ResultView, resultText } from "./ResultView.tsx";
import { workoutsRoutes } from "./routes.tsx";
import { TaskView, Verdict } from "./TaskView.tsx";
import { TrainerScreen } from "./TrainerScreen.tsx";

const draw = (answer?: object, language = "es") => {
  const client = new QueryClient();
  if (answer) client.setQueryData(getTrainerGetStartQueryKey("p1"), answer);
  const profile = { id: "p1", language, name: "Язык", createdAt: "2026-03-01T08:00:00Z" };
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/profiles/p1/trainer"]}>
        <Routes>
          <Route
            path="/profiles/:profileId"
            element={<Outlet context={{ profile, materials: [] }} />}
          >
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
  it("asks for the time and shows three cards with their steps and three notes", () => {
    const out = text(draw({ status: 200, data: TRAINER_START }));
    expect(out).toContain("Сколько у вас есть времени?");
    // The number is the large one, «минут» stands beside it in a smaller text.
    for (const minutes of [10, 30, 60]) expect(out).toContain(`|${minutes} |минут|`);
    expect(out.match(/Вспомнить слова/g)).toHaveLength(3);
    expect(out.match(/Посмотреть итог/g)).toHaveLength(3);
    for (const note of [
      "Каждое слово идёт дальше",
      "Слов мало, это не страшно",
      "Можно остановиться",
    ])
      expect(out).toContain(`|${note}|`);
    expect(out).not.toContain("Время честное");
  });

  it("shows how many words the Learner recognises, builds from parts and writes", () => {
    const out = text(draw({ status: 200, data: TRAINER_START }));
    expect(out).toContain("|Как закрепились ваши 45 слов|");
    // Each number is bold.
    for (const part of ["20| узнаёте", "14| собираете по частям", "11| пишете сами"])
      expect(out).toContain(`|${part}|`);
    // The block about the words is the last one, under the notes.
    expect(out.indexOf("Как закрепились")).toBeGreaterThan(out.indexOf("Можно остановиться"));
  });

  it.each([
    [1, "Как закрепилось ваше 1 слово"],
    [21, "Как закрепилось ваше 21 слово"],
    [2, "Как закрепились ваши 2 слова"],
    [5, "Как закрепились ваши 5 слов"],
    [11, "Как закрепились ваши 11 слов"],
  ])("names %i words in the heading", (recognise, heading) => {
    const levels = { recognise, build: 0, write: 0 };
    const out = text(draw({ status: 200, data: { ...TRAINER_START, levels } }));
    expect(out).toContain(`|${heading}|`);
  });

  it("asks for a lesson in place of the cards when there are no words", () => {
    const out = text(draw({ status: 200, data: { ...TRAINER_START, ready: false } }));
    expect(out).toContain("Загрузите урок, и здесь появятся задания.");
    expect(out).toContain("Загрузить материал");
    expect(out).not.toContain("Вспомнить слова");
    expect(out).not.toContain("Как закрепились");
    expect(out).toContain("Слов мало, это не страшно");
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
  });
});

const choice = {
  kind: "choice" as const,
  number: 1,
  word: "la manta",
  options: ["простыня", "одеяло"],
};

describe("TaskView", () => {
  /** The classes of the button with this text. */
  const look = (out: string, label: string) =>
    out.match(new RegExp(`<button[^>]*class="([^"]*)"[^>]*><span[^>]*>(?=${label}<)`))![1]!;
  const view = (props: Partial<Parameters<typeof TaskView>[0]> = {}) =>
    renderToStaticMarkup(<TaskView task={choice} script={same} onAnswer={nothing} {...props} />);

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
    expect(look(out, "простыня")).toContain("bg-destructive");
    expect(look(out, "одеяло")).toContain("bg-primary");
  });

  it("shows the word in the chosen script", () => {
    expect(view({ script: () => "манта" })).toContain(">манта<");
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
    expect(look(out, "JEDEM")).toContain("bg-destructive");
    expect(look(out, "PIJEM")).toContain("bg-primary");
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
    expect(look(out, "одеяло")).toContain("bg-primary");
    expect(out).not.toContain("bg-destructive");
  });

  it("asks to write a word, with a field the phone does not correct", () => {
    const out = view({ task: { kind: "write", number: 1, translation: "подушка" } });
    expect(out).toContain("Напишите слово");
    expect(out).toContain('aria-label="Ваш ответ"');
    expect(out).toContain('spellCheck="false"');
    expect(out).toContain('autoCapitalize="none"');
  });
});

describe("Verdict", () => {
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
});

describe("ResultView", () => {
  it("shows «Готово», the numbers and the two buttons", () => {
    const out = text(
      renderToStaticMarkup(
        <ResultView
          result={{ minutes: 10, tasks: 14, rightFirst: 12, written: 4, returns: [] }}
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
    const result = { minutes: 10, tasks: 14, rightFirst: 12, written: 0, returns: [] };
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
          result={{ minutes: 10, tasks: 4, rightFirst: 2, written: 0, returns }}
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

  it("uses the Russian forms of the numbers", () => {
    const rest = { written: 0, returns: [] };
    expect(resultText({ tasks: 1, minutes: 1, rightFirst: 1, ...rest })).toBe(
      "1 задание за 1 минуту. 1 верное с первого раза.",
    );
    expect(resultText({ tasks: 22, minutes: 3, rightFirst: 2, ...rest })).toBe(
      "22 задания за 3 минуты. 2 верных с первого раза.",
    );
  });
});
