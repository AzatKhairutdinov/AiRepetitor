// Real files, made with the fonts of the app, read back from their bytes: what a person can search
// and copy, and what stands on which page.
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import pdfMake from "pdfmake/build/pdfmake.js";
import { describe, expect, it, vi } from "vitest";
import type { Dictionary, Textbook } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { dictionaryPart } from "./dictionaryPart.ts";
import { createPdf, paperColour } from "./render.ts";
import { type Block, type Sheet, asWritten, table } from "./sheet.ts";
import { textbookPart } from "./textbookPart.ts";

const file = (name: string) => readFileSync(new URL(name, import.meta.url));

const ASSETS = {
  regular: file("./Onest-Regular.ttf"),
  semibold: file("./Onest-SemiBold.ttf"),
  bold: file("./Onest-Bold.ttf"),
  second: file("./NotoSans-Regular.ttf"),
  tokens: file("../../styles/tokens.css").toString("utf8"),
};

const sheet = (content: Block[]): Sheet => ({
  title: "Bluepen, Испанский",
  notebook: "Испанский",
  content,
});

/**
 * The lines of text of each page, as a reader of PDF files gets them: the glyphs of each page,
 * turned back into letters by the table of their font. A sign that the font does not have, which
 * the file shows as an empty box, reads as «□». Enough for the files of pdfmake only.
 */
function pagesOf(pdf: string): string[][] {
  const objects = new Map(
    [...pdf.matchAll(/(\d+) 0 obj\n([\s\S]*?)\nendobj/g)].map((m) => [m[1]!, m[2]!]),
  );
  const stream = (ref: string) => {
    const body = objects.get(ref)!;
    const start = body.indexOf("stream\n");
    const bytes = Buffer.from(body.slice(start + 7, body.lastIndexOf("\nendstream")), "latin1");
    // The one filter that pdfmake puts on a stream is the deflate of zlib.
    const packed = body.slice(0, start).includes("/Filter");
    return (packed ? inflateSync(bytes) : bytes).toString("latin1");
  };
  const letters = (font: string) => {
    const map = stream(/\/ToUnicode (\d+) 0 R/.exec(objects.get(font)!)![1]!);
    const list = /beginbfrange\s*<\w+>\s*<\w+>\s*\[([\s\S]*?)\]/.exec(map)![1]!;
    const all = [...list.matchAll(/<([^>]*)>/g)].map((m) =>
      String.fromCharCode(...m[1]!.split(" ").map((hex) => Number.parseInt(hex, 16))),
    );
    // The first glyph of a font is its empty box.
    return ["□", ...all.slice(1)];
  };
  const tree = [...objects.values()].find((o) => o.includes("/Type /Pages"))!;
  const kids = /\/Kids \[([^\]]*)\]/.exec(tree)![1]!;
  return [...kids.matchAll(/(\d+) 0 R/g)].map((kid) => {
    const page = objects.get(kid[1]!)!;
    const resources = /\/Resources (\d+) 0 R/.exec(page);
    const fonts = new Map(
      [...(resources ? objects.get(resources[1]!)! : page).matchAll(/\/(F\d+) (\d+) 0 R/g)].map(
        (m) => [m[1]!, letters(m[2]!)],
      ),
    );
    const content = stream(/\/Contents (\d+) 0 R/.exec(page)![1]!);
    let font: string[] = [];
    let baseline: string | undefined;
    let text = "";
    for (const [, name, y, glyphs] of content.matchAll(
      /\/(F\d+) [\d.]+ Tf|1 0 0 1 [\d.-]+ ([\d.-]+) Tm|\[([^\]]*)\] TJ/g,
    )) {
      if (name) font = fonts.get(name)!;
      else if (y !== undefined) {
        if (baseline !== undefined && baseline !== y) text += "\n";
        baseline = y;
      } else
        for (const run of glyphs!.matchAll(/<([0-9a-f]*)>/g))
          text += (run[1]!.match(/.{4}/g) ?? []).map((g) => font[Number.parseInt(g, 16)]).join("");
    }
    return text.split("\n").map((line) => line.trim());
  });
}

const bytes = async (content: Block[]) =>
  Buffer.from(await createPdf(sheet(content), ASSETS).getBuffer()).toString("latin1");

const made = async (content: Block[]) => pagesOf(await bytes(content));

const pageWith = (pages: string[][], line: string) => pages.findIndex((p) => p.includes(line));

const many = <T>(count: number, make: (i: number) => T): T[] =>
  Array.from({ length: count }, (_, i) => make(i));

/** A text of several lines, which ends in a word of its own. */
const long = (end: string) => `${"и так далее ".repeat(20)}${end}`;

const textbook = (topics: number, entries: number): Textbook => ({
  sections: [
    {
      key: "grammar",
      title: "Грамматика",
      topics: many(topics, (t) => ({
        id: `t${t}`,
        title: `Тема номер ${t}`,
        entries: many(entries, (e) => ({
          id: `e${t}-${e}`,
          title: `Правило ${t}.${e}`,
          rule: [long(`объяснено ${t}.${e}`)],
          examples: [{ target: `Ejemplo ${t}.${e}`, translation: `пример ${t}.${e}` }],
          seeAlso: [],
          angles: [],
        })),
      })),
    },
  ],
});

describe("a file", () => {
  it("is A4 with the logo and the notebook name first, and a number on each page", async () => {
    const definition = vi.spyOn(pdfMake, "createPdf");
    const pdf = await bytes(textbookPart(textbook(3, 8), "es", false));
    expect(definition.mock.calls[0]![0]).toMatchObject({
      pageSize: "A4",
      content: expect.arrayContaining([
        expect.objectContaining({
          columns: [expect.objectContaining({ svg: expect.any(String) }), expect.anything()],
        }),
      ]),
    });
    definition.mockRestore();
    expect(pdf).toContain("/MediaBox [0 0 595.28 841.89]");
    const pages = pagesOf(pdf);
    expect(pages[0]!.slice(0, 2)).toEqual(["Bluepen", "Испанский"]);
    expect(pages.length).toBeGreaterThan(2);
    expect(pages.map((page) => page.at(-1))).toEqual(pages.map((_, i) => String(i + 1)));
  });

  it("gives the real text, with the letters of the studied languages", async () => {
    const letters = "ñ š đ ç œ ß → Ћирилица ђ љ њ џ";
    const pages = await made([{ text: letters }, { text: "semi‐bold non‑breaking" }]);
    expect(pages[0]).toContain(letters);
    expect(pages[0]).toContain("semi-bold non-breaking");
  });

  it("draws with its second font the sounds that Onest does not have", async () => {
    const [sounds, word] = ["ɪ ə ʃ ŋ ɛ̃", "[ˈʃɪp], θ"];
    const pdf = await bytes([
      { text: sounds },
      { text: [{ text: word, style: "word" }], style: "topic" },
    ]);
    expect(pagesOf(pdf)[0]).toEqual(expect.arrayContaining([sounds, word]));
    expect(pdf).toContain("NotoSans");
  });

  it("writes with other signs, or leaves out, what neither font has", async () => {
    const pages = await made([{ text: "a ↔ b ⇒ c ✔️ ✗ ∅ ✅ 好 d" }]);
    expect(pages[0]).toContain("a ←→ b → c ✓ × Ø   d");
  });

  it("draws the lines of a table thin and grey", async () => {
    const layouts = vi.spyOn(pdfMake, "addTableLayouts");
    const columns = ["Лицо", "Форма"];
    const rows = [["yo", "soy"].map((text) => ({ segments: [{ text, changed: false }] }))];
    const pages = await made([table({ columns, rows }, asWritten, asWritten)]);
    const { thinLines } = layouts.mock.calls[0]![0];
    layouts.mockRestore();
    const node = { table: { body: [[], []], widths: ["auto", "auto"] } };
    expect(thinLines!.hLineWidth(1, node)).toBe(0.5);
    expect(thinLines!.hLineColor(1, node)).toBe(paperColour(ASSETS.tokens, "--line"));
    expect(pages[0]).toContain("yosoy");
  });

  it("names in its list of contents the page where each topic starts", async () => {
    const pages = await made(textbookPart(textbook(4, 8), "es", false));
    const starts = many(4, (t) => {
      const title = `Тема номер ${t}`;
      const listed = pages[0]!.find((line) => new RegExp(`^${title}\\d+$`).test(line));
      return { listed: Number(listed?.slice(title.length)), at: pageWith(pages, title) + 1 };
    });
    for (const { listed, at } of starts) expect(listed).toBe(at);
    expect(starts.at(-1)!.at).toBeGreaterThan(starts[0]!.at);
  });

  it("keeps a rule with its examples on one page", async () => {
    const pages = await made(textbookPart(textbook(3, 8), "es", false));
    for (const t of [0, 1, 2])
      for (let e = 0; e < 8; e++) {
        const page = pageWith(pages, `Правило ${t}.${e}`);
        expect(pages[page]!.join(" ")).toContain(`объяснено ${t}.${e}`);
        expect(pages[page]).toContain(`Ejemplo ${t}.${e} → пример ${t}.${e}`);
      }
  });

  it("keeps a word, its translation and its forms on one page", async () => {
    const dictionary: Dictionary = {
      choices: [],
      topics: [
        {
          id: "d1",
          title: "Глаголы",
          words: many(60, (i) => ({
            id: `w${i}`,
            // Three digits, so the words stand in the order of their numbers.
            word: `verbo ${100 + i}`,
            translation: long(`конец ${100 + i}`),
            form: `yo verbo ${100 + i}`,
          })),
        },
      ],
    };
    const pages = await made(dictionaryPart(dictionary, "es", false));
    expect(pages.length).toBeGreaterThan(2);
    for (let i = 100; i < 160; i++) {
      const page = pages.find((p) => p.some((line) => line.startsWith(`verbo ${i} – `)))!;
      expect(page.join(" ")).toContain(`конец ${i}`);
      expect(page).toContain(`yo verbo ${i}`);
    }
  });
});

describe("a colour on paper", () => {
  it("is the light value of a token of the app", () => {
    expect(paperColour(ASSETS.tokens, "--ink")).toBe("#1b2733");
    expect(paperColour(ASSETS.tokens, "--changed")).toBe("#b4462f");
    expect(paperColour(ASSETS.tokens, "--marker")).toBe("#ffe895");
  });

  it("is what a see-through colour looks like on white", () => {
    expect(paperColour("--a: oklch(0 0 0 / 50%);", "--a")).toBe("#808080");
    expect(paperColour("--b: oklch(1 0 0);", "--b")).toBe("#ffffff");
  });
});
