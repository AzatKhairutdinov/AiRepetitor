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
beforeEach(() => void (choice.script = "latin"));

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

const draw = (answer: object, language = "es", name = "Испанский") => {
  const client = new QueryClient();
  client.setQueryData(getProfilesGetDictionaryQueryKey("p1"), answer);
  const profile = { id: "p1", language, name, createdAt: "2026-03-01T08:00:00Z" };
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

/** The buttons of the Topics: the text of each. */
const tags = (out: string) =>
  [...out.matchAll(/<button[^>]*aria-pressed[^>]*>(.*?)<\/button>/g)].map((m) =>
    m[1]!.replaceAll("<!-- -->", ""),
  );

/** The buttons under the words: the text of each. */
const topicButtons = (out: string) =>
  [...out.matchAll(/<button[^>]*aria-label="Тема слова[^>]*>(.*?)<\/button>/g)].map((m) =>
    m[1]!.replaceAll("<!-- -->", ""),
  );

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
  it("shows all words in one list under letter headings, with the Topics and their numbers", () => {
    const out = draw({ status: 200, data: DICTIONARY });
    expect(headings(out, 2)).toEqual(["A", "M", "S"]);
    expect(tags(out)).toEqual(["Все · 3", "Дом и быт · 2", "Чувства · 1"]);
    const order = ["la almohada", "la manta", "soñar"].map((word) => out.indexOf(`>${word}<`));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(0);
  });

  it("names the language above the heading «Все слова»", () => {
    const out = draw({ status: 200, data: DICTIONARY });
    expect(out.replaceAll("<!-- -->", "")).toContain(">Словарь · Испанский</p>");
    expect(headings(out, 1)).toEqual(["Все слова"]);
  });

  it("shows «Разобрать» right after «Все» while a word has no Topic, and no empty Topic", () => {
    const unsorted = {
      id: "t0",
      title: "Разобрать",
      unsorted: true,
      words: [{ id: "w4", word: "tinte", article: "el", translation: "краска" }],
    };
    const empty = { id: "t3", title: "Работа", words: [] };
    const topics = [unsorted, ...DICTIONARY.topics, empty];
    const out = draw({ status: 200, data: { choices: [], topics } });
    expect(tags(out)).toEqual(["Все · 4", "Разобрать · 1", "Дом и быт · 2", "Чувства · 1"]);
    // Under each word its Topic, or the question while it has none.
    expect(topicButtons(out)).toEqual([
      "Дом и быт ▾",
      "Дом и быт ▾",
      "Чувства ▾",
      "Выбрать тему ▾",
    ]);
    expect(out).toContain('aria-label="Тема слова el tinte: не выбрана. Изменить"');
  });

  it("shows the preposition, the translation, the example and the Topic of a word", () => {
    const out = draw({ status: 200, data: DICTIONARY });
    expect(out).toContain(">soñar</span> con</span>");
    for (const text of ["мечтать о", "Necesito otra manta."]) expect(out).toContain(`>${text}<`);
    expect(topicButtons(out)).toContain("Чувства ▾");
    expect(out).toContain('aria-label="Тема слова la manta: Дом и быт. Изменить"');
  });

  it("shows «Уже знаю», and on a known word the mark «Знаю» with «Вернуть в тренировки»", () => {
    const [home, feelings] = DICTIONARY.topics;
    const words = home!.words.map((w) => (w.id === "w1" ? { ...w, known: true } : w));
    const topics = [{ ...home!, words }, feelings!];
    const out = draw({ status: 200, data: { choices: [], topics } });
    const names = [...out.matchAll(/aria-label="((?:Уже знаю|Вернуть в тренировки)[^"]*)"/g)];
    expect(names.map((m) => m[1])).toEqual([
      "Уже знаю: la almohada",
      "Вернуть в тренировки: la manta",
      "Уже знаю: soñar",
    ]);
    expect(out.match(/>Знаю</g)).toHaveLength(1);
    // The known word keeps its place in the list and in the number of its Topic.
    expect(tags(out)).toEqual(["Все · 3", "Дом и быт · 2", "Чувства · 1"]);
  });

  /** The Dictionary of one Topic with these words. */
  const only = (
    ...words: {
      word: string;
      form?: string;
      regularForm?: boolean;
      principalParts?: { form: string; irregular?: boolean }[];
      hasForms?: boolean;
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
  /** The line with the form of a verb, as markup. */
  const forms = (out: string) =>
    [
      ...out.matchAll(/<p[^>]*>([^<]*(?:<!-- -->)?<span class="[^"]*text-changed[^"]*">.*?)<\/p>/g),
    ].map((m) => m[1]!.replaceAll("<!-- -->", "").replace(/ class="[^"]*"/, ""));

  it("shows the form of a verb in red, with «yo» in the normal colour", () => {
    const out = draw(
      only({ word: "conducir", form: "yo conduzco" }, { word: "ponerse", form: "me pongo" }),
    );
    expect(forms(out)).toEqual(["yo <span>conduzco</span>", "<span>me pongo</span>"]);
  });

  it("shows a form that follows the rule in the normal colour", () => {
    const out = draw(only({ word: "levantarse", form: "me levanto", regularForm: true }));
    expect(out).toContain(">me levanto</p>");
    expect(out).not.toContain("text-changed");
  });

  it("keeps the «я» pronoun of French in the normal colour, and a past form is all red", () => {
    const out = draw(only({ word: "avoir", form: "j’ai" }, { word: "go", form: "went" }), "fr");
    expect(forms(out)).toEqual(["j’<span>ai</span>", "<span>went</span>"]);
  });

  it("shows the past forms of an English verb, red where they do not follow the rule", () => {
    const principalParts = [{ form: "showed" }, { form: "shown", irregular: true }];
    const out = draw(only({ word: "show", principalParts, hasForms: true }), "en");
    expect(out).toContain('>showed</span>, <span class="font-bold text-changed">shown</span></p>');
  });

  it("shows «Спряжение» for a verb with a ready table only", () => {
    const out = draw(only({ word: "conducir", hasForms: true }, { word: "hablar" }));
    const names = [...out.matchAll(/aria-label="(Спряжение[^"]*)"/g)].map((m) => m[1]);
    expect(names).toEqual(["Спряжение: conducir"]);
  });

  it("shows no form for a word without one", () => {
    const out = draw(only({ word: "hablar" }));
    expect(out).not.toContain("text-changed");
  });

  it("shows a Serbian form in the script of the screen", () => {
    const words = only({ word: "moći", form: "ja mogu" });
    expect(forms(draw(words, "sr", "Сербский"))).toEqual(["ja <span>mogu</span>"]);
    choice.script = "cyrillic";
    expect(forms(draw(words, "sr", "Сербский"))).toEqual(["ја <span>могу</span>"]);
  });

  it("has a search field named after the learned language", () => {
    const out = draw({ status: 200, data: DICTIONARY });
    expect(out).toContain(">Поиск по-испански или по-русски</label>");
    expect(out).toContain('role="combobox"');
  });

  it("says that words will come after the first material", () => {
    const out = draw({ status: 200, data: { choices: [], topics: [] } });
    expect(headings(out, 1)).toEqual(["Все слова"]);
    expect(out).toContain("Здесь появятся слова после первого материала.");
    expect(out).not.toContain('role="combobox"');
    expect(tags(out)).toEqual([]);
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
    expect(headings(draw({ status: 200, data: serbian }, "sr"), 2)).toEqual(["C", "V"]);
    choice.script = "cyrillic";
    const out = draw({ status: 200, data: serbian }, "sr");
    expect(headings(out, 2)).toEqual(["В", "Ц"]);
    expect(out).toContain(">вода<");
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
