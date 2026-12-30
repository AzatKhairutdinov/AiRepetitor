import { readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { firstLoad, src } from "@/firstLoad.ts";
import { startPage } from "../../../startPagePlugin.ts";
import { ENTRY_ADDRESSES } from "./entry.ts";
import { ScatteredCards } from "./StartPile.tsx";
import { START_TEXTS } from "./startTexts.ts";

/** The part of the start page plugin these tests call. */
interface PagePlugin {
  transformIndexHtml: (html: string, page: { filename: string }) => Promise<{ html: string }>;
}

const file = resolve(src, "../start-page.html");

describe("the built start page", { timeout: 60_000 }, async () => {
  const plugin = startPage("http://api") as unknown as PagePlugin;
  const { html } = await plugin.transformIndexHtml(readFileSync(file, "utf8"), { filename: file });
  const { first, pile, how, only, compare, questions, end, menu, tryFree, noCard } = START_TEXTS;

  it("holds the texts of all its blocks and all five answers without a script", () => {
    const texts = [
      first.heading,
      `${first.question} ${START_TEXTS.description}`,
      ...first.trial,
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
    expect(blocks).toEqual(["first", "pile", "how", "only", "why", "qa", "end"]);
  });

  it("names each moment of the comparison as the header of its row", () => {
    const names = [...html.matchAll(/<th[^>]*scope="row"[^>]*>([^<]*)<\/th>/g)];
    expect(names.map(([, name]) => name)).toEqual(START_TEXTS.compare.rows.map((row) => row.when));
  });

  it("has one first-level heading and one second-level heading for each later block", () => {
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html.match(/<h2[\s>]/g)).toHaveLength(html.match(/<section /g)!.length - 1);
  });

  it("opens «Создать аккаунт» and «Вход», and its menu links jump to their blocks", () => {
    const links = [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/g)];
    expect(links.map(([, href, text]) => [text, href])).toEqual([
      [menu.how, "#how"],
      [menu.questions, "#qa"],
      [menu.signIn, "/sign-in"],
      [tryFree, "/sign-up"],
      [tryFree, "/sign-up"],
    ]);
    const entries = ENTRY_ADDRESSES.map((entry) => entry.path);
    expect(entries).toEqual(expect.arrayContaining(["/sign-up", "/sign-in"]));
    expect(html).toContain('id="how"');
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
