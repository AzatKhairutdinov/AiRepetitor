import {
  getGetVerbCreditsQueryKey,
  getProfilesGetDictionaryQueryKey,
} from "@airepetitor/contract/react-query";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Outlet, Route, Routes, matchRoutes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as SerbianScript from "@/shared/serbian/script.tsx";
import { DictionaryScreen } from "./DictionaryScreen.tsx";
import { textbookRoutes } from "./routes.tsx";
import { VerbCredits } from "./VerbCredits.tsx";

// The choice of Serbian script lives in the browser, so a static page has none to read.
const choice = vi.hoisted(() => ({ script: "latin" }));
vi.mock("@/shared/serbian/script.tsx", async (original) => ({
  ...(await original<typeof SerbianScript>()),
  useSerbianScript: () => [choice.script, () => undefined],
}));
// A static page has no window to measure, so each test says which layout it draws.
const layout = vi.hoisted(() => ({ wide: false }));
vi.mock("./useWideScreen.ts", () => ({ useWideScreen: () => layout.wide }));
beforeEach(() => {
  choice.script = "latin";
  layout.wide = false;
});

const DICTIONARY = {
  choices: [],
  topics: [
    {
      id: "t1",
      title: "Дом и быт",
      words: [
        {
          id: "w1",
          word: "manta",
          article: "la",
          translation: "одеяло",
          example: "Necesito otra manta.",
        },
        { id: "w2", word: "almohada", article: "la", translation: "подушка" },
      ],
    },
    {
      id: "t2",
      title: "Чувства",
      words: [{ id: "w3", word: "soñar", preposition: "con", translation: "мечтать о" }],
    },
  ],
};

const draw = (answer: object, language = "es", name = "Испанский", readOnly = false) => {
  const client = new QueryClient();
  client.setQueryData(getProfilesGetDictionaryQueryKey("p1"), answer);
  const profile = { id: "p1", language, name, createdAt: "2026-03-01T08:00:00Z", readOnly };
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/profiles/p1/dictionary"]}>
        <Routes>
          <Route
            path="/profiles/:profileId"
            element={<Outlet context={{ profile, materials: [] }} />}
          >
            <Route path="dictionary" element={<DictionaryScreen />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

const headings = (out: string, level: number) =>
  [...out.matchAll(new RegExp(`<h${level}[^>]*>(.*?)</h${level}>`, "g"))].map((m) => m[1]);

/** The text of a piece of markup, with one space between its parts. */
const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** The rows of the words. */
const rows = (out: string) =>
  [...out.matchAll(/<li id="word-[^"]*"[^>]*>(.*?)<\/li>/g)].map((m) => text(m[1]!));

/** The names of the buttons of the word details. */
const actions = (out: string) =>
  [
    ...out.matchAll(/aria-label="((?:Спряжение|Уже знаю|Вернуть в тренировки|Тема слова)[^"]*)"/g),
  ].map((m) => m[1]);

describe("textbookRoutes", () => {
  it("has the page of «Словарь»", () => {
    expect(matchRoutes(textbookRoutes, "/dictionary")?.at(-1)?.route.path).toBe("dictionary");
  });

  it("has the page of the credits of the verb forms", () => {
    expect(matchRoutes(textbookRoutes, "/dictionary/credits")?.at(-1)?.route.path).toBe(
      "dictionary/credits",
    );
  });
});

describe("DictionaryScreen", () => {
  it("shows all words in one column with no letter headings", () => {
    const out = draw({ status: 200, data: DICTIONARY });
    expect(headings(out, 2)).toEqual([]);
    expect(rows(out)).toEqual(["la almohada подушка", "la manta одеяло", "soñar con мечтать о"]);
  });

  it("names the language below the heading «Словарь»", () => {
    const out = draw({ status: 200, data: DICTIONARY });
    expect(headings(out, 1)).toEqual(["Словарь"]);
    expect(out).toContain(">Испанский</p>");
  });

  it("has a button of the list of Topics, with «Все слова» chosen", () => {
    const out = draw({ status: 200, data: DICTIONARY });
    expect(text(out)).toContain("Тема: Все слова");
  });

  it("shows no pictures of words", () => {
    for (const wide of [false, true]) {
      layout.wide = wide;
      expect(draw({ status: 200, data: DICTIONARY })).not.toContain("<img");
      expect(draw({ status: 200, data: { choices: [], topics: [] } })).not.toContain("<img");
    }
  });

  it("shows no details on a narrow screen before a word is tapped", () => {
    const out = draw({ status: 200, data: DICTIONARY });
    expect(out.match(/<li id="word-[^"]*"[^>]*><button[^>]*aria-expanded="false"/g)).toHaveLength(
      3,
    );
    expect(out).not.toContain("aria-current");
    expect(out).not.toContain("Карточка слова");
    expect(out).not.toContain("Necesito otra manta.");
    expect(actions(out)).toEqual([]);
  });

  it("shows the first word of the list in the card of a wide screen, and marks its row", () => {
    layout.wide = true;
    const out = draw({ status: 200, data: DICTIONARY });
    expect(out).toContain('aria-label="Карточка слова"');
    expect(headings(out, 2)).toEqual(["la almohada"]);
    expect(out.match(/aria-current="true"/g)).toHaveLength(1);
    expect(out).not.toContain('aria-expanded="true"');
    expect(actions(out)).toEqual([
      "Тема слова la almohada: Дом и быт. Изменить",
      "Уже знаю: la almohada",
    ]);
    expect(out).toContain(">Тема: Дом и быт</button>");
  });

  /** The Dictionary of one Topic with these words. */
  const only = (
    ...words: {
      word: string;
      preposition?: string;
      example?: string;
      form?: string;
      regularForm?: boolean;
      principalParts?: { form: string; irregular?: boolean }[];
      hasForms?: boolean;
      known?: boolean;
    }[]
  ) => ({
    status: 200,
    data: {
      choices: [],
      topics: [
        {
          id: "t1",
          title: "Город",
          words: words.map((w, i) => ({ id: `v${i}`, translation: "глагол", ...w })),
        },
      ],
    },
  });

  it("shows the word, the translation and the example in the card", () => {
    layout.wide = true;
    const out = draw(only({ word: "soñar", preposition: "con", example: "Sueño con Perú." }));
    expect(headings(out, 2).map((h) => h!.replaceAll("<!-- -->", ""))).toEqual(["soñar con"]);
    expect(out).toContain(">глагол</p>");
    expect(out).toContain(">Sueño con Perú.</p>");
  });

  it("offers «Выбрать тему» in place of «Тема» while the word has no Topic", () => {
    layout.wide = true;
    const words = [{ id: "w4", word: "tinte", article: "el", translation: "краска" }];
    const topics = [{ id: "t0", title: "Разобрать", unsorted: true, words }];
    const out = draw({ status: 200, data: { choices: [], topics } });
    expect(out).toContain(">Выбрать тему</button>");
    expect(actions(out)).toContain("Тема слова el tinte: не выбрана. Изменить");
  });

  it("puts a drawn tick at a known word, and offers «Вернуть в тренировки»", () => {
    layout.wide = true;
    const out = draw(only({ word: "hablar", known: true }, { word: "ir" }));
    expect(rows(out)).toEqual(["hablar глагол", "ir глагол"]);
    const ticked = [...out.matchAll(/<li id="word-([^"]*)"(?:(?!<\/li>).)*aria-label="Знаю"/g)];
    expect(ticked.map((m) => m[1])).toEqual(["v0"]);
    expect(actions(out)).toContain("Вернуть в тренировки: hablar");
    expect(out).not.toContain(">Уже знаю</button>");
  });

  /** The line with the form of a verb in the card, as markup. */
  const forms = (out: string) =>
    [
      ...out.matchAll(/<p[^>]*>([^<]*(?:<!-- -->)?<span class="[^"]*text-changed[^"]*">.*?)<\/p>/g),
    ].map((m) => m[1]!.replaceAll("<!-- -->", "").replace(/ class="[^"]*"/, ""));

  it("shows the form of a verb in red, with «yo» in the normal colour", () => {
    layout.wide = true;
    const conducir = draw(only({ word: "conducir", form: "yo conduzco" }));
    expect(forms(conducir)).toEqual(["yo <span>conduzco</span>"]);
    const ponerse = draw(only({ word: "ponerse", form: "me pongo" }));
    expect(forms(ponerse)).toEqual(["<span>me pongo</span>"]);
  });

  it("shows a form that follows the rule in the normal colour", () => {
    layout.wide = true;
    const out = draw(only({ word: "levantarse", form: "me levanto", regularForm: true }));
    expect(out).toContain(">me levanto</p>");
    expect(out).not.toContain("text-changed");
  });

  it("keeps the «я» pronoun of French in the normal colour, and a past form is all red", () => {
    layout.wide = true;
    expect(forms(draw(only({ word: "avoir", form: "j’ai" }), "fr"))).toEqual(["j’<span>ai</span>"]);
    expect(forms(draw(only({ word: "go", form: "went" }), "en"))).toEqual(["<span>went</span>"]);
  });

  it("shows the past forms of an English verb, red where they do not follow the rule", () => {
    layout.wide = true;
    const principalParts = [{ form: "showed" }, { form: "shown", irregular: true }];
    const out = draw(only({ word: "show", principalParts, hasForms: true }), "en");
    expect(out).toContain('>showed</span>, <span class="font-bold text-changed">shown</span></p>');
  });

  it("has no button that changes a word in a read-only notebook", () => {
    layout.wide = true;
    const out = draw({ status: 200, data: DICTIONARY }, "es", "Испанский", true);
    expect(headings(out, 2)).toEqual(["la almohada"]);
    expect(actions(out)).toEqual([]);
  });

  it("shows «Спряжение» for a verb with a ready table only", () => {
    layout.wide = true;
    const ready = draw(only({ word: "conducir", hasForms: true }));
    expect(actions(ready)).toContain("Спряжение: conducir");
    expect(draw(only({ word: "hablar" }))).not.toContain("Спряжение");
  });

  it("shows no form for a word without one", () => {
    layout.wide = true;
    const out = draw(only({ word: "hablar" }));
    expect(out).not.toContain("text-changed");
  });

  it("shows a Serbian form in the script of the screen", () => {
    layout.wide = true;
    const words = only({ word: "moći", form: "ja mogu" });
    expect(forms(draw(words, "sr", "Сербский"))).toEqual(["ja <span>mogu</span>"]);
    choice.script = "cyrillic";
    expect(forms(draw(words, "sr", "Сербский"))).toEqual(["ја <span>могу</span>"]);
  });

  it("has a search field with no list of suggestions", () => {
    const out = draw({ status: 200, data: DICTIONARY });
    expect(out).toMatch(/<input[^>]*type="search"[^>]*aria-label="Найти слово"/);
    expect(out).not.toContain('role="combobox"');
  });

  it("says that words will come after the first material", () => {
    layout.wide = true;
    const out = draw({ status: 200, data: { choices: [], topics: [] } });
    expect(headings(out, 1)).toEqual(["Словарь"]);
    expect(out).toContain("Здесь появятся слова после первого материала.");
    expect(out).not.toContain('type="search"');
    expect(out).not.toContain("Карточка слова");
    expect(out).not.toContain("Тема:");
  });

  it("shows the reason and «Повторить» when the Dictionary cannot be read", () => {
    const out = draw({ status: 404, data: { message: "Нет такого профиля" } });
    expect(out).toContain("Не удалось открыть Словарь.");
    expect(out).toContain(">Повторить</button>");
  });

  it("shows Serbian words in the chosen script, in its order, with the switch", () => {
    const serbian = {
      choices: [],
      topics: [
        {
          id: "t1",
          title: "Город",
          words: ["voda", "cvet"].map((word, i) => ({ id: `w${i}`, word, translation: "слово" })),
        },
      ],
    };
    expect(rows(draw({ status: 200, data: serbian }, "sr"))).toEqual(["cvet слово", "voda слово"]);
    choice.script = "cyrillic";
    const out = draw({ status: 200, data: serbian }, "sr");
    expect(rows(out)).toEqual(["вода слово", "цвет слово"]);
    expect(out).toContain('aria-label="Азбука сербского"');
  });
});

describe("VerbCredits", () => {
  const page = (answer: object, language: "es" | "en" = "es") => {
    const client = new QueryClient();
    client.setQueryData(getGetVerbCreditsQueryKey(language), answer);
    return renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <Routes>
            <Route element={<Outlet context={{ profile: { language } }} />}>
              <Route path="/" element={<VerbCredits />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  };

  it("shows the credits and licences as they are loaded", () => {
    const out = page({ status: 200, data: { text: "Verb forms: Wiktionary contributors" } });
    expect(out).toContain(">Verb forms: Wiktionary contributors</p>");
    expect(out).not.toContain("Повторить");
  });

  it("shows the credits of the language of the Profile", () => {
    const answer = { status: 200, data: { text: "Based on AGID" } };
    expect(page(answer, "en")).toContain(">Based on AGID</p>");
  });

  it("shows the reason and «Повторить» when they are not loaded", () => {
    const out = page({ status: 404, data: { message: "Тексты лицензий ещё не загружены" } });
    expect(out).toContain("Тексты лицензий ещё не загружены");
    expect(out).toContain(">Повторить</button>");
  });
});
