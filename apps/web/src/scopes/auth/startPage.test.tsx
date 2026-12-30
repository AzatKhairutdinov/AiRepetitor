import { readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { firstLoad, src } from "@/firstLoad.ts";
import { startPage } from "../../../startPagePlugin.ts";
import { ENTRY_ADDRESSES } from "./entry.ts";
import { START_TEXTS } from "./startTexts.ts";

/** The part of the start page plugin these tests call. */
interface PagePlugin {
  transformIndexHtml: (html: string, page: { filename: string }) => Promise<{ html: string }>;
}

const file = resolve(src, "../start-page.html");

describe("the built start page", { timeout: 60_000 }, async () => {
  const plugin = startPage("http://api") as unknown as PagePlugin;
  const { html } = await plugin.transformIndexHtml(readFileSync(file, "utf8"), { filename: file });
  const { first, how, demo, only, grow, questions, end, menu, tryFree, noCard } = START_TEXTS;

  it("holds the texts of all its blocks and all five answers without a script", () => {
    const texts = [
      first.heading,
      `${first.question} ${START_TEXTS.description}`,
      ...first.trial,
      how.heading,
      how.lead,
      ...how.steps.flatMap((step) => [step.title, step.text]),
      only.heading,
      only.text,
      ...only.ticks.flatMap((tick) => [tick.lead, tick.text]),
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
    for (const rule of grow.lessons.slice(2).flatMap((each) => each.rules)) {
      expect(html).not.toContain(rule);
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
      [menu.questions, "#qa"],
      [menu.signIn, "/sign-in"],
      [tryFree, "/sign-up"],
      [tryFree, "/sign-up"],
    ]);
    const entries = ENTRY_ADDRESSES.map((entry) => entry.path);
    expect(entries).toEqual(expect.arrayContaining(["/sign-up", "/sign-in"]));
    expect(html).toContain('id="how"');
    expect(html).toContain('id="demo"');
    expect(html).toContain('id="qa"');
  });

  it("shows no reviews, no legal links and no prices", () => {
    expect(html).not.toMatch(/Отзывы|Условия|Правила о данных|₽|руб\.|Цены|Стоимость/);
  });

  // The build for the browser puts a small picture into the page itself, and so must the render.
  it("holds the logo as the browser's script draws it", () => {
    expect(html).toContain('src="data:image/svg+xml,');
  });
});

describe("the script of the start page", () => {
  const { files, packages } = firstLoad(resolve(src, "scopes/auth/startMain.tsx"));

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
