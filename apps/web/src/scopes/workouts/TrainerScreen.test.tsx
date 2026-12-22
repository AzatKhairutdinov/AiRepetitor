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
    for (const minutes of [10, 30, 60]) expect(out).toContain(`|${minutes} минут|`);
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

  it("asks for a lesson in place of the cards when there are no words", () => {
    const out = text(draw({ status: 200, data: { ...TRAINER_START, ready: false } }));
    expect(out).toContain("Загрузите урок, и здесь появятся задания.");
    expect(out).toContain("Загрузить материал");
    expect(out).not.toContain("Вспомнить слова");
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
});

describe("ResultView", () => {
  it("shows «Готово», the numbers and the two buttons", () => {
    const out = text(
      renderToStaticMarkup(
        <ResultView
          result={{ minutes: 10, tasks: 14, rightFirst: 12 }}
          onAgain={nothing}
          onLeave={nothing}
        />,
      ),
    );
    for (const part of ["Готово", "14 заданий за 10 минут.", "Ещё 10 минут", "Закончить"])
      expect(out).toContain(part);
  });

  it("uses the Russian forms of the numbers", () => {
    expect(resultText({ tasks: 1, minutes: 1, rightFirst: 1 })).toBe(
      "1 задание за 1 минуту. 1 верное с первого раза.",
    );
    expect(resultText({ tasks: 22, minutes: 3, rightFirst: 2 })).toBe(
      "22 задания за 3 минуты. 2 верных с первого раза.",
    );
  });
});
