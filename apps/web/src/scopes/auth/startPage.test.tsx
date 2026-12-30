import { readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, onTestFinished } from "vitest";
import { firstLoad, src } from "@/firstLoad.ts";
import { startPage } from "../../../startPagePlugin.ts";
import { ENTRY_ADDRESSES } from "./entry.ts";
import { ScatteredCards } from "./StartPile.tsx";
import { START_TEXTS } from "./startTexts.ts";
import { tutorWeek } from "./startWeek.ts";

/** The part of the start page plugin these tests call. */
interface PagePlugin {
  transformIndexHtml: (html: string, page: { filename: string }) => Promise<{ html: string }>;
}

const file = resolve(src, "../start-page.html");

describe("the built start page", { timeout: 60_000 }, async () => {
  const plugin = startPage("http://api") as unknown as PagePlugin;
  const { html } = await plugin.transformIndexHtml(readFileSync(file, "utf8"), { filename: file });
  const {
    first,
    cartoon,
    between,
    pile,
    how,
    demo,
    only,
    grow,
    tutor,
    compare,
    questions,
    end,
    menu,
    tryFree,
    noCard,
  } = START_TEXTS;

  it("holds the texts of all its blocks and all five answers without a script", () => {
    const texts = [
      first.heading,
      `${first.question} ${START_TEXTS.description}`,
      ...first.trial,
      cartoon.pictureLabel,
      cartoon.again,
      between.heading,
      between.text,
      between.lesson,
      between.without,
      between.withProduct,
      between.graphLabel,
      pile.heading,
      pile.lead,
      pile.photo,
      pile.recording.name,
      pile.recording.length,
      ...pile.chat.flatMap((message) => [message.text, message.time]),
      pile.exercise.title,
      pile.exercise.task,
      ...pile.exercise.lines.flatMap((line) => [line.text, line.verb]),
      pile.exercise.file,
      pile.board,
      pile.notes,
      ...pile.tabs,
      pile.topic,
      pile.rule,
      ...pile.examples.flatMap((example) => [example.text, example.translation]),
      how.heading,
      how.lead,
      ...how.steps.flatMap((step) => [step.title, step.text]),
      only.heading,
      only.text,
      ...only.ticks.flatMap((tick) => [tick.lead, tick.text]),
      tutor.heading,
      tutor.lead,
      tutor.classes,
      tutor.lessonsEach,
      tutor.minutesEach,
      tutor.oneLearner,
      tutor.now,
      tutor.withProduct,
      tutor.saved,
      tutor.action,
      compare.heading,
      compare.lead,
      ...compare.columns,
      ...compare.rows.flatMap((row) => [row.when, row.chat, row.product]),
      questions.heading,
      ...questions.list.flatMap((item) => [item.question, item.answer]),
      end.heading,
      end.lead,
      tryFree,
      noCard,
    ];
    expect(questions.list).toHaveLength(5);
    for (const text of texts) {
      expect(html).toContain(text);
    }
  });

  it("holds its blocks in the order of the request", () => {
    const blocks = [...html.matchAll(/<section id="([^"]+)"/g)].map(([, id]) => id);
    expect(blocks).toEqual([
      "first",
      "between",
      "pile",
      "how",
      "demo",
      "only",
      "grow",
      "tutor",
      "why",
      "qa",
      "end",
    ]);
  });

  it("names each moment of the comparison as the header of its row", () => {
    const names = [...html.matchAll(/<th[^>]*scope="row"[^>]*>([^<]*)<\/th>/g)];
    expect(names.map(([, name]) => name)).toEqual(START_TEXTS.compare.rows.map((row) => row.when));
  });

  it("holds the first state of the example lesson and of the notebook without a script", () => {
    const [lesson, ...others] = demo.lessons;
    const texts = [
      demo.heading,
      demo.lead,
      ...demo.lessons.map((each) => each.language),
      ...Object.values(demo.parts),
      lesson.heading,
      lesson.rule,
      ...lesson.examples.flatMap((example) => [example.text, example.translation]),
      grow.heading,
      grow.lead,
      grow.choose,
      grow.rulesTitle,
      grow.wordsTitle,
      ...grow.lessons.slice(0, 2).flatMap((each) => [...each.rules, ...each.words]),
    ];
    expect(demo.lessons.map((each) => each.language)).toEqual([
      "Испанский",
      "Английский",
      "Сербский",
      "Французский",
      "Немецкий",
    ]);
    for (const text of texts) {
      expect(html).toContain(text);
    }
    // Only the first language and tab, and the rules of two lessons of the five.
    for (const other of others) expect(html).not.toContain(other.rule);
    // The calm sheet of the scattered cards names one of those rules too, so look in the block only.
    const notebook = html.match(/<section id="grow".*?<\/section>/su)?.[0] ?? "";
    expect(notebook).toContain(grow.heading);
    for (const rule of grow.lessons.slice(2).flatMap((each) => each.rules)) {
      expect(notebook).not.toContain(rule);
    }
  });

  it("has one first-level heading and one second-level heading for each later block", () => {
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html.match(/<h2[\s>]/g)).toHaveLength(html.match(/<section /g)!.length - 1);
  });

  it("opens «Создать аккаунт» and «Вход», and its menu links jump to their blocks", () => {
    const links = [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/g)];
    expect(links.map(([, href, text]) => [text, href])).toEqual([
      [menu.how, "#how"],
      [menu.demo, "#demo"],
      [menu.tutor, "#tutor"],
      [menu.questions, "#qa"],
      [menu.signIn, "/sign-in"],
      [tryFree, "/sign-up"],
      [tutor.action, "/sign-up/tutor"],
      [tryFree, "/sign-up"],
    ]);
    const entries = ENTRY_ADDRESSES.map((entry) => entry.path);
    expect(entries).toEqual(expect.arrayContaining(["/sign-up", "/sign-up/tutor", "/sign-in"]));
    expect(html).toContain('id="how"');
    expect(html).toContain('id="demo"');
    expect(html).toContain('id="tutor"');
    expect(html).toContain('id="qa"');
  });

  it("holds the calculator of a tutor with its first result without a script", () => {
    const sliders = [...html.matchAll(/<input [^>]*type="range"[^>]*>/g)].map(([input]) =>
      ["min", "max", "step", "value", "aria-valuetext"].map(
        (name) => input.match(new RegExp(` ${name}="([^"]*)"`))?.[1],
      ),
    );
    expect(sliders).toEqual([
      ["1", "20", undefined, "4", "4 класса"],
      ["1", "5", undefined, "1", "1 урок в неделю"],
      ["15", "120", "5", "30", "30 минут"],
    ]);
    for (const time of ["2 ч", "40 мин", "1 ч 20 мин"]) {
      expect(html).toContain(`>${time}<`);
    }
    expect(html).toContain(">Это примерный расчёт: 10 минут на проверку готового черновика.<");
  });

  it("shows no reviews, no legal links and no prices", () => {
    expect(html).not.toMatch(/Отзывы|Условия|Правила о данных|₽|руб\.|Цены|Стоимость/);
  });

  // The build for the browser puts a small picture into the page itself, and so must the render.
  it("holds the logo as the browser's script draws it", () => {
    expect(html).toContain('src="data:image/svg+xml,');
  });
});

describe("the scattered cards", () => {
  const { pile } = START_TEXTS;
  const cards = (photos: Record<string, string>) =>
    renderToStaticMarkup(<ScatteredCards photos={photos} />);
  const stripes = /data-slot="start-stripes"/g;

  it("are one picture for a screen reader, with the names of the materials", () => {
    expect(cards({})).toMatch(
      new RegExp(`^<div role="img" aria-label="${pile.picturesLabel}"`, "u"),
    );
  });

  it("show stripes on the three photo cards while they have no picture file", () => {
    const out = cards({});
    expect(out.match(stripes)).toHaveLength(3);
    expect(out).not.toContain("<img");
  });

  it("show a picture in the card with its file name, and stripes on the two others", () => {
    const out = cards({ "./start-photos/board.jpg": "/assets/board.jpg" });
    expect(out).toMatch(new RegExp(`>${pile.board}</b><img src="/assets/board.jpg"`, "u"));
    expect(out.match(stripes)).toHaveLength(2);
  });
});

describe("the count of the calculator for a tutor", () => {
  it("counts the three times again when a slider moves", () => {
    expect(tutorWeek({ classes: 6, lessonsPerWeek: 2, minutes: 45 })).toMatchObject({
      classes: "6 классов",
      lessonsEach: "2 урока в неделю",
      minutesEach: "45 минут",
      now: "9 ч",
      withProduct: "2 ч",
      saved: "7 ч",
    });
    expect(tutorWeek({ classes: 1, lessonsPerWeek: 5, minutes: 15 })).toMatchObject({
      classes: "1 класс",
      lessonsEach: "5 уроков в неделю",
      now: "1 ч 15 мин",
      withProduct: "50 мин",
      saved: "25 мин",
    });
    expect(tutorWeek({ classes: 20, lessonsPerWeek: 5, minutes: 120 })).toMatchObject({
      now: "200 ч",
      withProduct: "16 ч 40 мин",
      saved: "183 ч 20 мин",
    });
  });

  it("takes the check minutes from the one place in the texts", () => {
    const { tutor } = START_TEXTS;
    const set = tutor.draftMinutes;
    onTestFinished(() => void (tutor.draftMinutes = set));
    tutor.draftMinutes = 20;
    expect(tutorWeek(tutor.start)).toMatchObject({ withProduct: "1 ч 20 мин", saved: "40 мин" });
  });
});

describe("the script of the start page", () => {
  const { files, packages } = firstLoad(resolve(src, "scopes/auth/startMain.tsx"));

  it("leaves the drawing of the cartoon for after the page shows", () => {
    expect([...files].map((path) => relative(src, path))).not.toContain(
      "scopes/auth/startCartoonArt.ts",
    );
  });

  it("loads no router and no queries", () => {
    for (const name of ["react-router", "@tanstack/react-query", "@airepetitor/contract"]) {
      expect(packages).not.toContain(name);
    }
  });

  it("loads only the parts of the app and its own files, so no lesson, trainer or team code", () => {
    const local = [...files].map((path) => relative(src, path));
    expect(local).toContain("scopes/auth/StartPage.tsx");
    for (const path of local) {
      expect(path).toMatch(/^(components\/(ui|kit)\/|lib\/|scopes\/auth\/[Ss]tart)/);
    }
  });
});
