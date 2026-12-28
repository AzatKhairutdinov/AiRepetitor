import {
  getProfilesGetDictionaryQueryKey,
  getProfilesGetTextbookQueryKey,
} from "@airepetitor/contract/react-query";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Outlet, Route, Routes, matchRoutes } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type * as SerbianScript from "@/shared/serbian/script.tsx";
import { textbookRoutes } from "./routes.tsx";
import { TextbookScreen } from "./TextbookScreen.tsx";

// The choice of Serbian script lives in the browser, so a static page has none to read.
vi.mock("@/shared/serbian/script.tsx", async (original) => ({
  ...(await original<typeof SerbianScript>()),
  useSerbianScript: () => ["latin", () => undefined],
}));

const PROFILE = { id: "p1", language: "en", name: "Английский", createdAt: "2026-03-01T08:00:00Z" };

const entry = (id: string, title: string, seeAlso: { id: string; title: string }[] = []) => ({
  id,
  title,
  rule: [`Правило «${title}».`],
  examples: [],
  seeAlso,
  angles: [],
});

const TEXTBOOK = {
  sections: [
    {
      key: "grammar",
      title: "Грамматика",
      topics: [
        {
          id: "t1",
          title: "Прошедшее время",
          entries: [entry("e1", "Past Simple", [{ id: "e2", title: "Артикль the" }])],
        },
        { id: "t2", title: "Артикли", entries: [entry("e2", "Артикль the")] },
      ],
    },
    {
      key: "functions",
      title: "Речевые функции",
      topics: [
        {
          id: "t3",
          title: "Путешествия",
          entries: [
            {
              ...entry("e3", "В дороге"),
              examples: [{ target: "Where is my luggage?", translation: "Где мой багаж?" }],
            },
          ],
        },
      ],
    },
  ],
};

const DICTIONARY = {
  topics: [
    { id: "dt1", title: "Дорога", words: [{ id: "w1", word: "luggage", translation: "багаж" }] },
  ],
};

const draw = (
  at: string,
  dictionary?: typeof DICTIONARY,
  { textbook = TEXTBOOK as object, language = "en" } = {},
) => {
  const client = new QueryClient();
  client.setQueryData(getProfilesGetTextbookQueryKey("p1"), { status: 200, data: textbook });
  if (dictionary)
    client.setQueryData(getProfilesGetDictionaryQueryKey("p1"), { status: 200, data: dictionary });
  const context = { profile: { ...PROFILE, language }, materials: [] };
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route path="/profiles/:profileId" element={<Outlet context={context} />}>
            <Route path="textbook" element={<TextbookScreen />} />
            <Route path="textbook/:topicId" element={<TextbookScreen />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

/** The text of the page without the list of Topics beside it. */
const sheets = (out: string) => out.slice(out.indexOf("<article"));

/** The ivory sheets of the page, each from its start to the start of the next. */
const ivory = (out: string) => out.split(/<section class="(?=[^"]*bg-ivory )/).slice(1);

/** The links of the list of Topics, in order, and which one is chosen. */
const listed = (out: string) =>
  [...out.slice(0, out.indexOf("<article")).matchAll(/<a ([^>]*)>([^<]*)<\/a>/g)].map(
    ([, attributes, text]) => ({ text, chosen: attributes!.includes('aria-current="page"') }),
  );

/** The classes of the line that holds «← Весь учебник». */
const wayBack = (sheet = "") =>
  sheet.match(/<p [^>]*class="([^"]*)"[^>]*><a [^>]*>← Весь учебник<\/a>/)?.[1]?.split(" ");

describe("textbookRoutes", () => {
  it("has a page for the whole textbook and a page for one Topic", () => {
    expect(matchRoutes(textbookRoutes, "/textbook")?.at(-1)?.route.path).toBe("textbook");
    expect(matchRoutes(textbookRoutes, "/textbook/t1")?.at(-1)?.params).toEqual({ topicId: "t1" });
  });
});

describe("TextbookScreen", () => {
  it("shows every Section and Topic of «Учебник» beside the list «Темы учебника»", () => {
    const out = draw("/profiles/p1/textbook");
    expect(out).toContain('aria-label="Темы учебника"');
    expect(out).toContain('href="/profiles/p1/textbook/t2"');
    expect(sheets(out)).toMatch(/<h1[^>]*>Учебник<\/h1>/);
    for (const title of ["Грамматика", "Речевые функции"])
      expect(sheets(out)).toMatch(new RegExp(`<h2[^>]*>${title}</h2>`));
    for (const title of ["Прошедшее время", "Артикли", "Путешествия"])
      expect(sheets(out)).toMatch(new RegExp(`<h3[^>]*>${title}</h3>`));
    expect(out).not.toContain("← Весь учебник");
    // «см. также» stays on the page.
    expect(out).toContain('href="/profiles/p1/textbook#study-e2"');
  });

  it("starts the list with «Весь учебник», chosen on the whole textbook", () => {
    const out = draw("/profiles/p1/textbook");
    expect(listed(out)[0]).toEqual({ text: "Весь учебник", chosen: true });
    expect(listed(out).filter((l) => l.chosen)).toHaveLength(1);
    // The name of the list is for a screen reader only; the Sections stay in sight.
    expect(out).not.toContain(">Темы учебника<");
    for (const title of ["Грамматика", "Речевые функции"])
      expect(out.slice(0, out.indexOf("<article"))).toContain(`>${title}</p>`);
  });

  it("chooses the Topic in the list on its page, not «Весь учебник»", () => {
    const out = draw("/profiles/p1/textbook/t1");
    expect(listed(out)[0]).toEqual({ text: "Весь учебник", chosen: false });
    expect(listed(out).filter((l) => l.chosen)).toEqual([
      { text: "Прошедшее время", chosen: true },
    ]);
  });

  it("keeps the headings of «Учебник» and its Sections for a screen reader and paper only", () => {
    const out = sheets(draw("/profiles/p1/textbook"));
    const headings = [...out.matchAll(/<h[12] [^>]*class="([^"]*)"/g)];
    expect(headings).toHaveLength(3);
    for (const [, classes] of headings) {
      expect(classes).toContain("sr-only");
      expect(classes).toContain("print:not-sr-only");
    }
  });

  it("names the Section on each sheet, not on paper of the whole textbook", () => {
    const found = ivory(draw("/profiles/p1/textbook"));
    const names = ["Грамматика", "Грамматика", "Речевые функции"];
    expect(found).toHaveLength(names.length);
    for (const [i, sheet] of found.entries()) {
      const line = new RegExp(`<p [^>]*class="([^"]*)"[^>]*>Учебник · ${names[i]}</p><h3`);
      expect(sheet.match(line)?.[1]).toContain("print:hidden");
    }
  });

  it("prints the line with the Section on the page of a Topic", () => {
    const [sheet] = ivory(draw("/profiles/p1/textbook/t1"));
    const line = sheet!.match(/<p [^>]*class="([^"]*)"[^>]*>Учебник · Грамматика<\/p><h1/);
    expect(line?.[1]).toBeDefined();
    expect(line?.[1]).not.toContain("print:hidden");
  });

  it("shows one Topic with «← Весь учебник» on its page", () => {
    const out = draw("/profiles/p1/textbook/t1");
    expect(out).toMatch(/<a[^>]*href="\/profiles\/p1\/textbook"[^>]*>← Весь учебник<\/a>/);
    expect(sheets(out)).toMatch(/<h1[^>]*>Прошедшее время<\/h1>/);
    expect(sheets(out)).toContain("1 правило");
    expect(sheets(out)).not.toContain("В дороге");
    expect(sheets(out)).not.toContain("Правило «Артикль the».");
    // «см. также» to another Topic leads to its page, at the rule.
    expect(out).toContain('href="/profiles/p1/textbook/t2#study-e2"');
  });

  it("draws «← Весь учебник» and «См. также» in the link colour of the design", () => {
    const out = sheets(draw("/profiles/p1/textbook/t1"));
    const links = [...out.matchAll(/<a ([^>]*)>(← Весь учебник|Артикль the)<\/a>/g)];
    expect(links.map((m) => m[2])).toEqual(["← Весь учебник", "Артикль the"]);
    for (const [, attributes] of links) expect(attributes).toContain('class="text-primary"');
  });

  it("gives a hint from «Словарь» on a word in the text", () => {
    const out = draw("/profiles/p1/textbook/t3", DICTIONARY);
    expect(out).toContain("<b>luggage</b> — багаж");
  });

  it("opens without hints while «Словарь» is not there", () => {
    const out = draw("/profiles/p1/textbook/t3");
    expect(sheets(out)).toContain("Where is my luggage?");
    expect(out).not.toContain('role="tooltip"');
  });

  it("has «← Весь учебник» on the sheet of a Topic, only where the list is hidden", () => {
    const [sheet] = ivory(draw("/profiles/p1/textbook/t1"));
    expect(wayBack(sheet)).toEqual(expect.arrayContaining(["lg:hidden", "print:hidden"]));
  });

  it("says on a sheet that there is no such Topic, with «← Весь учебник»", () => {
    const [sheet] = ivory(draw("/profiles/p1/textbook/gone"));
    expect(sheet).toContain("Такой темы в учебнике нет.");
    expect(wayBack(sheet)).toEqual(expect.arrayContaining(["lg:hidden", "print:hidden"]));
  });

  it("shows an empty textbook on one sheet, with no list", () => {
    const out = draw("/profiles/p1/textbook", undefined, { textbook: { sections: [] } });
    expect(out).not.toContain("<nav");
    expect(ivory(out)).toHaveLength(1);
    expect(ivory(out)[0]).toContain("Здесь появится всё, что вы прошли");
  });

  it("has «← Весь учебник» on every width at a Topic address of an empty textbook", () => {
    const out = draw("/profiles/p1/textbook/t1", undefined, { textbook: { sections: [] } });
    expect(wayBack(ivory(out)[0])).toContain("print:hidden");
    expect(wayBack(ivory(out)[0])).not.toContain("lg:hidden");
  });

  it.each([
    ["the whole textbook", "/profiles/p1/textbook", TEXTBOOK],
    ["a Topic page", "/profiles/p1/textbook/t1", TEXTBOOK],
    ["an empty textbook", "/profiles/p1/textbook", { sections: [] }],
  ])("has the Serbian script switch on the first sheet of %s", (_, at, textbook) => {
    const out = draw(at, undefined, { textbook, language: "sr" });
    expect(out.match(/Ћирилица/g)).toHaveLength(1);
    expect(ivory(out)[0]).toContain("Ћирилица");
  });
});

describe("a new sheet of «Учебник»", () => {
  const sheet = {
    ...entry("e1", "Наречия времени"),
    rule: ["Объяснение правила."],
    view: {
      kind: "scale" as const,
      scale: [
        { form: "ayer", caption: "вчера" },
        { form: "hoy", caption: "сегодня" },
      ],
    },
    table: { columns: ["Слово"], rows: [[{ segments: [{ text: "mañana", changed: false }] }]] },
    examples: [{ target: "Llegó anoche.", translation: "Он пришёл вчера вечером." }],
    exceptions: ["todavía — ещё"],
    angles: [{ heading: "Через календарь", text: "Объяснение урока." }],
  };
  const drawSheet = (of: object) =>
    sheets(
      draw("/profiles/p1/textbook/t1", undefined, {
        textbook: {
          sections: [
            {
              key: "grammar",
              title: "Грамматика",
              topics: [{ id: "t1", title: "Время", entries: [of] }],
            },
          ],
        },
      }),
    );

  it("shows its scheme, table, examples and exceptions in this order", () => {
    const out = drawSheet(sheet);
    const places = ["ayer", "mañana", "Llegó", "Исключения", "todavía"].map((x) => out.indexOf(x));
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((a, b) => a - b));
  });

  it("keeps its explanations behind the closed «Почему?»", () => {
    const out = drawSheet(sheet);
    expect(out).toMatch(/<button[^>]*aria-expanded="false"[^>]*>Почему\?<\/button>/);
    for (const hidden of ["Объяснение правила.", "Через календарь", "Объяснение урока."])
      expect(out).not.toContain(hidden);
  });

  it("has no part for exceptions that the rule does not have", () => {
    const { exceptions: _, ...bare } = sheet;
    expect(drawSheet(bare)).not.toContain("Исключения");
  });

  it("leaves an old sheet with its text in sight and no «Почему?»", () => {
    const { view: _, exceptions: __, ...old } = sheet;
    const out = drawSheet(old);
    for (const shown of ["Объяснение правила.", "Объяснение урока."]) expect(out).toContain(shown);
    expect(out).not.toContain("Почему?");
  });

  it("has «Здесь ошибка» under «Почему?», and under an old sheet", () => {
    const { view: _, exceptions: __, ...old } = sheet;
    const out = drawSheet(sheet);
    expect(out.match(/>Здесь ошибка</g)).toHaveLength(1);
    expect(out.indexOf(">Здесь ошибка<")).toBeGreaterThan(out.indexOf(">Почему?<"));
    expect(drawSheet(old)).toContain(">Здесь ошибка<");
  });

  it("offers «Вернуть, как было» at a rule that was fixed", () => {
    expect(drawSheet(sheet)).not.toContain("Вернуть, как было");
    expect(drawSheet({ ...sheet, checkId: "c1" })).toContain(">Вернуть, как было<");
  });
});
